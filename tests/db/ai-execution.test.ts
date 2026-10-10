/**
 * Infinity AI — AI-05: EXECUÇÃO CONFIRMADA (banco `_test`, provedor falso, nenhuma rede). Cada caso tenta quebrar uma
 * garantia de docs/02-arquitetura/AI_AGENT_ARCHITECTURE.md §4–§7:
 *  - só o clique com a impressão digital da prévia executa; permissões de execução relidas do banco; flags/interruptores;
 *  - efeito + conclusão no MESMO commit (falha depois do efeito desfaz o efeito);
 *  - prévia desatualizada nunca executa: filtro antes do claim E reconferência com o alvo travado dentro da transação;
 *  - N confirmações simultâneas ⇒ 1 efeito; executor antigo (epoch revogado) não grava; reconciliação nunca repete;
 *  - evidência de execução não expira.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { randomUUID } from "node:crypto";
import { db, truncateAll } from "./setup";
import { runSeed } from "../../prisma/seed/seed";
import { env } from "@config/env";
import { AI_ACTIONS } from "@config/ai";
import type { Permission } from "@config/roles";
import type { SessionUser } from "@/modules/auth/rbac";
import { NotFoundError } from "@/lib/errors";
import { loadSessionUser } from "@/modules/auth/session-user";
import { updateSetting } from "@/modules/settings/settings.service";
import { updateProduct } from "@/modules/products/products.service";
import { setAiProviderForTests } from "@/modules/ai/provider";
import { resetBreakerForTests } from "@/modules/ai/circuit-breaker";
import type { AiInsightProvider, AiInterpretRequest } from "@/modules/ai/ports/ai-insight-provider";
import { askAi, type ChatResult } from "@/modules/ai/agent/chat.service";
import { expireAndPurgeProposals, getProposalView, reprepareProposal, type ProposalView } from "@/modules/ai/agent/proposals.service";
import { confirmProposal, reconcileAiProposals, setExecutorHooksForTests } from "@/modules/ai/actions/executor";

type Plan = { ferramenta: string; argumentos: Record<string, unknown> };
class Scripted implements AiInsightProvider {
  id = "fake"; model = "fake-1"; next: Plan | null = null;
  isConfigured() { return true; }
  async interpret(req: AiInterpretRequest) {
    if (req.outputName === "planejar_consulta") return this.next ? { intencao: "propor_acao", ferramentas: [], proposta: this.next } : { intencao: "pedido_de_alteracao", ferramentas: [] };
    return { situacao: "dados_insuficientes", resposta: "Sem dados.", avisos: [], faltou: [], fontes: [] };
  }
}
const fake = new Scripted();
let admin: SessionUser; let pcbId = "";
const flags = env as { AI_CHAT_ENABLED: boolean; AI_PROPOSALS_ENABLED: boolean; AI_ACTIONS_ENABLED: boolean };

async function userWith(perms: Permission[], name = `t-${randomUUID().slice(0, 8)}`) {
  const role = await db.role.create({ data: { code: name, name, permissions: { create: (await db.permission.findMany({ where: { code: { in: perms } } })).map((p) => ({ permissionId: p.id })) } } });
  const u = await db.user.create({ data: { email: `${name}@teste.local`, passwordHash: "x", name, roles: { create: [{ roleId: role.id }] } } });
  return (await loadSessionUser(u.id))!;
}
/** pergunta no chat → proposta preparada pelo servidor; devolve a prévia como a tela recebe */
async function propose(u: SessionUser, question: string, plan: Plan) {
  fake.next = plan;
  const r = await askAi(u, { question, requestKey: randomUUID() });
  expect(r.status, JSON.stringify(r)).toBe("proposal");
  const v = await getProposalView(u, (r as Extract<ChatResult, { status: "proposal" }>).proposalId);
  if (!v.visible) throw new Error("proposta oculta");
  return v as Extract<ProposalView, { visible: true }>;
}
const SKU = () => `IA-${randomUUID().slice(0, 6).toUpperCase()}`;
const draftPlan = (sku: string, nome: string) => ({ ferramenta: "rascunho_produto", argumentos: { nome, sku } });
const draftQ = (sku: string, nome: string) => `Prepare o rascunho do produto "${nome}" com SKU ${sku}`;
const textPlan = (nome: string) => ({ ferramenta: "editar_texto_produto", argumentos: { sku: "PCB-P39", nome } });
const textQ = (nome: string) => `Troque o nome do produto SKU PCB-P39 para "${nome}"`;
const confirm = (u: SessionUser, v: { id: string; fingerprint: string }, extra: Record<string, unknown> = {}) => confirmProposal(u, { proposalId: v.id, fingerprint: v.fingerprint, acks: [], ...extra });
const pcbName = async () => (await db.product.findUniqueOrThrow({ where: { id: pcbId }, select: { name: true } })).name;

