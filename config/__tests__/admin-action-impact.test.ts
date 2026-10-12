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
/** "<pasta relativa ao painel>/<função>" de cada server action exportada (raiz do painel = "."). */
const exportedActions = () => walk(ADMIN).filter((f) => f.endsWith(`${sep}actions.ts`)).flatMap((f) => {
  const dir = relative(ADMIN, join(f, "..")).split(sep).join("/") || ".";
  return [...readFileSync(f, "utf8").matchAll(/^export (?:async )?function (\w+)/gm)].map((m) => `${dir}/${m[1]}`);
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

describe("telas de dinheiro e pedido — as chaves certas", () => {
  const expectKeys = (file: string, ks: string[]) => { const src = read(file); expect(ks.filter((k) => !src.includes(`"${k}"`)), file).toEqual([]); };
  it("pedido no painel", () => expectKeys(join(ADMIN, "pedidos", "[id]", "page.tsx"),
    ["order.prepare", "order.ship", "order.deliver", "order.shipment_save", "cancellation.execute", "refund.execute", "payment.verify", "exception.allocate_stock", "exception.acknowledge"]));
  it("estorno na lista (pedido e pós-venda)", () => expectKeys(join("src", "components", "admin", "refund-entry.tsx"), ["payment.verify", "refund.review_unknown"]));
  it("pós-venda", () => expectKeys(join(ADMIN, "pos-venda", "[id]", "page.tsx"),
    ["after_sales.decide.under_review", "after_sales.decide.approved", "after_sales.decide.rejected", "after_sales.decide.completed", "cancellation.execute", "cancellation.refund",
      "return.authorize", "return.label", "return.ship_manual", "return.cancel", "return.receive", "return.inspect", "return.quarantine_release", "return.quarantine_discard",
      "refund.return", "refund.confirm_manual", "refund.cancel_manual"]));
  it("orçamento", () => expectKeys(join(ADMIN, "orcamentos", "[id]", "page.tsx"),
    ["quote.edit", "quote.start", "quote.send", "quote.send_offline", "quote.reject", "quote.expire", "quote.reopen", "quote.convert", "quote.whatsapp"]));
  it("usuários (acesso)", () => expectKeys(join(ADMIN, "usuarios", "page.tsx"), ["access.user_create", "access.password_reset", "access.roles", "access.deactivate", "access.reactivate"]));
});
