/** Retirada expressa — regras puras do PR A (docs/03-funcionalidades/RETIRADA_EXPRESSA_PLANO.md §3, §10). Sem banco. */
import { describe, expect, it } from "vitest";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { pickupHoursLabel } from "@config/pickup-express";
import { canRevealPickup, codeMatches, eligibility, fitsMotorcycle, isSpCapitalZip, pickupCode, pickupGateOpen, pickupItemNotice, pickupOptionText, pickupRegionLine, pickupSchedule, pickupWhatsappText, pickupWindow, usableSecret } from "../model";

const SECRET = "s".repeat(32);
const box = (weightGrams: number | null, side = 300, quantity = 1) => ({ weightGrams, heightMm: 100, widthMm: 100, lengthMm: side, quantity });
/** Data em horário de São Paulo (UTC−3, sem horário de verão). */
const sp = (iso: string) => new Date(`${iso}-03:00`);

describe("onde vale e o que cabe na moto (§10.2, §10.4)", () => {
  it("só SP capital: 01000–05999 e 08000–08499; com ou sem máscara", () => {
    for (const z of ["01000-000", "05999999", "08000000", "08499-999", "04567-000"]) expect(isSpCapitalZip(z)).toBe(true);
    for (const z of ["00999999", "06000000", "07999999", "08500000", "13000000", "0456700", ""]) expect(isSpCapitalZip(z)).toBe(false);
  });
  it("até 10 kg somados e 50 cm no maior lado; sem peso ou medida não é elegível", () => {
    expect(fitsMotorcycle([box(5000), box(5000)])).toEqual({ ok: true });
    expect(fitsMotorcycle([box(5000, 300, 2), box(1)])).toEqual({ ok: false, reason: "weight" });
    expect(fitsMotorcycle([box(1000, 501)])).toEqual({ ok: false, reason: "size" });
    expect(fitsMotorcycle([box(null)])).toEqual({ ok: false, reason: "missing_dimensions" });
    expect(fitsMotorcycle([])).toEqual({ ok: false, reason: "missing_dimensions" });
  });
});

describe("elegibilidade: falha fechada (chave, segredo, CEP, itens, estoque)", () => {
  const ok = { enabled: true, secret: SECRET, zip: "04567-000", packages: [box(1000)], inStock: true };
  it("tudo certo → elegível", () => expect(eligibility(ok)).toEqual({ ok: true }));
  it.each([
    [{ enabled: false }, "disabled"], [{ secret: undefined }, "no_secret"], [{ secret: "curto" }, "no_secret"],
    [{ zip: "13000-000" }, "zip"], [{ packages: [box(20_000)] }, "weight"], [{ inStock: false }, "stock"],
  ] as const)("%o → %s", (change, reason) => expect(eligibility({ ...ok, ...change })).toEqual({ ok: false, reason }));
});

describe("código de 6 dígitos por HMAC (§3)", () => {
  it("6 dígitos, estável por pedido e versão; muda com a versão, o pedido e o segredo", () => {
    const c = pickupCode(SECRET, "pedido-1");
    expect(c).toMatch(/^\d{6}$/);
    expect(pickupCode(SECRET, "pedido-1")).toBe(c);
    expect(new Set([c, pickupCode(SECRET, "pedido-1", 2), pickupCode(SECRET, "pedido-2"), pickupCode("t".repeat(32), "pedido-1")]).size).toBe(4);
  });
  it("sem segredo utilizável: não gera código (lança) e nunca confere", () => {
    expect(usableSecret(undefined)).toBe(false); expect(usableSecret("x".repeat(31))).toBe(false);
    expect(() => pickupCode(undefined, "p")).toThrow(/PICKUP_CODE_SECRET/);
    expect(codeMatches(undefined, "p", 1, "000000")).toBe(false);
  });
  it("confere o digitado (com espaço/traço), recusa errado, curto e versão antiga", () => {
    const c = pickupCode(SECRET, "p");
    expect(codeMatches(SECRET, "p", 1, `${c.slice(0, 3)} ${c.slice(3)}`)).toBe(true);
    expect(codeMatches(SECRET, "p", 1, c.replace(/^./, (d) => String((Number(d) + 1) % 10)))).toBe(false);
    expect(codeMatches(SECRET, "p", 1, c.slice(0, 5))).toBe(false);
    expect(codeMatches(SECRET, "p", 2, c)).toBe(false);
  });
});

