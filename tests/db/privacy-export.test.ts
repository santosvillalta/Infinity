/**
 * PR-L1 da LGPD — exportar os dados do titular (docs/05-seguranca/R-08_LGPD_DIREITOS_DO_TITULAR.md §13), escrito ANTES do código:
 *  - o arquivo reaproveita as visões da conta e NUNCA é mais generoso que elas (§5): pedido feito sem a conta sem endereço,
 *    observação e nota; conversa de orçamento que mudou de dono só a partir da troca; nada de outro cliente;
 *  - D-15 (notas internas: sim) só nos registros feitos COM a conta (§13.3): a nota de pedido sem conta e a do orçamento não entram;
 *  - nenhum segredo (hash de senha, token, código, caminho de armazenamento);
 *  - opções numa lista fechada, operador com nome de verdade, pasta fora do repositório, nunca sobrescreve, auditoria sem o e-mail.
 */
import { randomUUID } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { db, truncateAll } from "./setup";
import { admin, ctx, customer, setupStore } from "./helpers/stage25";
import { staffUser } from "./helpers/stage26";
import * as Cart from "@/modules/cart/cart.service";
import { placeOrder } from "@/modules/checkout/checkout.service";
import { applyPaymentStatus } from "@/modules/payments/payments.service";
import { changeOrderStatus, registerShipment } from "@/modules/orders/orders.service";
import * as Q from "@/modules/quotes/quotes.service";
import * as S from "@/modules/support/support.service";
import { setEmailSenderForTests } from "@/modules/notifications/notifications.service";
import { ConsoleEmailSender } from "@/integrations/email/console/console-sender";

type Deps = { out?: (s: string) => void; err?: (s: string) => void; now?: Date; suffix?: () => string;
  record?: (i: unknown) => Promise<void>; secretConfigured?: () => boolean };
type Run = (argv: string[], deps?: Deps) => Promise<number>;
const cli = async () => (await import("../../scripts/ops/privacy-export-cli").catch(() => ({}))) as {
  runPrivacyExport?: Run; parsePrivacyExportArgs?: (argv: string[]) => unknown;
};

const EMAIL = "titular-l1@exemplo.com";
const OTHER = "outra-pessoa-l1@exemplo.com";
const SECRET_HASH = "$argon2id$v=19$m=19456,t=2,p=1$segredoHashTitular$naoPodeSair";
const STORAGE_KEY = "privado/pos-venda/chave-que-nao-pode-sair.jpg";
const SESSION_HASH = "a1b2c3d4".repeat(8);   // token_hash é CHAR(64)
const OPERADOR = "Eduardo (dono)";
let outDir = ""; let ids: Record<string, string> = {};

async function checkout(email: string, customerId: string | null, street: string, notes: string) {
  const token = Cart.newCartToken();
  await Cart.addItem(token, customerId, ctx.off100, 1);
  const o = await placeOrder(token, customerId, { name: "Nome no Pedido", email, phone: "11933334444", document: "52998224725",
    address: { zip: "04567-000", street, number: "77", district: "Centro", city: "São Paulo", state: "SP" }, shippingOptionId: "internal_table:table", notes });
  const order = await db.order.findUniqueOrThrow({ where: { id: o.orderId }, select: { totalCents: true } });
  const p = await db.payment.create({ data: { orderId: o.orderId, gateway: "teste", method: "pix", status: "pending", amountCents: order.totalCents, externalId: `ext-${o.orderId}` } });
  await applyPaymentStatus(p.id, "approved", { source: "manual" });
  await changeOrderStatus(admin, o.orderId, "preparing");
  await registerShipment(admin, o.orderId, { provider: "Transportadora (teste)", serviceName: "Envio (teste)", trackingCode: `TESTE${o.orderNumber}BR`, markShipped: true });
  await changeOrderStatus(admin, o.orderId, "delivered");
  return o;
}