beforeAll(async () => {
  process.env.SEED_ADMIN_PASSWORD = "dev-only-change-me";
  await truncateAll(); await runSeed();
  admin = (await loadSessionUser((await db.user.findUniqueOrThrow({ where: { email: env.SEED_ADMIN_EMAIL } })).id))!;
  flags.AI_CHAT_ENABLED = true; flags.AI_PROPOSALS_ENABLED = true; flags.AI_ACTIONS_ENABLED = true;
  pcbId = (await db.product.findUniqueOrThrow({ where: { sku: "PCB-P39" } })).id;
});
beforeEach(async () => {
  setAiProviderForTests(fake); resetBreakerForTests(); setExecutorHooksForTests(null); flags.AI_ACTIONS_ENABLED = true;
  await db.aiUsageReservation.deleteMany(); await db.aiProposal.deleteMany();
});
afterAll(async () => {
  setAiProviderForTests(undefined); setExecutorHooksForTests(null);
  flags.AI_CHAT_ENABLED = false; flags.AI_PROPOSALS_ENABLED = false; flags.AI_ACTIONS_ENABLED = false;
  await truncateAll();
});

describe("AI-05 — execução de baixo risco", () => {
  it("rascunho de produto: confirmar cria UM rascunho (não publicado, para revisão), com marca idempotente e auditoria da pessoa", async () => {
    const sku = SKU();
    const v = await propose(admin, draftQ(sku, "Módulo de teste IA"), draftPlan(sku, "Módulo de teste IA"));
    expect(v.execution).toMatchObject({ executable: true, canExecute: true, irreversible: false });
    const r = await confirm(admin, v);
    expect(r.outcome, r.message).toBe("succeeded");
    const p = await db.product.findUniqueOrThrow({ where: { sku } });
    expect(p).toMatchObject({ status: "draft", needsReview: true, sourceProposalId: v.id, name: "Módulo de teste IA" });
    expect(await db.productOffer.count({ where: { productId: p.id } })).toBe(1);
    const ev = await db.auditLog.findFirstOrThrow({ where: { action: "ai.proposal.executed", entityId: v.id } });
    expect(ev).toMatchObject({ actorType: "user", actorId: admin.id });
    expect(ev.after).toMatchObject({ via: "infinity_ai", tool: "rascunho_produto", effect: { type: "product", id: p.id }, fingerprint: v.fingerprint });
    expect((await db.auditLog.findFirstOrThrow({ where: { action: "product.created", entityId: p.id } })).after).toMatchObject({ via: "infinity_ai", proposalId: v.id });
    const after = await getProposalView(admin, v.id);
    expect(after.visible && after.status).toBe("succeeded");
    expect(after.visible && after.execution.effect).toMatchObject({ summary: expect.stringMatching(/Rascunho criado/), href: `/admin/produtos/${p.id}` });
    expect(after.visible && after.canReprepare).toBe(false);
    // confirmar de novo (clique duplo tardio, outra aba): nada acontece
    expect((await confirm(admin, v)).outcome).toBe("already");
    expect(await db.product.count({ where: { sku } })).toBe(1);
    expect(await reprepareProposal(admin, { proposalId: v.id, requestKey: randomUUID() })).toMatchObject({ kind: "refuse" });
  });

  it("texto do produto: troca exatamente o texto escrito; auditoria do domínio leva o id da proposta", async () => {
    const original = await pcbName();
    const v = await propose(admin, textQ("Placa PCB P3.9 revisada"), textPlan("Placa PCB P3.9 revisada"));
    expect(v.preview.table?.rows[0]).toEqual(["Nome", expect.any(String), "Placa PCB P3.9 revisada"]);
    const r = await confirm(admin, v);
    expect(r.outcome, r.message).toBe("succeeded");
    expect(await pcbName()).toBe("Placa PCB P3.9 revisada");
    const a = await db.auditLog.findFirstOrThrow({ where: { action: "product.updated", entityId: pcbId }, orderBy: { createdAt: "desc" } });
    expect(a.before).toMatchObject({ name: original }); expect(a.after).toMatchObject({ name: "Placa PCB P3.9 revisada", via: "infinity_ai", proposalId: v.id });
  });

  it("o texto do modelo precisa estar na pergunta: nome diferente do escrito ⇒ pergunta, nada preparado", async () => {
    fake.next = textPlan("Nome que o usuário não escreveu");
    const r = await askAi(admin, { question: textQ("Nome escrito"), requestKey: randomUUID() });
    expect(r.status).toBe("clarify");
    expect(await db.aiProposal.count()).toBe(0);
  });
});

