/** Token do link de avaliar e do descadastro (R-218): assinado, com validade, preso a UM pedido + UM produto. Sem banco. */
import { describe, expect, it } from "vitest";
import { createHash } from "node:crypto";
import { emailOptOutHash, emailOptOutHashes, legacyEmailOptOutHash, signInviteToken, signOptOutToken, verifyInviteToken, verifyOptOutToken } from "../review-invite-token";

const DAY = 86_400_000;
const NOW = Date.parse("2026-11-20T12:00:00Z");
const O = "3f2b8c1e-4a5d-4e6f-8a9b-0c1d2e3f4a5b"; const P = "9a8b7c6d-5e4f-4a3b-9c2d-1e0f9a8b7c6d"; const O2 = "11111111-2222-4333-8444-555555555555";

describe("token do link de avaliar", () => {
  it("válido: devolve o pedido e o produto; vence em 30 dias", () => {
    const t = signInviteToken(O, P, NOW, 30);
    expect(verifyInviteToken(t, NOW + DAY)).toMatchObject({ ok: true, orderId: O, productId: P });
    expect(verifyInviteToken(t, NOW + 29 * DAY).ok).toBe(true);
  });
  it("vencido (30 dias e 1 segundo) → expired", () => {
    expect(verifyInviteToken(signInviteToken(O, P, NOW, 30), NOW + 30 * DAY + 1000)).toEqual({ ok: false, reason: "expired" });
  });
  it("adulterado: qualquer parte trocada (pedido, produto, validade, assinatura) → bad_signature, nunca lança", () => {
    const [o, p, e, m] = signInviteToken(O, P, NOW, 30).split(".");
    for (const t of [`${O2}.${p}.${e}.${m}`, `${o}.${O2}.${e}.${m}`, `${o}.${p}.${Number(e) + 99999}.${m}`, `${o}.${p}.${e}.${m!.slice(0, -1)}${m!.endsWith("A") ? "B" : "A"}`])
      expect(verifyInviteToken(t, NOW + DAY)).toMatchObject({ ok: false });
  });
  it("mal formado ou lixo → malformed; nunca lança", () => {
    for (const t of ["", "x", "a.b.c", `${O}.${P}.123.${"A".repeat(43)}`, "../../etc/passwd", "😀".repeat(200), `${O}.${P}.9999999999.${"A".repeat(43)}x`, undefined as unknown as string])
      expect(verifyInviteToken(t, NOW)).toMatchObject({ ok: false });
  });
  it("validade forjada MAIOR que 30 dias não vale mesmo com a assinatura recalculada por quem não tem o segredo", () => {
    const [o, p, , m] = signInviteToken(O, P, NOW, 30).split(".");
    expect(verifyInviteToken(`${o}.${p}.${Math.floor((NOW + 400 * DAY) / 1000)}.${m}`, NOW).ok).toBe(false);
  });
  it("o token de avaliar NÃO serve de descadastro nem de permissão de pedido, e vice-versa", () => {
    const t = signInviteToken(O, P, NOW, 30);
    expect(verifyOptOutToken(t)).toBeNull();
    expect(verifyInviteToken(signOptOutToken(O), NOW).ok).toBe(false);
  });
});

describe("descadastro", () => {
  it("token do pedido: válido volta o pedido; adulterado/lixo → null; sem validade (o link do e-mail antigo continua valendo)", () => {
    const t = signOptOutToken(O);
    expect(verifyOptOutToken(t)).toBe(O);
    expect(verifyOptOutToken(t.replace(O, O2))).toBeNull();
    expect(verifyOptOutToken(`${t}x`)).toBeNull();
    expect(verifyOptOutToken("")).toBeNull();
    expect(verifyOptOutToken(undefined as unknown as string)).toBeNull();
  });
  it("HMAC do e-mail: igual para o mesmo e-mail em outra caixa/espaços; diferente para outro; nunca contém o e-mail; 43 caracteres", () => {
    const h = emailOptOutHash("Maria@Exemplo.com");
    expect(emailOptOutHash("  maria@exemplo.com ")).toBe(h);
    expect(emailOptOutHash("maria2@exemplo.com")).not.toBe(h);
    expect(h).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(h).not.toMatch(/maria/i);
  });
  it("r230 M-2: o código NÃO usa segredo (é o SHA-256 do e-mail com rótulo fixo); o formato antigo (HMAC) é outro valor, ainda lido", () => {
    expect(emailOptOutHash("Maria@Exemplo.com")).toBe(createHash("sha256").update("review-optout-email-v2|maria@exemplo.com").digest("base64url"));
    expect(legacyEmailOptOutHash("maria@exemplo.com")).not.toBe(emailOptOutHash("maria@exemplo.com"));
    expect(legacyEmailOptOutHash("maria@exemplo.com")).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(emailOptOutHashes("maria@exemplo.com")).toEqual([emailOptOutHash("maria@exemplo.com"), legacyEmailOptOutHash("maria@exemplo.com")]);
  });
});