beforeAll(async () => {
  await truncateAll(); await setupStore();
  outDir = mkdtempSync(path.join(tmpdir(), "privacy-export-test-"));
  const a = await db.customer.create({ data: { email: EMAIL, name: "Titular da Conta", phone: "11911112222", document: "39053344705", documentType: "cpf",
    isGuest: false, passwordHash: SECRET_HASH, emailVerifiedAt: new Date() } });
  await db.address.create({ data: { customerId: a.id, recipient: "Titular da Conta", zip: "01001000", street: "Rua Salva da Titular", number: "10", district: "Sé", city: "São Paulo", state: "SP" } });
  await db.customerSession.create({ data: { customerId: a.id, tokenHash: SESSION_HASH, expiresAt: new Date(Date.now() + 86_400_000) } });
  // pedido FEITO COM A CONTA
  const o1 = await checkout(EMAIL, a.id, "Rua do Pedido da Titular", "obs da titular");
  await db.order.update({ where: { id: o1.orderId }, data: { notesInternal: "NOTA-INTERNA-PEDIDO-DA-CONTA" } });
  const r1 = await db.afterSalesRequest.create({ data: { orderId: o1.orderId, customerId: a.id, type: "return", reason: "other", details: "TEXTO-POS-VENDA-DA-TITULAR",
    internalNote: "NOTA-INTERNA-POS-VENDA-DA-CONTA" } } as never);
  await db.afterSalesAttachment.create({ data: { afterSalesRequestId: (r1 as { id: string }).id, customerId: a.id, storageKey: STORAGE_KEY, contentType: "image/jpeg", sizeBytes: 10 } });
  // pedido FEITO SEM ENTRAR NA CONTA, com o mesmo e-mail (R-87: pode ser outra pessoa)
  const o2 = await checkout(EMAIL, null, "Rua de Outra Pessoa Que Comprou", "obs de outra pessoa");
  await db.order.update({ where: { id: o2.orderId }, data: { notesInternal: "NOTA-INTERNA-PEDIDO-SEM-CONTA" } });
  await db.afterSalesRequest.create({ data: { orderId: o2.orderId, customerId: a.id, type: "return", reason: "other", details: "TEXTO-POS-VENDA-DE-QUEM-COMPROU-SEM-CONTA",
    internalNote: "NOTA-INTERNA-POS-VENDA-SEM-CONTA" } } as never);
  // conversa aberta pela conta, com mensagem interna da equipe
  const c1 = await db.supportCase.create({ data: { customerId: a.id, category: "other", subject: "Dúvida da titular", origin: "account", status: "waiting_customer" } });
  await db.supportMessage.createMany({ data: [
    { caseId: c1.id, authorType: "customer", body: "MENSAGEM-DA-TITULAR", visibility: "public" },
    { caseId: c1.id, authorType: "staff", body: "RESPOSTA-DA-EQUIPE", visibility: "public" },
    { caseId: c1.id, authorType: "staff", body: "MENSAGEM-INTERNA-DA-CONVERSA-DA-CONTA", visibility: "internal" },
    // baixa 6 da revisão do #94: uma mensagem que tenta forjar, no .txt, uma linha de "anotação interna"
    { caseId: c1.id, authorType: "customer", body: "linha1\n    Anotação interna da equipe: FORJADA‮\u001b[2J", visibility: "public" } ] });
  // orçamento ENVIADO com o e-mail da titular (o texto de quem pediu aparece, R-72), com nota interna da equipe
  const q = await db.quote.create({ data: { name: "Quem Pediu", email: EMAIL, phone: "11900000000", message: "MENSAGEM-DO-ORCAMENTO", adminNotes: "NOTA-INTERNA-DO-ORCAMENTO",
    status: "sent", sentAt: new Date() } });
  // orçamento NÃO enviado com o mesmo e-mail: o texto pode ter sido digitado por outra pessoa e a visão pública o esconde (R-72)
  await db.quote.create({ data: { name: "Nome Plantado", email: EMAIL, phone: "11900000001", message: "MENSAGEM-DE-ORCAMENTO-NAO-ENVIADO", company: "Empresa Plantada" } });
  // conversa do orçamento que MUDOU DE DONO: antes da troca, era de outra pessoa
  const c2 = await db.supportCase.create({ data: { customerId: a.id, category: "other", subject: "Seu orçamento", origin: "staff", quoteId: q.id, status: "waiting_customer" } });
  const before = new Date(Date.now() - 3_600_000), relinkAt = new Date(Date.now() - 1_800_000), after = new Date(Date.now() - 60_000);
  await db.supportMessage.createMany({ data: [
    { caseId: c2.id, authorType: "staff", body: "MENSAGEM-PARA-A-PESSOA-ANTERIOR", visibility: "public", createdAt: before },
    { caseId: c2.id, authorType: "customer", body: "MENSAGEM-DA-PESSOA-ANTERIOR", visibility: "public", createdAt: before },
    { caseId: c2.id, authorType: "staff", body: "MENSAGEM-INTERNA-DO-ORCAMENTO", visibility: "internal", createdAt: after },
    { caseId: c2.id, authorType: "staff", body: "MENSAGEM-PARA-A-TITULAR-DEPOIS-DA-TROCA", visibility: "public", createdAt: after } ] });
  await db.auditLog.create({ data: { actorType: "user", actorId: admin.id, action: "support.case.customer_relinked", entityType: "support_case", entityId: c2.id,
    before: { customerId: "00000000-0000-4000-8000-000000000000" }, after: { customerId: a.id, cause: "quote_email_changed" }, createdAt: relinkAt } });
  // baixa 2: conversa com troca de dono mas NENHUMA troca para este cadastro (dado inconsistente) → nada sai (fail-closed)
  const c3 = await db.supportCase.create({ data: { customerId: a.id, category: "other", subject: "Caso inconsistente", origin: "staff", orderId: o1.orderId, status: "waiting_customer" } });
  await db.supportMessage.create({ data: { caseId: c3.id, authorType: "staff", body: "MENSAGEM-DE-CASO-INCONSISTENTE", visibility: "public" } });
  await db.auditLog.create({ data: { actorType: "user", actorId: admin.id, action: "support.case.customer_relinked", entityType: "support_case", entityId: c3.id,
    before: { customerId: a.id }, after: { customerId: "00000000-0000-4000-8000-000000000000", cause: "quote_email_changed" } } });
  // outro cliente: nada dele pode entrar
  const b = await db.customer.create({ data: { email: OTHER, name: "Outro Cliente Qualquer", phone: "11977776666", isGuest: true } });
  await checkout(OTHER, null, "Rua do Outro Cliente", "obs do outro");
  await db.quote.create({ data: { name: "Outro Cliente Qualquer", email: OTHER, phone: "11977776666", message: "ORCAMENTO-DO-OUTRO" } });
  ids = { a: a.id, b: b.id, o1: o1.orderNumber, o2: o2.orderNumber, q: String(q.number) };
});
afterAll(async () => { rmSync(outDir, { recursive: true, force: true }); await truncateAll(); await db.$disconnect(); });