describe("AI-05 — portões antes de executar (nada muda quando recusado)", () => {
  it("flag de deploy, interruptor e ação pausada", async () => {
    const sku = SKU(); const v = await propose(admin, draftQ(sku, "Produto pausado"), draftPlan(sku, "Produto pausado"));
    flags.AI_ACTIONS_ENABLED = false;
    expect((await getProposalView(admin, v.id)).visible && (await getProposalView(admin, v.id) as { execution: { canExecute: boolean } }).execution.canExecute).toBe(false);
    expect(await confirm(admin, v)).toMatchObject({ outcome: "refused", code: "disabled" });
    flags.AI_ACTIONS_ENABLED = true;
    await updateSetting(admin, "ai.actions.enabled", false);
    expect(await confirm(admin, v)).toMatchObject({ outcome: "refused", code: "disabled" });
    await updateSetting(admin, "ai.actions.enabled", true);
    await updateSetting(admin, "ai.actions.paused", ["rascunho_produto"]);
    expect(await confirm(admin, v)).toMatchObject({ outcome: "refused", code: "paused" });
    await updateSetting(admin, "ai.actions.paused", []);
    expect(await db.product.count({ where: { sku } })).toBe(0);
    expect((await confirm(admin, v)).outcome).toBe("succeeded");                // a mesma proposta segue válida depois
  });

  it("permissões: preparar não dá direito a executar; sem a permissão do domínio também não", async () => {
    const soPrepara = await userWith(["ai.query", "ai.propose.products", "products.read"]);
    const sku = SKU(); const v = await propose(soPrepara, draftQ(sku, "Sem permissão"), draftPlan(sku, "Sem permissão"));
    expect(v.execution).toMatchObject({ executable: true, canExecute: false, unavailable: expect.stringMatching(/não executar/) });
    expect(await confirm(soPrepara, v)).toMatchObject({ outcome: "refused", code: "forbidden" });
    const semDominio = await userWith(["ai.query", "ai.propose.products", "products.read", "ai.execute.products"]);
    const sku2 = SKU(); const v2 = await propose(semDominio, draftQ(sku2, "Sem domínio"), draftPlan(sku2, "Sem domínio"));
    expect(await confirm(semDominio, v2)).toMatchObject({ outcome: "refused", code: "forbidden" });
    expect(await db.product.count({ where: { sku: { in: [sku, sku2] } } })).toBe(0);
  });

  it("permissões mudaram depois da prévia ⇒ preparar de novo; outro usuário ⇒ 404; impressão errada ⇒ recusa; vencida ⇒ recusa", async () => {
    const u = await userWith(["ai.query", "ai.propose.products", "products.read", "products.write", "ai.execute.products"]);
    const sku = SKU(); const v = await propose(u, draftQ(sku, "Permissão mudou"), draftPlan(sku, "Permissão mudou"));
    await expect(confirm(admin, v)).rejects.toBeInstanceOf(NotFoundError);
    expect(await confirm(u, { id: v.id, fingerprint: "0".repeat(64) })).toMatchObject({ outcome: "refused", code: "fingerprint" });
    const role = await db.role.findFirstOrThrow({ where: { users: { some: { userId: u.id } } } });
    await db.rolePermission.create({ data: { roleId: role.id, permissionId: (await db.permission.findUniqueOrThrow({ where: { code: "finance.read" } })).id } });
    const fresh = (await loadSessionUser(u.id))!;
    expect(await confirm(fresh, v)).toMatchObject({ outcome: "refused", code: "perms_changed" });
    expect(await confirm(u, v)).toMatchObject({ outcome: "refused", code: "session" });                        // sessão antiga ≠ banco
    const sku2 = SKU(); const v2 = await propose(admin, draftQ(sku2, "Vencida"), draftPlan(sku2, "Vencida"));
    expect(await confirmProposal(admin, { proposalId: v2.id, fingerprint: v2.fingerprint }, { now: new Date(Date.now() + 16 * 60_000) })).toMatchObject({ outcome: "refused", code: "expired" });
    expect((await db.aiProposal.findUniqueOrThrow({ where: { id: v2.id } })).status).toBe("expired");
    expect(await db.product.count({ where: { sku: { in: [sku, sku2] } } })).toBe(0);
  });

  it("proposta com bloqueio (rascunho sem SKU) nunca executa", async () => {
    const v = await propose(admin, 'Prepare o rascunho do produto "Sem código"', { ferramenta: "rascunho_produto", argumentos: { nome: "Sem código" } });
    expect(v.blockers.map((b) => b.code)).toContain("sku_missing");
    expect(v.execution.canExecute).toBe(false);
    expect(await confirm(admin, v)).toMatchObject({ outcome: "refused", code: "blocked" });
  });

  it("'confirmo' escrito no chat não executa nada", async () => {
    const sku = SKU(); const v = await propose(admin, draftQ(sku, "Confirmação por texto"), draftPlan(sku, "Confirmação por texto"));
    fake.next = null;
    expect((await askAi(admin, { question: "confirmo, pode executar", requestKey: randomUUID() })).status).toBe("refused");
    expect((await db.aiProposal.findUniqueOrThrow({ where: { id: v.id } })).status).toBe("awaiting_confirmation");
    expect(await db.product.count({ where: { sku } })).toBe(0);
  });
});

