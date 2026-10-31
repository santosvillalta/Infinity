/**
 * "Tire sua dúvida sobre este produto" (PR 1): quem não está na conta entra e VOLTA para a dúvida já ligada ao produto. O destino
 * pós-login aceita UMA consulta a mais — `/minha-conta/suporte/novo?produto=<slug>` — e nada além disso (redirecionamento aberto).
 */
import { describe, expect, it } from "vitest";
import { safeBack } from "../safe-back";

describe("safeBack — volta da dúvida sobre produto", () => {
  it("aceita a nova conversa com o slug do produto", () => {
    for (const ok of ["/minha-conta/suporte/novo?produto=pixel-led-p3-9-outdoor", "/minha-conta/suporte/novo?produto=rc16"]) expect(safeBack(ok), ok).toBe(ok);
  });
  it("recusa qualquer outra consulta, slug fora do padrão ou outro caminho com ?produto=", () => {
    for (const bad of ["/minha-conta/suporte/novo?produto=", "/minha-conta/suporte/novo?produto=a", "/minha-conta/suporte/novo?produto=Pixel",
      "/minha-conta/suporte/novo?produto=x-y&voltar=//evil.com", "/minha-conta/suporte/novo?produto=../admin", "/minha-conta/suporte/novo?produto=a%2F%2Fevil",
      "/minha-conta/suporte/novo?produto=ab#x", "/minha-conta/suporte/novo?pedido=12", "/minha-conta?produto=abc", "/checkout?produto=abc",
      "//evil.com/minha-conta/suporte/novo?produto=abc", "/minha-conta/suporte/novo?produto=abc\r\nSet-Cookie:x", `/minha-conta/suporte/novo?produto=${"a".repeat(121)}`])
      expect(safeBack(bad), bad).toBe("/minha-conta");
  });
  it("PR 2: volta para a página do produto (fazer pergunta pública) — só /p/<slug>, nada mais", () => {
    expect(safeBack("/p/pixel-led-p3-9-outdoor")).toBe("/p/pixel-led-p3-9-outdoor");
    for (const bad of ["/p/", "/p/a", "/p/Pixel", "/p/abc/def", "/p/abc?x=1", "/p/abc#perguntas", "/p/../admin", "//p/abc", "/p/abc\n", `/p/${"a".repeat(121)}`])
      expect(safeBack(bad), bad).toBe("/minha-conta");
  });
  it("o que já valia continua valendo", () => {
    for (const ok of ["/minha-conta", "/minha-conta/suporte/novo", "/checkout", "/meus-pedidos"]) expect(safeBack(ok), ok).toBe(ok);
  });
});