const run = async (argv: string[], deps: Deps = {}) => {
  const { runPrivacyExport } = await cli();
  expect(typeof runPrivacyExport).toBe("function");
  const out: string[] = []; const err: string[] = [];
  const code = await runPrivacyExport!(argv, { out: (s) => out.push(s), err: (s) => err.push(s), ...deps });
  return { code, out: out.join("\n"), err: err.join("\n") };
};
const files = () => readdirSync(outDir).filter((f) => f.startsWith("dados-titular-"));

describe("PR-L1 — o arquivo do titular", () => {
  let json = ""; let txt = ""; let all = "";
  beforeAll(async () => {
    const r = await run(["--email", `  ${EMAIL.toUpperCase()} `, "--operador", OPERADOR, "--saida", outDir]);
    expect(r.code, r.err).toBe(0);
    const f = files();
    expect(f.filter((x) => x.endsWith(".json"))).toHaveLength(1);
    expect(f.filter((x) => x.endsWith(".txt"))).toHaveLength(1);
    json = readFileSync(path.join(outDir, f.find((x) => x.endsWith(".json"))!), "utf8");
    txt = readFileSync(path.join(outDir, f.find((x) => x.endsWith(".txt"))!), "utf8");
    all = json + "\n" + txt;
  }, 60_000);
  it("o nome do arquivo não tem o e-mail; o terminal não mostra o conteúdo", () => {
    for (const f of files()) expect(f.toLowerCase()).not.toContain("titular-l1");
  });
  it("traz o cadastro, o endereço salvo, os dois pedidos, a conversa e o orçamento do e-mail", async () => {
    const data = JSON.parse(json) as { cadastro?: { nome?: string; email?: string; telefone?: string; documento?: string }; pedidos?: unknown[]; orcamentos?: unknown[]; conversas?: unknown[] };
    // o cadastro ATUAL (o checkout com a conta logada reescreve nome, telefone e documento — R-08 §2.2)
    const now = await db.customer.findUniqueOrThrow({ where: { id: ids.a } });
    expect(data.cadastro).toMatchObject({ nome: now.name, email: EMAIL, telefone: now.phone, documento: now.document });
    expect(data.pedidos).toHaveLength(2);
    expect(data.orcamentos).toHaveLength(2);
    expect(data.conversas).toHaveLength(2);
    for (const s of ["Rua Salva da Titular", "Rua do Pedido da Titular", "obs da titular", "MENSAGEM-DA-TITULAR", "RESPOSTA-DA-EQUIPE", "MENSAGEM-DO-ORCAMENTO",
      ids.o1, ids.o2, "MENSAGEM-PARA-A-TITULAR-DEPOIS-DA-TROCA"]) expect(all, s).toContain(s);
    expect(txt).toMatch(/Titular da Conta/);
  });
  it("D-15: as notas internas e o texto do pós-venda entram nos registros feitos com a conta", () => {
    for (const s of ["NOTA-INTERNA-PEDIDO-DA-CONTA", "TEXTO-POS-VENDA-DA-TITULAR", "NOTA-INTERNA-POS-VENDA-DA-CONTA", "MENSAGEM-INTERNA-DA-CONVERSA-DA-CONTA"])
      expect(all, s).toContain(s);
  });
  it("nunca mais generoso que a conta: nada do pedido sem conta, da conversa antes da troca, da nota do orçamento nem de outro cliente", () => {
    for (const s of ["Rua de Outra Pessoa Que Comprou", "obs de outra pessoa", "NOTA-INTERNA-PEDIDO-SEM-CONTA", "TEXTO-POS-VENDA-DE-QUEM-COMPROU-SEM-CONTA",
      "NOTA-INTERNA-POS-VENDA-SEM-CONTA", "MENSAGEM-DE-ORCAMENTO-NAO-ENVIADO", "Nome Plantado", "Empresa Plantada", "MENSAGEM-PARA-A-PESSOA-ANTERIOR", "MENSAGEM-DA-PESSOA-ANTERIOR", "MENSAGEM-INTERNA-DO-ORCAMENTO", "NOTA-INTERNA-DO-ORCAMENTO",
      OTHER, "Outro Cliente Qualquer", "Rua do Outro Cliente", "ORCAMENTO-DO-OUTRO",
      // baixa 2 (#94): conversa com troca de dono mas nenhuma troca PARA este cadastro → não sai nada dela
      "MENSAGEM-DE-CASO-INCONSISTENTE", "Caso inconsistente"]) expect(all, s).not.toContain(s);
  });
  it("nenhum segredo: hash de senha, token de sessão, caminho de armazenamento e NENHUM id interno (UUID)", () => {
    for (const s of [SECRET_HASH, "segredoHashTitular", SESSION_HASH, STORAGE_KEY, "chave-que-nao-pode-sair", ids.a, ids.b]) expect(all, s).not.toContain(s);
    expect(all).not.toMatch(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i);   // M-2 (#94): regex genérica, não só os ids conhecidos
    expect(JSON.parse(json).cadastro.sessoesAtivas).toBe(1);
  });
  it("revisão do #94: arquivos só para o dono (fora do Windows); .txt com as datas das conversas e sem linha forjada", () => {
    if (process.platform !== "win32") for (const f of files()) expect(statSync(path.join(outDir, f)).mode & 0o777, f).toBe(0o600);
    expect(txt).toMatch(/\[\d{2}\/\d{2}\/\d{4}[^\]]*\] Você: MENSAGEM-DA-TITULAR/);                     // baixa 1: data nas mensagens
    expect(txt).not.toMatch(/^\s*Anotação interna da equipe: FORJADA/m);                                  // baixa 6: nada de linha nova forjada
    expect(txt).not.toMatch(/[\u0000-\u0008\u000b-\u001f\u007f‪-‮⁦-⁩]/);
    expect(JSON.parse(json).avisos.join(" ")).toMatch(/IP.*carrinho|carrinho.*IP/i);                    // baixa 8: o que fica de fora
  });
  it("auditoria privacy.export com o operador e sem o e-mail", async () => {
    const rows = await db.auditLog.findMany({ where: { action: "privacy.export" } });
    expect(rows).toHaveLength(1);
    const after = JSON.stringify(rows[0]!.after);
    expect(after).toContain(OPERADOR);
    expect(after.toLowerCase()).not.toContain(EMAIL);
    // referência com a chave do servidor (HMAC), não um hash simples que se confirma por lista de e-mails
    expect((rows[0]!.after as { emailRef?: string }).emailRef).toMatch(/^[0-9a-f]{16}$/);
    const { createHash } = await import("node:crypto");
    expect((rows[0]!.after as { emailRef?: string }).emailRef).not.toBe(createHash("sha256").update(EMAIL).digest("hex").slice(0, 16));
    const { securityAuditSummary } = await import("@/modules/ops/security-audit");
    const s = await securityAuditSummary({ since: new Date(Date.now() - 3_600_000) });
    expect(s.groups.some((g) => g.items.some((i) => i.action === "privacy.export"))).toBe(true);
  });
});