describe("horário (§10.1, §10.5, §10.6) — fuso de São Paulo", () => {
  it("seg 10h: pronto agora; seg 17h01: o preparo de 60 min passa das 18h → amanhã 9h", () => {
    expect(pickupWindow(sp("2026-11-02T10:00:00"))).toEqual({ readyNow: true, nextOpenLabel: null });
    expect(pickupWindow(sp("2026-11-02T17:01:00"))).toEqual({ readyNow: false, nextOpenLabel: "amanhã a partir das 9h" });
  });
  it("seg 7h: hoje a partir das 9h; sáb 12h30: segunda (domingo fechado); sáb 11h: pronto (fecha 13h)", () => {
    expect(pickupWindow(sp("2026-11-02T07:00:00")).nextOpenLabel).toBe("hoje a partir das 9h");
    expect(pickupWindow(sp("2026-11-07T12:30:00")).nextOpenLabel).toBe("segunda a partir das 9h");
    expect(pickupWindow(sp("2026-11-07T11:00:00")).readyNow).toBe(true);
  });
  it("feriado fecha o dia; nenhum dia aberto → sem previsão", () => {
    expect(pickupWindow(sp("2026-11-02T10:00:00"), undefined, ["2026-11-02"]).nextOpenLabel).toBe("amanhã a partir das 9h");
    expect(pickupWindow(sp("2026-11-02T10:00:00"), { 0: null, 1: null, 2: null, 3: null, 4: null, 5: null, 6: null })).toEqual({ readyNow: false, nextOpenLabel: null });
  });
});

describe("revelar endereço e código só com pagamento aprovado (§2)", () => {
  it.each([["paid", "pay", true], ["preparing", "pay", true], ["awaiting_payment", "pay", false], ["paid", null, false], ["cancelled", "pay", false], ["delivered", "pay", false]] as const)(
    "status %s, pagamento %s → %s", (status, settledPaymentId, r) => expect(canRevealPickup({ status, settledPaymentId })).toBe(r));
});