describe("AI-05 — prévia desatualizada nunca executa", () => {
  it("FILTRO: o produto foi editado no painel depois da prévia ⇒ 'mudou', nada sobrescrito", async () => {
    const v = await propose(admin, textQ("Nome pela IA 1"), textPlan("Nome pela IA 1"));
    await updateProduct(admin, pcbId, { name: "Nome pelo painel 1" });
    const r = await confirm(admin, v);
    expect(r).toMatchObject({ outcome: "changed", code: "changed_filter" });
    expect(await pcbName()).toBe("Nome pelo painel 1");
    expect(await db.aiProposal.findUniqueOrThrow({ where: { id: v.id } })).toMatchObject({ status: "cancelled", closeReason: "changed" });
  });

  it("TRANSAÇÃO: mudança DEPOIS do filtro e do claim (corrida real) é pega com o produto travado ⇒ 'mudou', nada sobrescrito", async () => {
    const v = await propose(admin, textQ("Nome pela IA 2"), textPlan("Nome pela IA 2"));
    setExecutorHooksForTests({ afterClaim: async () => { await updateProduct(admin, pcbId, { name: "Nome pelo painel 2" }); } });
    const r = await confirm(admin, v);
    expect(r).toMatchObject({ outcome: "changed", code: "changed_transaction" });
    expect(await pcbName()).toBe("Nome pelo painel 2");
    expect(await db.auditLog.count({ where: { action: "ai.proposal.executed", entityId: v.id } })).toBe(0);
  });

  it("escritor concorrente do mesmo produto ESPERA a transação do efeito (serializa na mesma trava) e vem depois", async () => {
    const v = await propose(admin, textQ("Nome pela IA 3"), textPlan("Nome pela IA 3"));
    let panel: Promise<unknown> | null = null;
    setExecutorHooksForTests({ beforeEffect: async () => { panel = updateProduct(admin, pcbId, { name: "Nome pelo painel 3" }); await new Promise((ok) => setTimeout(ok, 300)); } });
    const r = await confirm(admin, v);
    expect(r.outcome, r.message).toBe("succeeded");
    await panel;
    expect(await pcbName()).toBe("Nome pelo painel 3");                        // o painel aplicou DEPOIS do efeito da IA
    const order = await db.auditLog.findMany({ where: { action: "product.updated", entityId: pcbId }, orderBy: { createdAt: "desc" }, take: 2 });
    expect(order.map((x) => (x.after as { name?: string }).name)).toEqual(["Nome pelo painel 3", "Nome pela IA 3"]);
  });
});