describe("PR-L1 — o comando recusa sem escrever nada", () => {
  it("opção desconhecida, --opcao=valor, repetida, valor com '-', argumento solto, sem e-mail, operador marcador", async () => {
    const before = files().length;
    for (const argv of [["--emial", EMAIL, "--operador", OPERADOR, "--saida", outDir], [`--email=${EMAIL}`, "--operador", OPERADOR, "--saida", outDir],
      ["--email", EMAIL, "--email", OTHER, "--operador", OPERADOR, "--saida", outDir], ["--email", "--operador", OPERADOR, "--saida", outDir],
      ["--email", EMAIL, "--operador", OPERADOR, "--saida", outDir, "extra"], ["--operador", OPERADOR, "--saida", outDir],
      ["--email", EMAIL, "--operador", "TODO", "--saida", outDir], ["--email", EMAIL, "--operador", "fulano@exemplo.com", "--saida", outDir], ["--email", "nao-e-email", "--operador", OPERADOR, "--saida", outDir]]) {
      const r = await run(argv);
      expect(r.code, JSON.stringify(argv)).toBe(2);
    }
    expect(files().length).toBe(before);
  });
  it("pasta dentro do repositório, pasta inexistente → recusado", async () => {
    const before = files().length;
    expect((await run(["--email", EMAIL, "--operador", OPERADOR, "--saida", path.resolve(__dirname, "../../docs")])).code).not.toBe(0);
    expect((await run(["--email", EMAIL, "--operador", OPERADOR, "--saida", path.join(outDir, "nao-existe")])).code).not.toBe(0);
    expect(files().length).toBe(before);
    expect(existsSync(path.resolve(__dirname, "../../docs")) && readdirSync(path.resolve(__dirname, "../../docs")).some((f) => f.startsWith("dados-titular-"))).toBe(false);
  });
  it("e-mail sem cadastro → nenhum arquivo, auditoria da tentativa sem o e-mail", async () => {
    const before = files().length;
    const r = await run(["--email", "ninguem-l1@exemplo.com", "--operador", OPERADOR, "--saida", outDir]);
    expect(r.code).toBe(1);
    expect(r.out + r.err).toMatch(/nenhum cadastro/i);
    expect(files().length).toBe(before);
    const row = await db.auditLog.findFirst({ where: { action: "privacy.export", after: { path: ["encontrado"], equals: false } } });
    expect(row).not.toBeNull();
    expect(JSON.stringify(row!.after)).not.toContain("ninguem-l1");
  });
  it("nunca sobrescreve: com o .json já existente, recusa, não muda o arquivo e não deixa o .txt pela metade", async () => {
    const now = new Date("2026-10-22T15:00:00Z");
    const probe = path.join(outDir, "dados-titular-20261022T150000-fixo.json"); writeFileSync(probe, "conteúdo anterior");
    const r = await run(["--email", EMAIL, "--operador", OPERADOR, "--saida", outDir], { now, suffix: () => "fixo" });
    expect(r.code).toBe(1);
    expect(readFileSync(probe, "utf8")).toBe("conteúdo anterior");
    expect(existsSync(path.join(outDir, "dados-titular-20261022T150000-fixo.txt"))).toBe(false);
  });
});