describe("isolamento do módulo (§7.6): fora dele, só a porta de entrada `@/modules/pickup-express`", () => {
  const files = (dir: string): string[] => readdirSync(dir).flatMap((f) => { const p = join(dir, f); return statSync(p).isDirectory() ? files(p) : /\.(ts|tsx)$/.test(f) ? [p] : []; });
  const outside = () => files("src").map((f) => f.replace(/\\/g, "/")).filter((f) => !f.includes("src/modules/pickup-express/") && !f.includes("src/generated/"));
  it("ninguém fora do módulo importa os arquivos internos", () => {
    expect(outside().filter((f) => /modules\/pickup-express\/[a-z-]+["']/.test(readFileSync(f, "utf8")))).toEqual([]);
  });
  it("só os pontos de contato listados importam o módulo (tirar a funcionalidade = estes arquivos)", () => {
    const users = outside().filter((f) => /from "@\/modules\/pickup-express"/.test(readFileSync(f, "utf8"))).sort();
    expect(users).toEqual([
      "src/app/(admin)/admin/frete/actions.ts",
      "src/app/(admin)/admin/frete/page.tsx",
      "src/app/(admin)/admin/pedidos/[id]/page.tsx",
      "src/app/(admin)/admin/pedidos/actions.ts",
      "src/app/(admin)/admin/pedidos/page.tsx",
      "src/app/(storefront)/carrinho/page.tsx",
      "src/app/(storefront)/layout.tsx",
      "src/app/(storefront)/minha-conta/pedidos/[numero]/page.tsx",
      "src/app/(storefront)/p/[slug]/page.tsx",
      "src/app/(storefront)/page.tsx",
      "src/app/(storefront)/pedido/[id]/page.tsx",
      "src/components/admin/pickup-handoff-panel.tsx",
      "src/components/store/pickup-express/pickup-express-card.tsx",
      "src/integrations/shipping/pickup-express/pickup-express-provider.ts",
      "src/modules/checkout/checkout.service.ts",
      "src/modules/notifications/owner-notices.ts",
      "src/modules/ops/readiness.ts",
      "src/modules/shipping/ports/shipping-provider.ts",
      "src/modules/shipping/shipping.service.ts",
    ]);
  });
});

describe("M-2 da revisão do #214: horário por extenso vem da configuração", () => {
  it("os padrões do dono dão o texto aprovado", () => expect(pickupHoursLabel()).toBe("segunda a sexta, das 9h às 18h, e sábado, das 9h às 13h"));
  it("mudou a configuração, muda o texto", () => {
    expect(pickupHoursLabel({ 0: null, 1: [600, 1020], 2: null, 3: null, 4: null, 5: null, 6: null })).toBe("segunda, das 10h às 17h");
    expect(pickupHoursLabel({ 0: [480, 720], 1: [540, 1080], 2: [540, 1110], 3: null, 4: null, 5: null, 6: null })).toBe("domingo, das 8h às 12h, segunda, das 9h às 18h, e terça, das 9h às 18h30");
    expect(pickupHoursLabel({ 0: null, 1: null, 2: null, 3: null, 4: null, 5: null, 6: null })).toBe("sem horário definido");
  });
  it("a tela não escreve horário nem os 7 dias à mão", () => {
    for (const f of ["src/components/store/checkout/checkout-flow.tsx", "src/app/(admin)/admin/frete/page.tsx"]) {
      expect(readFileSync(f, "utf8"), f).not.toMatch(/das 9h às 18h/);
      expect(readFileSync(f, "utf8"), f).not.toMatch(/até 7 dias a partir da retirada/);
    }
  });
});

describe("textos da parte B", () => {
  const f = { complete: true, inStock: true, missingItem: null, stockItem: null };
  it("região: artigo padrão e o que o dono escrever", () => {
    expect(pickupRegionLine("Jabaquara")).toBe("Retirada na região do Jabaquara, São Paulo/SP");
    expect(pickupRegionLine("da Vila Mariana")).toBe("Retirada na região da Vila Mariana, São Paulo/SP");
  });
  it("mensagem do WhatsApp: nº do pedido e espaço para o link; nunca código", () => {
    const t = pickupWhatsappText("1234");
    expect(t).toContain("pedido nº 1234"); expect(t).toContain("[cole aqui o link]"); expect(t).not.toMatch(/\d{6}/); expect(t).not.toMatch(/código/i);
  });
  it("opção: aberta com prazo; perto de fechar e fechada dizem quando retirar; sem dia aberto, nada", () => {
    expect(pickupOptionText(sp("2026-11-02T10:00:00"))).toEqual({ closed: false, note: "Pronto em até 60 min depois do pagamento · hoje até 18h" });
    expect(pickupOptionText(sp("2026-11-02T17:30:00"))).toEqual({ closed: true, note: "Hoje não dá mais tempo de separar. Você paga agora e retira amanhã a partir das 9h." });
    expect(pickupOptionText(sp("2026-11-02T20:00:00"))).toEqual({ closed: true, note: "Loja fechada agora. Você paga agora e retira amanhã a partir das 9h." });
    expect(pickupOptionText(sp("2026-11-02T10:00:00"), { 0: null, 1: null, 2: null, 3: null, 4: null, 5: null, 6: null })).toBeNull();
  });
  it("horário do pedido pago: pronto a partir de, já pronto, e pago tarde demais para hoje", () => {
    expect(pickupSchedule(sp("2026-11-02T10:00:00"), sp("2026-11-02T10:20:00"))).toEqual({ open: true, closeLabel: "hoje até 18h", readyFromLabel: "11h" });
    expect(pickupSchedule(sp("2026-11-02T10:00:00"), sp("2026-11-02T17:50:00"))).toEqual({ open: true, closeLabel: "hoje até 18h", readyFromLabel: null });
    expect(pickupSchedule(sp("2026-11-02T17:40:00"), sp("2026-11-02T17:45:00"))).toEqual({ open: false, nextOpenLabel: "amanhã a partir das 9h" });
  });
  it("portão: aprovado E nada bloqueando; qualquer coisa fora disso fecha", () => {
    const ok = { status: "paid", settledPaymentId: "p", settledPaymentStatus: "approved", refundBlock: null, chargeBlock: null, cancelRequested: false, openExceptions: 0 };
    expect(pickupGateOpen(ok)).toBe(true);
    for (const bad of [{ status: "awaiting_payment" }, { settledPaymentId: null }, { settledPaymentStatus: "partially_refunded" }, { settledPaymentStatus: null }, { refundBlock: "x" }, { chargeBlock: "x" }, { cancelRequested: true }, { openExceptions: 1 }])
      expect(pickupGateOpen({ ...ok, ...bad })).toBe(false);
  });
  it("aviso por item: diz qual e por quê; CEP e chave não geram aviso", () => {
    expect(pickupItemNotice("stock", { ...f, stockItem: "Painel X" })).toContain("Painel X");
    expect(pickupItemNotice("missing_dimensions", { ...f, missingItem: "Fonte Y" })).toContain("Fonte Y");
    expect(pickupItemNotice("weight", f)).toContain("10 kg");
    expect(pickupItemNotice("zip", f)).toBeNull(); expect(pickupItemNotice("disabled", f)).toBeNull();
  });
});