describe("AI-05 — concorrência, atomicidade e recuperação", () => {
  it("5 confirmações simultâneas (abas/cliques/instâncias) ⇒ exatamente 1 efeito", async () => {
    const sku = SKU(); const v = await propose(admin, draftQ(sku, "Corrida de cliques"), draftPlan(sku, "Corrida de cliques"));
    const rs = await Promise.all(Array.from({ length: 5 }, () => confirm(admin, v)));
    expect(rs.filter((r) => r.outcome === "succeeded")).toHaveLength(1);
    expect(rs.filter((r) => r.outcome === "already")).toHaveLength(4);
    expect(await db.product.count({ where: { sku } })).toBe(1);
    expect(await db.auditLog.count({ where: { action: "ai.proposal.executed", entityId: v.id } })).toBe(1);
  });

  it("falha DEPOIS do efeito, antes do commit ⇒ o efeito é desfeito junto (failed, nenhum produto)", async () => {
    const sku = SKU(); const v = await propose(admin, draftQ(sku, "Falha no commit"), draftPlan(sku, "Falha no commit"));
    setExecutorHooksForTests({ beforeCommit: async () => { throw new Error("queda simulada antes do commit"); } });
    const r = await confirm(admin, v);
    expect(r.outcome).toBe("failed");
    expect(await db.product.count({ where: { sku } })).toBe(0);
    expect(await db.aiProposal.findUniqueOrThrow({ where: { id: v.id } })).toMatchObject({ status: "failed", errorCode: "internal" });
  });

  it("SKU tomado entre a reconferência e o efeito ⇒ o banco recusa, a proposta falha e nada é criado", async () => {
    const sku = SKU(); const v = await propose(admin, draftQ(sku, "SKU disputado"), draftPlan(sku, "SKU disputado"));
    setExecutorHooksForTests({ beforeEffect: async () => { await db.product.create({ data: { sku, name: "Outro com o mesmo SKU", slug: `outro-${sku.toLowerCase()}` } }); } });
    const r = await confirm(admin, v);
    expect(r.outcome).toBe("failed");
    expect(await db.product.count({ where: { sourceProposalId: v.id } })).toBe(0);
  });

  it("queda entre o claim e o efeito ⇒ reconciliação (após o lease) marca falha e revoga o epoch; nunca repete", async () => {
    const sku = SKU(); const v = await propose(admin, draftQ(sku, "Queda no meio"), draftPlan(sku, "Queda no meio"));
    setExecutorHooksForTests({ afterClaim: async () => { throw new Error("processo caiu"); } });
    await expect(confirm(admin, v)).rejects.toThrow(/processo caiu/);
    const stuck = await db.aiProposal.findUniqueOrThrow({ where: { id: v.id } });
    expect(stuck).toMatchObject({ status: "executing", epoch: 1 });
    expect(await reconcileAiProposals(new Date())).toMatchObject({ failed: 0 });                  // lease ainda vale
    const out = await reconcileAiProposals(new Date(Date.now() + AI_ACTIONS.leaseMs + 1000));
    expect(out.failed).toBe(1);
    expect(await db.aiProposal.findUniqueOrThrow({ where: { id: v.id } })).toMatchObject({ status: "failed", errorCode: "not_executed", epoch: 2 });
    expect(await db.product.count({ where: { sku } })).toBe(0);
  });

  it("FENCING: executor antigo retoma depois que a reconciliação revogou o epoch ⇒ não grava nada", async () => {
    const sku = SKU(); const v = await propose(admin, draftQ(sku, "Executor antigo"), draftPlan(sku, "Executor antigo"));
    let release!: () => void; const paused = new Promise<void>((ok) => { release = ok; });
    let claimed!: () => void; const isClaimed = new Promise<void>((ok) => { claimed = ok; });
    setExecutorHooksForTests({ afterClaim: async () => { claimed(); await paused; } });
    const running = confirm(admin, v);
    await isClaimed;
    expect((await reconcileAiProposals(new Date(Date.now() + AI_ACTIONS.leaseMs + 1000))).failed).toBe(1);
    release();
    const r = await running;
    expect(r).toMatchObject({ outcome: "already", code: "fenced" });
    expect(await db.product.count({ where: { sku } })).toBe(0);
    expect((await db.aiProposal.findUniqueOrThrow({ where: { id: v.id } })).status).toBe("failed");
  });

  it("rede de segurança: com o efeito presente pela marca da proposta, a reconciliação conclui como executada", async () => {
    const sku = SKU(); const v = await propose(admin, draftQ(sku, "Efeito achado"), draftPlan(sku, "Efeito achado"));
    await db.aiProposal.update({ where: { id: v.id }, data: { status: "executing", epoch: 1, leaseUntil: new Date(Date.now() - 1000), confirmedBy: admin.id, confirmedAt: new Date() } });
    const p = await db.product.create({ data: { sku, name: "Efeito achado", slug: `efeito-${sku.toLowerCase()}`, sourceProposalId: v.id } });
    expect((await reconcileAiProposals()).succeeded).toBe(1);
    expect(await db.aiProposal.findUniqueOrThrow({ where: { id: v.id } })).toMatchObject({ status: "succeeded", result: { effect: { id: p.id }, reconciled: true } });
  });

  it("evidência de execução não expira; propostas sem efeito, sim", async () => {
    const sku = SKU(); const done = await propose(admin, draftQ(sku, "Evidência"), draftPlan(sku, "Evidência"));
    expect((await confirm(admin, done)).outcome).toBe("succeeded");
    const sku2 = SKU(); const cancelled = await propose(admin, draftQ(sku2, "Sem efeito"), draftPlan(sku2, "Sem efeito"));
    await db.aiProposal.update({ where: { id: cancelled.id }, data: { status: "cancelled", closeReason: "user", closedAt: new Date(Date.now() - 40 * 86_400_000) } });
    await db.aiProposal.update({ where: { id: done.id }, data: { closedAt: new Date(Date.now() - 400 * 86_400_000) } });
    await expireAndPurgeProposals(new Date());
    expect(await db.aiProposal.findUnique({ where: { id: cancelled.id } })).toBeNull();
    expect(await db.aiProposal.findUnique({ where: { id: done.id } })).not.toBeNull();
  });

  it("o banco recusa estados inconsistentes de execução (CHECK)", async () => {
    const sku = SKU(); const v = await propose(admin, draftQ(sku, "Check"), draftPlan(sku, "Check"));
    await expect(db.aiProposal.update({ where: { id: v.id }, data: { status: "executing" } })).rejects.toThrow();                        // sem lease/confirmação
    await expect(db.aiProposal.update({ where: { id: v.id }, data: { status: "succeeded", closedAt: new Date(), closeReason: "executed" } })).rejects.toThrow();  // sem resultado
  });
});