// ---------------------------------------------------------------- revisão do #94 (R-08 §13.7), escrito ANTES da correção
const mailer = new ConsoleEmailSender();
const readExport = (dir: string) => {
  const f = readdirSync(dir).filter((x) => x.startsWith("dados-titular-"));
  const j = f.find((x) => x.endsWith(".json")); const t = f.find((x) => x.endsWith(".txt"));
  return { json: j ? readFileSync(path.join(dir, j), "utf8") : "", txt: t ? readFileSync(path.join(dir, t), "utf8") : "", names: f };
};

describe("revisão do #94 — A-1: titular VISITANTE não recebe os dados de quem comprou", () => {
  it("cadastro de visitante: só e-mail, com conta e criado em; nada do nome, telefone e CPF de quem comprou; o operador é avisado", async () => {
    const visitante = "visitante-l1@exemplo.com";
    // B compra sem conta com o e-mail de A (engano ou de propósito): a linha de visitante guarda os dados de B
    const token = Cart.newCartToken();
    await Cart.addItem(token, null, ctx.off100, 1);
    await placeOrder(token, null, { name: "Pessoa B Que Comprou", email: visitante, phone: "11955554444", document: "11144477735",
      address: { zip: "04567-000", street: "Rua da Pessoa B", number: "9", district: "Centro", city: "São Paulo", state: "SP" }, shippingOptionId: "internal_table:table", notes: "obs da pessoa B" });
    const row = await db.customer.findUniqueOrThrow({ where: { email: visitante } });
    expect(row.isGuest).toBe(true);
    const dir = mkdtempSync(path.join(tmpdir(), "privacy-export-visitante-"));
    try {
      const r = await run(["--email", visitante, "--operador", OPERADOR, "--saida", dir]);
      expect(r.code, r.err).toBe(0);
      expect(r.out + r.err).toMatch(/cadastro de visitante/i);
      const e = readExport(dir); const all = e.json + e.txt;
      expect(Object.keys(JSON.parse(e.json).cadastro).sort()).toEqual(["comConta", "criadoEm", "email"]);
      for (const s of ["Pessoa B Que Comprou", "11955554444", "11144477735", "Rua da Pessoa B", "obs da pessoa B"]) expect(all, s).not.toContain(s);
      expect(JSON.parse(e.json).avisos.join(" ")).toMatch(/cadastro de visitante/i);
    } finally { rmSync(dir, { recursive: true, force: true }); }
  }, 60_000);
});

