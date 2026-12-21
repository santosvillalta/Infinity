/**
 * R-221 (Arq 51 — docs/03-funcionalidades/LINK_PARCEIRO.md §5): o formulário do parceiro recusa o que viraria prejuízo ou confusão. O teto do %
 * é o MESMO dos cupons (`config/coupons.ts`): um link repassado em massa nunca dá mais do que um cupom poderia dar.
 */
import { describe, expect, it } from "vitest";
import { couponsConfig as C } from "@config/coupons";
import { partnersConfig as P } from "@config/partners";
import { orderDiscountLabel, parsePartnerForm, partnerFingerprint, partnerLink, partnerState } from "../partner-rules";
import { DEFAULT_POSITIONS, displayFromForm } from "../partner-display";

const NOW = new Date("2026-12-20T15:00:00Z");
const ALL_ON = Object.fromEntries(Object.keys(DEFAULT_POSITIONS).map((k) => [`pos_${k}`, "on"]));
const ok = { name: "RGBTech", slug: "rgbtech", percent: "10", cookieDays: "7", notifyEnabled: "on", notifyEmail: "", startsAt: "", endsAt: "", ...ALL_ON };
const field = (raw: Record<string, string>) => { try { parsePartnerForm(raw, NOW); return null; } catch (e) { return (e as { field?: string }).field ?? "?"; } };

describe("formulário do parceiro", () => {
  it("o caso da RGBTech passa e vira o rascunho esperado", () => {
    expect(parsePartnerForm(ok, NOW)).toEqual({ name: "RGBTech", slug: "rgbtech", percent: 10, cookieDays: 7, notifyEnabled: true, notifyEmail: null,
      startsAt: null, endsAt: null, positions: DEFAULT_POSITIONS,
      // PR 2: sem textos, cor nem caixas da logo no formulário = textos padrão, cor da loja, selo em lugar nenhum
      texts: { topo: null, cartoes: null, produto: null, carrinho: null, checkout: null, email: null, pedido: null }, color: null,
      logoOptions: { plate: "escura", show: { topo: false, cartoes: false, produto: false, carrinho: false, checkout: false } } });
  });
  it("teto do %: o mesmo dos cupons; 0, negativo, quebrado e texto são recusados", () => {
    expect(parsePartnerForm({ ...ok, percent: String(C.maxPercent) }, NOW).percent).toBe(C.maxPercent);
    for (const p of [String(C.maxPercent + 1), "0", "-5", "10.5", "10%", "dez", "", "100"]) expect(field({ ...ok, percent: p }), p).toBe("percent");
  });
  it("dias do clique: 1 até o teto de config/partners", () => {
    expect(parsePartnerForm({ ...ok, cookieDays: String(P.maxCookieDays) }, NOW).cookieDays).toBe(P.maxCookieDays);
    for (const d of ["0", String(P.maxCookieDays + 1), "7.5", "", "x"]) expect(field({ ...ok, cookieDays: d }), d).toBe("cookieDays");
  });
  it("nome e apelido: tamanho, controle e formato do link", () => {
    for (const n of ["R", "a".repeat(61), "RGB\u0000Tech", ""]) expect(field({ ...ok, name: n }), JSON.stringify(n)).toBe("name");
    for (const s of ["RGB Tech", "rgb_tech", "-rgb", "rgbtéch", ""]) expect(field({ ...ok, slug: s }), s).toBe("slug");
    expect(parsePartnerForm({ ...ok, slug: "RGBTECH" }, NOW).slug).toBe("rgbtech");
  });
  it("e-mail do aviso: vazio = e-mail de avisos da loja; inválido recusado; desligar o aviso guarda o endereço", () => {
    expect(parsePartnerForm({ ...ok, notifyEmail: " Dono@Loja.com " }, NOW).notifyEmail).toBe("dono@loja.com");
    expect(field({ ...ok, notifyEmail: "nao-e-email" })).toBe("notifyEmail");
    expect(parsePartnerForm({ ...ok, notifyEnabled: "", notifyEmail: "a@b.co" }, NOW)).toMatchObject({ notifyEnabled: false, notifyEmail: "a@b.co" });
  });
  it("datas no horário de Brasília: fim depois do início, fim no futuro (salvo o fim já salvo), nada a mais de 3 anos", () => {
    const d = parsePartnerForm({ ...ok, startsAt: "2026-12-21T00:00", endsAt: "2027-01-31T23:59" }, NOW);
    expect(d.startsAt?.toISOString()).toBe("2026-12-21T03:00:00.000Z");
    expect(d.endsAt?.toISOString()).toBe("2027-02-01T02:59:00.000Z");
    expect(field({ ...ok, startsAt: "2027-01-10T00:00", endsAt: "2027-01-09T00:00" })).toBe("endsAt");
    expect(field({ ...ok, endsAt: "2026-12-01T00:00" })).toBe("endsAt");
    expect(parsePartnerForm({ ...ok, endsAt: "2026-12-01T00:00" }, NOW, { keepEndsAt: new Date("2026-12-01T03:00:00Z") }).endsAt).not.toBeNull();
    expect(field({ ...ok, endsAt: "2031-01-01T00:00" })).toBe("endsAt");
  });
  it("posições: caixa desmarcada = posição desligada", () => {
    const { pos_topo: _t, ...semTopo } = ok as Record<string, string>;
    expect(parsePartnerForm(semTopo, NOW).positions).toEqual({ ...DEFAULT_POSITIONS, topo: false });
  });
});

