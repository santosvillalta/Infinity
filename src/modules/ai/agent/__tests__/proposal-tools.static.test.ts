/**
 * Prova ESTÁTICA do isolamento da escrita — Infinity AI.
 *  - Bloco 1 (preparação): o caminho de PREPARAR propostas não alcança escrita comercial (complementa o hash no banco).
 *  - AI-05 (execução): a escrita existe SÓ no módulo `src/modules/ai/actions` e SÓ é alcançada pela rota de confirmação
 *    (clique humano). O agente (o que conversa com o modelo) nunca importa o executor nem os handlers; os handlers só usam
 *    as variantes TRANSACIONAIS dos services de domínio de uma lista fechada.
 */
import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { ACTION_POLICY } from "@/modules/ai/actions/policy";
import { HANDLERS } from "@/modules/ai/actions/handlers";
import { PROPOSAL_TOOL_NAMES } from "../proposal-tools";

const read = (p: string) => readFileSync(path.resolve(p), "utf8");
const code = (s: string) => s.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");   // sem comentários
const importsOf = (src: string) => [...code(src).matchAll(/import\s+(?:type\s+)?\{([^}]*)\}\s+from\s+["']([^"']+)["']/g)]
  .map(([, names, from]) => ({ from, names: names.split(",").map((x) => x.trim().replace(/^type\s+/, "").split(/\s+as\s+/)[0]).filter(Boolean) }));
const ROUTES = ["src/app/(admin)/admin/ia/propostas/cancelar/route.ts", "src/app/(admin)/admin/ia/propostas/repreparar/route.ts", "src/app/(admin)/admin/ia/propostas/[id]/route.ts"];
const AGENT = readdirSync(path.resolve("src/modules/ai/agent")).filter((f) => f.endsWith(".ts")).map((f) => `src/modules/ai/agent/${f}`);
/** caminho de PROPOSTAS: nem módulos de pedido/pagamento/orçamento/notificação (as leituras de read-tools têm teste próprio) */
const PREP = ["proposal-tools", "proposals.service", "proposal-model", "targets", "screen-context"].map((f) => `src/modules/ai/agent/${f}.ts`).concat(ROUTES);
/** funções que GRAVAM dado comercial, mexem em pedido/pagamento ou falam com cliente — nenhuma pode ser importada aqui */
const WRITERS = /\b(createProduct\w*|updateProduct\w*|setProductStatus|archiveProduct|addImage|createOffer|updateOffer|recordMovement\w*|recordInventoryCount|adjustStock|reverseMovement|reserve|consume|release|savePromotion\w*|createPromotion|updatePromotion|pausePromotion|endPromotion|resumePromotion|discardDraft|setChannelPrice\w*|setPriceTiers|setProductCost|changeOrderStatus\w*|cancelOrder|registerShipment|refundOrder|requestRefund|cancelOrderPayment|convertQuoteToOrder|changeQuoteStatus\w*|sendEmail|send\w*Emails?|notify\w*|executeConfirmedTool|addSearchAlias|deactivateSearchAlias|updateSetting|confirmProposal|reconcileAiProposals)\b/;