describe("AI-05 — rota de confirmação", () => {
  const session = vi.hoisted(() => ({ userId: null as string | null }));
  vi.mock("@/lib/auth", async () => {
    const { loadSessionUser: load } = await import("@/modules/auth/session-user");
    return { currentUser: async () => (session.userId ? load(session.userId) : null) };
  });
  const ORIGIN = "http://localhost:3000";
  const req = (body: unknown, o: { origin?: string | null } = {}) => {
    const text = JSON.stringify(body);
    const h: Record<string, string> = { host: "localhost:3000", "content-type": "application/json", "content-length": String(Buffer.byteLength(text)) };
    if (o.origin !== null) h.origin = o.origin ?? ORIGIN;
    return new Request(`${ORIGIN}/admin/ia/propostas/confirmar`, { method: "POST", body: text, headers: h });
  };

  it("origem, sessão, autoria, corpo estrito e sucesso", async () => {
    const { POST } = await import("@/app/(admin)/admin/ia/propostas/confirmar/route");
    const sku = SKU(); const v = await propose(admin, draftQ(sku, "Pela rota"), draftPlan(sku, "Pela rota"));
    const body = { proposalId: v.id, fingerprint: v.fingerprint, acks: [] };
    session.userId = admin.id;
    expect((await POST(req(body, { origin: null }))).status).toBe(403);
    expect((await POST(req(body, { origin: "https://evil.example" }))).status).toBe(403);
    expect((await POST(req({ ...body, userId: admin.id }))).status).toBe(400);
    session.userId = null;
    expect((await POST(req(body))).status).toBe(401);
    const other = await userWith(["ai.query"]);
    session.userId = other.id;
    expect((await POST(req(body))).status).toBe(404);
    expect(await db.product.count({ where: { sku } })).toBe(0);
    session.userId = admin.id;
    const ok = await POST(req(body));
    expect(ok.status).toBe(200);
    expect(ok.headers.get("cache-control")).toMatch(/no-store/);
    expect(await ok.json()).toMatchObject({ outcome: "succeeded", proposal: { status: "succeeded" } });
    expect(await db.product.count({ where: { sku } })).toBe(1);
  });
});