describe("foto, situação, rótulo e link", () => {
  const base = { name: "RGBTech", slug: "rgbtech", cookieDays: 7, notifyEnabled: true, notifyEmail: null, percent: 10, isActive: true, startsAt: null, endsAt: null,
    ...displayFromForm((k) => (k.startsWith("pos_") || k === "logo_topo" ? "on" : undefined)) };
  it("a foto muda quando qualquer campo muda (duas abas: a segunda é recusada)", () => {
    const f = partnerFingerprint(base);
    for (const change of [{ percent: 11 }, { isActive: false }, { slug: "rgb" }, { notifyEnabled: false }, { endsAt: new Date(NOW) }, { positions: { ...DEFAULT_POSITIONS, email: false } },
      { texts: { ...base.texts, topo: "Oi, cliente {parceiro}!" } }, { color: { bg: "#16181d", fg: "#ffffff" } }, { logoOptions: { ...base.logoOptions, plate: "clara" as const } }])
      expect(partnerFingerprint({ ...base, ...change }), JSON.stringify(change)).not.toBe(f);
    expect(partnerFingerprint({ ...base })).toBe(f);
  });
  it("situação: pausado vence; depois encerrado, agendado e ativo", () => {
    expect(partnerState({ isActive: false, startsAt: null, endsAt: null }, NOW)).toBe("paused");
    expect(partnerState({ isActive: true, startsAt: null, endsAt: NOW }, NOW)).toBe("expired");
    expect(partnerState({ isActive: true, startsAt: new Date(NOW.getTime() + 1), endsAt: null }, NOW)).toBe("scheduled");
    expect(partnerState({ isActive: true, startsAt: null, endsAt: null }, NOW)).toBe("active");
  });
  it("rótulo do desconto do pedido: o do parceiro só quando o desconto foi o dele; nunca o código interno do cupom do parceiro", () => {
    expect(orderDiscountLabel({ partnerDiscount: true, partnerName: "RGBTech", couponCode: "PARCEIRO-ABC" })).toBe("Desconto parceiro RGBTech");
    expect(orderDiscountLabel({ partnerDiscount: false, partnerName: "RGBTech", couponCode: "VOLTEI10" })).toBe("Desconto (cupom VOLTEI10)");
    expect(orderDiscountLabel({ partnerDiscount: false, partnerName: null, couponCode: null })).toBe("Desconto");
    // posição "pedido"/"e-mail" desligada: só "Desconto" (o valor continua aparecendo)
    const off = { partnerDiscount: true, partnerName: "RGBTech", couponCode: "PARCEIRO-ABC", partner: { display: { positions: { pedido: false, email: false } } } };
    expect(orderDiscountLabel(off)).toBe("Desconto");
    expect(orderDiscountLabel(off, "email")).toBe("Desconto");
    expect(orderDiscountLabel({ ...off, partner: { display: { positions: { email: false } } } }, "pedido")).toBe("Desconto parceiro RGBTech");
  });
  it("link público", () => {
    expect(partnerLink("https://infinityled.com.br/", "rgbtech")).toBe("https://infinityled.com.br/parceiro/rgbtech");
  });
});