describe("Preparação de propostas — sem caminho de escrita comercial (análise estática)", () => {
  it("nenhum arquivo do caminho de preparação importa módulo de pedido/pagamento/orçamento/notificação, o executor ou os handlers", () => {
    for (const f of PREP) for (const { from } of importsOf(read(f))) expect(from, f).not.toMatch(/(^|\/)tools$|\/payments\/|\/notifications\/|\/orders\/|\/quotes\/|actions\/(executor|handlers)$/);
  });

  it("NENHUM arquivo do agente (nem rota de preparação) importa função de escrita, o executor ou os handlers", () => {
    for (const f of [...AGENT, ...ROUTES]) {
      for (const { from, names } of importsOf(read(f))) {
        expect(from, f).not.toMatch(/actions\/(executor|handlers)$/);
        for (const n of names) expect(n, `${f} importa ${n}`).not.toMatch(WRITERS);
      }
      expect(code(read(f)), f).not.toMatch(/executeConfirmedTool|AI_TOOLS|\$executeRawUnsafe|\$queryRawUnsafe/);
    }
  });

  it("o catálogo de preparação só LÊ do banco; o service só escreve em ai_proposals — e nunca grava estado de execução", () => {
    const tools = code(read("src/modules/ai/agent/proposal-tools.ts"));
    expect(tools).not.toMatch(/\.(create|createMany|update|updateMany|upsert|delete|deleteMany)\(|\$executeRaw|\$transaction/);
    const svc = code(read("src/modules/ai/agent/proposals.service.ts"));
    const writes = [...svc.matchAll(/(?:db|tx)\.(\w+)\.(create|createMany|update|updateMany|upsert|delete|deleteMany)\(/g)].map((m) => m[1]);
    expect(new Set(writes)).toEqual(new Set(["aiProposal"]));
    for (const m of svc.matchAll(/\$executeRaw`([^`]*)`/g)) expect(m[1]).toMatch(/^\s*(SET LOCAL lock_timeout|SELECT pg_advisory_xact_lock|UPDATE ai_proposals|DELETE FROM ai_proposals)/);
    // gravações de estado feitas pelo service: só aguardando → expirada/cancelada
    expect(svc).not.toMatch(/status:\s*"(executing|succeeded|failed|needs_review)"|status\s*=\s*'(executing|succeeded|failed|needs_review)'/);
  });

  it("as ferramentas legadas de aliases continuam fora do agente", () => {
    const all = AGENT.map((f) => code(read(f))).join("\n");
    expect(all).not.toMatch(/from ["']\.\.\/tools["']|executeConfirmedTool/);
  });
});

describe("AI-05 — execução isolada no módulo actions, alcançada só pela confirmação", () => {
  it("a única rota que importa o executor é /propostas/confirmar, e só `confirmProposal`", () => {
    const dir = path.resolve("src/app/(admin)/admin/ia/propostas");
    expect(readdirSync(dir).sort()).toEqual(["[id]", "cancelar", "confirmar", "repreparar"]);
    const confirm = importsOf(read("src/app/(admin)/admin/ia/propostas/confirmar/route.ts")).filter((i) => i.from.includes("ai/actions"));
    expect(confirm).toEqual([{ from: "@/modules/ai/actions/executor", names: ["confirmProposal"] }]);
    for (const f of ROUTES) expect(importsOf(read(f)).some((i) => i.from.includes("ai/actions/executor") || i.from.includes("ai/actions/handlers")), f).toBe(false);
  });

  it("a política não importa escrita; os handlers só usam variantes TRANSACIONAIS de uma lista fechada", () => {
    for (const { names } of importsOf(read("src/modules/ai/actions/policy.ts"))) for (const n of names) expect(n).not.toMatch(WRITERS);
    // + sendStatusEmails: e-mail do DOMÍNIO que o painel também envia só depois do commit (rodado pelo executor pós-commit)
    const allowed = new Set(["createProductTx", "updateProductTx", "recordMovementTx", "savePromotionTx", "setChannelPriceTx", "changeOrderStatusTx", "changeQuoteStatusTx", "sendStatusEmails"]);
    for (const { names } of importsOf(read("src/modules/ai/actions/handlers.ts"))) for (const n of names.filter((x) => WRITERS.test(x))) expect(allowed.has(n), `handler importa ${n}`).toBe(true);
    const h = code(read("src/modules/ai/actions/handlers.ts"));
    expect(h).not.toMatch(/fetch\(|getAiProvider|interpret\(|\$executeRawUnsafe|\$queryRawUnsafe/);       // sem IA, sem rede, sem SQL livre
  });

  it("política e handlers concordam: executável ⇔ handler existe; toda ferramenta de proposta tem política", () => {
    const executable = Object.entries(ACTION_POLICY).filter(([, p]) => p.executable).map(([k]) => k).sort();
    expect(Object.keys(HANDLERS).sort()).toEqual(executable);
    for (const t of PROPOSAL_TOOL_NAMES) expect(ACTION_POLICY[t], t).toBeDefined();
    expect(ACTION_POLICY.cancelar_pedido.executable).toBe(false);                                // decisão do dono
    for (const p of Object.values(ACTION_POLICY)) if (p.executable) expect(p.execute.some((x) => x.startsWith("ai.execute."))).toBe(true);
  });

  it("o banco aceita os estados de execução e a evidência executada não é expurgada", () => {
    const sql = read("prisma/migrations/20261016120000_ai_proposal_execution/migration.sql");
    expect(sql).toMatch(/CHECK \("status" IN \('awaiting_confirmation', 'expired', 'cancelled', 'executing', 'succeeded', 'failed', 'needs_review'\)\)/);
    expect(code(read("src/modules/ai/agent/proposals.service.ts"))).toMatch(/status IN \('expired', 'cancelled'\) AND closed_at <=/);
  });
});
