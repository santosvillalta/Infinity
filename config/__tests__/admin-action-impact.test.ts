/**
 * Painel de impacto em TODA ação sensível do painel (pedido do dono, 11/10/2026; docs/03-funcionalidades/PAINEL_IMPACTO_ACOES.md).
 *  - "situações futuras": toda server action exportada de `src/app/(admin)/admin/**\/actions.ts` está classificada no registro
 *    `ACTION_IMPACT` (chaves do painel ou "fora" com motivo) — action nova sem classificação faz este teste falhar;
 *  - fonte única: toda chave do registro existe em `ADMIN_ACTIONS`, toda chave do config serve a alguma action e aparece em
 *    alguma tela do painel;
 *  - achados A1–A5 da Fase 1 (texto diferente do código) travados;
 *  - as telas de dinheiro e pedido mostram as chaves certas (lê o código, como `checkout-session-panel.test.ts`).
 */
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { describe, expect, it } from "vitest";
import { ADMIN_ACTIONS } from "../admin-actions";

const ADMIN = join("src", "app", "(admin)", "admin");
const walk = (dir: string): string[] => readdirSync(dir).flatMap((n) => { const p = join(dir, n); return statSync(p).isDirectory() ? walk(p) : [p]; });
/** Nomes exportados de um arquivo de actions: `export [async] function x` e `export const x = [async] (…) =>` (revisão do #59, B14). */
const exportedNames = (src: string) => [...src.matchAll(/^export (?:async )?function (\w+)|^export const (\w+)\s*=\s*(?:async\b|\()/gm)].map((m) => m[1] ?? m[2]);
/** "<pasta relativa ao painel>/<função>" de cada server action exportada (raiz do painel = "."). */
const exportedActions = () => walk(ADMIN).filter((f) => f.endsWith(`${sep}actions.ts`)).flatMap((f) => {
  const dir = relative(ADMIN, join(f, "..")).split(sep).join("/") || ".";
  return exportedNames(readFileSync(f, "utf8")).map((n) => `${dir}/${n}`);
});
const screens = [...walk(ADMIN), ...walk(join("src", "components", "admin"))]
  .filter((f) => f.endsWith(".tsx") && !/impact-panel\.tsx$|ops-action\.tsx$/.test(f)).map((f) => readFileSync(f, "utf8")).join("\n");
const read = (p: string) => readFileSync(p, "utf8");
type Registry = Record<string, readonly string[] | { fora: string }>;
const registry = async () => ((await import("../admin-action-impact")) as { ACTION_IMPACT: Registry }).ACTION_IMPACT;
const keys = Object.keys(ADMIN_ACTIONS) as (keyof typeof ADMIN_ACTIONS)[];
const def = (k: string) => (ADMIN_ACTIONS as Record<string, (typeof ADMIN_ACTIONS)[keyof typeof ADMIN_ACTIONS] | undefined>)[k];

describe("registro ACTION_IMPACT — toda action do painel classificada", () => {
  it("toda server action exportada está no registro, e o registro não tem action que não existe", async () => {
    const reg = await registry();
    const found = exportedActions().sort();
    expect(found.length).toBeGreaterThan(100);
    expect(found.filter((a) => !(a in reg)), "actions sem classificação (chave do painel ou { fora: motivo })").toEqual([]);
    // `link:` = botão que não é server action (ex.: abrir o WhatsApp), com painel — não precisa de action correspondente
    expect(Object.keys(reg).filter((a) => !a.startsWith("link:") && !found.includes(a)), "entradas sem action correspondente").toEqual([]);
  });
  it("B14: server action do painel só em actions.ts (\"use server\" em outro arquivo escaparia do registro); a varredura pega os dois jeitos de exportar", () => {
    const fora = walk(ADMIN).filter((f) => /\.(ts|tsx)$/.test(f) && !f.endsWith(`${sep}actions.ts`) && /["']use server["']/.test(readFileSync(f, "utf8")));
    expect(fora, "arquivos do painel com \"use server\" fora de actions.ts").toEqual([]);
    expect(exportedNames("export async function a() {}\nexport function b() {}\nexport const c = async (fd: FormData) => {};\nexport const d = (fd: FormData) => {};\nexport const E = 1;\nexport type F = {};")).toEqual(["a", "b", "c", "d"]);
  });
  it("cada entrada tem chave(s) do config ou um motivo para ficar fora", async () => {
    for (const [a, v] of Object.entries(await registry())) {
      if (Array.isArray(v)) { expect(v.length, a).toBeGreaterThan(0); for (const k of v) expect(def(k), `${a} → ${k}`).toBeDefined(); }
      else expect((v as { fora: string }).fora.length, a).toBeGreaterThan(10);
    }
  });
  it("toda chave do config serve a alguma action e aparece em alguma tela do painel", async () => {
    const used = new Set(Object.values(await registry()).flatMap((v) => (Array.isArray(v) ? v : [])));
    expect(keys.filter((k) => !used.has(k)), "chaves sem action").toEqual([]);
    expect(keys.filter((k) => !screens.includes(`"${k}"`)), "chaves sem tela").toEqual([]);
  });
  it("todo texto está completo (cliente, operação, financeiro e como desfazer)", () => {
    for (const k of keys) { const d = def(k)!; for (const f of ["label", "customer", "operation", "money", "undo"] as const) expect(d[f].trim().length, `${k}.${f}`).toBeGreaterThan(2); }
  });
});

describe("achados da Fase 1 — texto igual ao código", () => {
  it("A1: decidir o pós-venda é uma chave por situação; aprovar, recusar e concluir não voltam atrás (AFTER_SALES_TRANSITIONS)", () => {
    expect(def("after_sales.decide")).toBeUndefined();
    for (const s of ["approved", "rejected", "completed"]) expect(def(`after_sales.decide.${s}`)?.reversibility, s).toBe("irreversible");
    expect(def("after_sales.decide.under_review")).toBeDefined();
    for (const s of ["under_review", "approved", "rejected", "completed"]) expect(def(`after_sales.decide.${s}`)!.undo).not.toMatch(/reconsiderar/i);
    expect(def("after_sales.decide.rejected")!.operation).toMatch(/expedição/);
  });
  it("A2: cancelar não promete que a cobrança do Mercado Pago deixa de valer (só pede, sem prova); a linha da retida do #57 fica", () => {
    const c = ADMIN_ACTIONS["cancellation.execute"];
    expect(c.customer).not.toMatch(/deixa de valer/);
    expect(c.customer).toMatch(/pede/);
    expect(c.customer).toMatch(/Mercado Pago/);
    expect(c.money).toMatch(/retida no Mercado Pago/);
    expect(c.money).toMatch(/não é devolvida por este botão/);
  });
  it("A3: salvar a expedição (reversível, sem e-mail) é diferente de marcar como enviado (irreversível, com e-mail)", () => {
    expect(def("order.shipment_save")?.reversibility).toBe("reversible");
    expect(def("order.shipment_save")!.customer).toMatch(/sem e-mail/i);
    expect(ADMIN_ACTIONS["order.ship"].reversibility).toBe("irreversible");
    expect(ADMIN_ACTIONS["order.ship"].customer).toMatch(/e-mail/);
  });
  it("A4: estornar diz o e-mail na hora, os desfechos e que o Checkout Pro não estorna pela Infinity; variantes próprias", () => {
    const r = ADMIN_ACTIONS["refund.execute"];
    expect(r.customer).toMatch(/reembolso iniciado/);
    expect(`${r.operation} ${r.money}`).toMatch(/desconhecido/);
    expect(`${r.money} ${"risk" in r ? r.risk : ""}`).toMatch(/Checkout Pro/);
    expect(def("refund.return")).toBeDefined();
    expect(def("cancellation.refund")).toBeDefined();
  });
  it("só consulta ou registro (verificar, ciência, análise, WhatsApp): 'Nada a desfazer', sem o alarme vermelho de irreversível", () => {
    for (const k of ["payment.verify", "exception.acknowledge", "refund.review_unknown", "quote.whatsapp"]) {
      expect(def(k), k).toMatchObject({ cls: "record", reversibility: "none" });
    }
  });
  it("A5: ajustar estoque mostra o painel nas duas telas que ajustam (aba Estoque do produto e tela Estoque)", () => {
    expect(read(join(ADMIN, "produtos", "[id]", "page.tsx"))).toContain('"inventory.adjust"');
    expect(read(join(ADMIN, "estoque", "[id]", "page.tsx"))).toContain('"inventory.adjust"');
  });
});

/** Revisão independente do PR #59 (SHA 8425122): M1–M3 e os itens F/I/O da tabela (B1–B11, B15). Cada frase do serviço travada. */
describe("revisão do #59 — textos iguais ao código", () => {
  const all = (k: string) => { const d = def(k)!; return `${d.customer} ${d.operation} ${d.money} ${d.undo} ${"risk" in d ? d.risk : ""}`; };
  it("M1: concluir um CANCELAMENTO aprovado tem variante própria, Sensível e completa: nada é cancelado/estornado e a retenção da expedição acaba", () => {
    const c = def("after_sales.decide.completed_cancel")!;
    expect(c).toMatchObject({ cls: "sensitive", reversibility: "irreversible" });
    expect(c.operation).toMatch(/Nada é cancelado nem estornado/);
    expect(c.operation).toMatch(/retenção da expedição acaba/);
    expect(`${c.undo} ${"risk" in c ? c.risk : ""}`).toMatch(/depois de executar o cancelamento/);
    const posVenda = read(join(ADMIN, "pos-venda", "[id]", "page.tsx"));
    expect(posVenda).toContain('"after_sales.decide.completed_cancel"');
    expect(posVenda).toMatch(/compact=\{!FULL_DECISIONS\.has\(/);
  });
  it("M2: devolução com envio reverso registrado não se cancela nem se edita pela tela (reversibilidade verdadeira)", () => {
    expect(def("return.ship_manual")).toMatchObject({ reversibility: "irreversible" });
    expect(def("return.ship_manual")!.undo).toMatch(/não se edita/);
    expect(def("return.ship_manual")!.undo).toMatch(/não se cancela por esta tela/);
    expect(def("return.authorize")!.undo).toMatch(/envio reverso/);
    expect(def("return.cancel")!.operation).not.toMatch(/envio reverso manual é encerrado/);
    expect(read(join("docs", "05-seguranca", "REVERSIBILITY_POLICY.md"))).toMatch(/devolução autorizada só até registrar o envio reverso ou receber/);
  });
  it("M3: a descrição do \"Cancelar o pedido (ainda não pago)\" do pós-venda vem da fonte única e não promete cancelar a cobrança", async () => {
    const { CANCEL_UNPAID_SUMMARY } = (await import("../admin-actions")) as unknown as { CANCEL_UNPAID_SUMMARY: string };
    expect(CANCEL_UNPAID_SUMMARY).toMatch(/^Pede ao Mercado Pago o fim do link e o cancelamento das cobranças pendentes \(sem garantia\)/);
    const posVenda = read(join(ADMIN, "pos-venda", "[id]", "page.tsx"));
    expect(posVenda).not.toMatch(/Cancela a cobrança pendente/);
    expect(posVenda).toContain("CANCEL_UNPAID_SUMMARY");
  });
  it("B1/B2: estorno — \"pedido estornado\" só se concluir na hora; recusado depois do \"reembolso iniciado\" manda avisar", () => {
    for (const k of ["refund.execute", "cancellation.refund"]) expect(def(k)!.customer, k).toMatch(/só se concluir na hora/);
    for (const k of ["refund.execute", "cancellation.refund", "refund.return"]) expect(all(k), k).toMatch(/já recebeu “reembolso iniciado”: avise pelo atendimento/);
  });
  it("B3: desfazer importação não promete trava de dependência (o serviço apaga sempre)", () => {
    for (const k of ["import.apply", "import.rollback"]) { expect(all(k), k).not.toMatch(/depender/); expect(all(k), k).toMatch(/sem verificação de dependência/); }
  });
  it("B4: enviado, o frete não trava — só não pode ficar em branco, e o cliente vê a mudança na hora", () => {
    for (const k of ["quote.send", "quote.send_offline", "quote.edit"]) { expect(all(k), k).not.toMatch(/frete trava|frete não muda/); expect(all(k), k).toMatch(/não pode (mais )?ficar em branco/); }
  });
  it("B5: recusar/expirar um orçamento ACEITO e as condições do aceito têm variantes próprias", () => {
    for (const k of ["quote.reject_accepted", "quote.expire_accepted"]) { expect(def(k), k).toMatchObject({ cls: "sensitive", reversibility: "compensable" }); expect(def(k)!.operation, k).toMatch(/aprovação/); }
    expect(def("quote.edit_accepted")!.customer).toMatch(/travad/);
    const orc = read(join(ADMIN, "orcamentos", "[id]", "page.tsx"));
    for (const k of ["quote.reject_accepted", "quote.expire_accepted", "quote.edit_accepted"]) expect(orc, k).toContain(`"${k}"`);
  });
  it("B6: painéis de expedição só quando o serviço aceita: salvar em pago/preparação/enviado; marcar como enviado só com a transição possível", () => {
    const pedido = read(join(ADMIN, "pedidos", "[id]", "page.tsx"));
    expect(pedido).toMatch(/const canSaveShipment = \["paid", "preparing", "shipped"\]\.includes\(o\.status\)/);
    expect(pedido).toMatch(/\{canSaveShipment && <ImpactPanel action="order\.shipment_save" \/>\}/);
    expect(pedido).toMatch(/\{canTransition\(o\.status, "shipped"\) && <div[^>]*>.*<ImpactPanel action="order\.ship" compact \/>/);
    expect(def("order.ship")!.operation).toMatch(/Em preparação/);
  });
  it("B7: depois de cancelar a devolução, o caminho para outra é concluir a solicitação", () => {
    expect(def("return.cancel")!.undo).toMatch(/marque a solicitação como concluída/);
  });
  it("B8: salvar a expedição COM código: o sistema considera que a mercadoria saiu", () => {
    expect(all("order.shipment_save")).toMatch(/mercadoria saiu/);
  });
  it("B9: \"Atualizar rastreio\" grava eventos e avança o envio — tem painel, não \"nada é gravado\"", async () => {
    expect((await registry())["pos-venda/refreshTrackingAction"]).toEqual(["tracking.refresh"]);
    expect(all("tracking.refresh")).toMatch(/grava os eventos/);
  });
  it("B10/B11: verificar estorno ou exceção é chave própria (permissão de estorno) e diz o que um resultado confirmado faz", () => {
    expect(def("refund.verify")).toMatchObject({ permission: "refunds.execute" });
    expect(def("refund.verify")!.money).toMatch(/Estornado/);
    expect(def("refund.review_unknown")!.money).toMatch(/teto/);
    expect(def("support.deescalate")).toMatchObject({ permission: "support.manage" });
    expect(def("return.quarantine_release")!.permission).toEqual(["orders.status", "inventory.write"]);
  });
  it("B15: salvar o preço reativa um preço inativo", () => {
    expect(def("price.set")!.customer).toMatch(/reativa/);
  });
});

describe("B12 — o painel tem nome acessível", () => {
  it("role=group com o nome da ação (renderização real)", async () => {
    const React = await import("react"); const { renderToStaticMarkup } = await import("react-dom/server");
    (globalThis as unknown as { React: typeof React }).React = React;
    const { ImpactPanel } = await import("@/components/admin/impact-panel");
    const out = renderToStaticMarkup(React.createElement(ImpactPanel, { action: "refund.execute" }));
    expect(out).toMatch(/role="group" aria-label="O que acontece: Estornar pagamento"/);
  });
});

describe("telas de dinheiro e pedido — as chaves certas", () => {
  const expectKeys = (file: string, ks: string[]) => { const src = read(file); expect(ks.filter((k) => !src.includes(`"${k}"`)), file).toEqual([]); };
  it("pedido no painel", () => expectKeys(join(ADMIN, "pedidos", "[id]", "page.tsx"),
    ["order.prepare", "order.ship", "order.deliver", "order.shipment_save", "cancellation.execute", "refund.execute", "payment.verify", "refund.verify", "exception.allocate_stock", "exception.acknowledge", "tracking.refresh"]));
  it("estorno na lista (pedido e pós-venda)", () => expectKeys(join("src", "components", "admin", "refund-entry.tsx"), ["refund.verify", "refund.review_unknown"]));
  it("pós-venda", () => expectKeys(join(ADMIN, "pos-venda", "[id]", "page.tsx"),
    ["after_sales.decide.under_review", "after_sales.decide.approved", "after_sales.decide.rejected", "after_sales.decide.completed", "after_sales.decide.completed_cancel", "cancellation.execute", "cancellation.refund", "tracking.refresh",
      "return.authorize", "return.label", "return.ship_manual", "return.cancel", "return.receive", "return.inspect", "return.quarantine_release", "return.quarantine_discard",
      "refund.return", "refund.confirm_manual", "refund.cancel_manual"]));
  it("orçamento", () => expectKeys(join(ADMIN, "orcamentos", "[id]", "page.tsx"),
    ["quote.edit", "quote.start", "quote.send", "quote.send_offline", "quote.reject", "quote.expire", "quote.reopen", "quote.convert", "quote.whatsapp"]));
  it("usuários (acesso)", () => expectKeys(join(ADMIN, "usuarios", "page.tsx"), ["access.user_create", "access.password_reset", "access.roles", "access.deactivate", "access.reactivate"]));
});