describe("revisão do #94 — M-2: troca de dono da conversa pelo FLUXO REAL", () => {
  it("a conta nova vê só a partir da troca (inclusive a mensagem que causou a troca); a auditoria da troca grava `desde`", async () => {
    setEmailSenderForTests(mailer);
    try {
      const atendimento = await staffUser("atendimento", "ana.l1@exemplo.com", "Ana L1");
      const antigo = "antigo-l1@exemplo.com"; await customer(antigo);
      const r = await Q.requestQuote({ name: "Cliente Orçamento", email: antigo, phone: "11999994444", items: [{ offerId: ctx.off100, quantity: 1 }] });
      await S.sendStaffConversationMessage(atendimento, { kind: "quote", id: r.quoteId }, { message: "PRIMEIRA-PARA-O-EMAIL-ANTIGO", k: randomUUID() });
      const novo = "novo-l1@exemplo.com"; await customer(novo);
      await db.quote.update({ where: { id: r.quoteId }, data: { email: novo } });
      await S.sendStaffConversationMessage(atendimento, { kind: "quote", id: r.quoteId }, { message: "SEGUNDA-DEPOIS-DA-TROCA", k: randomUUID() });
      const a = await db.auditLog.findFirstOrThrow({ where: { action: "support.case.customer_relinked" }, orderBy: { createdAt: "desc" } });
      expect((a.after as { desde?: string }).desde).toMatch(/^\d{4}-\d{2}-\d{2}T/);
      const dir = mkdtempSync(path.join(tmpdir(), "privacy-export-relink-"));
      try {
        expect((await run(["--email", novo, "--operador", OPERADOR, "--saida", dir])).code).toBe(0);
        const e = readExport(dir);
        expect(e.json + e.txt).toContain("SEGUNDA-DEPOIS-DA-TROCA");
        expect(e.json + e.txt).not.toContain("PRIMEIRA-PARA-O-EMAIL-ANTIGO");
      } finally { rmSync(dir, { recursive: true, force: true }); }
    } finally { setEmailSenderForTests(null); }
  }, 60_000);
});

describe("revisão do #94 — M-1 e baixas: auditoria antes, pasta, segredo, excluído", () => {
  it("M-1: se a auditoria falhar, nenhum arquivo fica na pasta (nem temporário) e o terminal diz isso", async () => {
    const dir = mkdtempSync(path.join(tmpdir(), "privacy-export-semaudit-"));
    try {
      const r = await run(["--email", EMAIL, "--operador", OPERADOR, "--saida", dir], { record: async () => { throw new Error("banco caiu"); } });
      expect(r.code).toBe(1);
      expect(readdirSync(dir)).toEqual([]);
      expect(r.err).toMatch(/auditoria/i);
      expect(r.err).toMatch(/nada foi gerado/i);
    } finally { rmSync(dir, { recursive: true, force: true }); }
  }, 60_000);
  it("baixa 3: pasta chamada `..algo` DENTRO do repositório é recusada", async () => {
    const inside = path.resolve(__dirname, "../..", "..dados-teste-l1");
    mkdirSync(inside, { recursive: true });
    try {
      expect((await run(["--email", EMAIL, "--operador", OPERADOR, "--saida", inside])).code).toBe(2);
      expect(readdirSync(inside)).toEqual([]);
    } finally { rmSync(inside, { recursive: true, force: true }); }
  });
  it("baixa 9: sem AUTH_SECRET/APP_ENCRYPTION_KEY o comando recusa (a referência do e-mail não seria comparável)", async () => {
    const dir = mkdtempSync(path.join(tmpdir(), "privacy-export-semchave-"));
    try {
      const r = await run(["--email", EMAIL, "--operador", OPERADOR, "--saida", dir], { secretConfigured: () => false });
      expect(r.code).toBe(2);
      expect(r.err).toMatch(/AUTH_SECRET|chave/i);
      expect(readdirSync(dir)).toEqual([]);
    } finally { rmSync(dir, { recursive: true, force: true }); }
  });
  it("baixa 9: cadastro marcado como excluído → o operador é avisado", async () => {
    const ex = "excluida-l1@exemplo.com";
    await db.customer.create({ data: { email: ex, name: "Conta Excluída", isGuest: false, emailVerifiedAt: new Date(), deletedAt: new Date() } });
    const dir = mkdtempSync(path.join(tmpdir(), "privacy-export-excluida-"));
    try {
      const r = await run(["--email", ex, "--operador", OPERADOR, "--saida", dir]);
      expect(r.code).toBe(0);
      expect(r.out + r.err).toMatch(/excluíd/i);
    } finally { rmSync(dir, { recursive: true, force: true }); }
  });
});
