import { describe, expect, it } from "vitest";
import { fabHiddenOn } from "../whatsapp-fab";

describe("WhatsApp flutuante", () => {
  it("fica fora de orçamento e manutenção (que já têm WhatsApp no conteúdo); nas demais, continua", () => {
    for (const p of ["/orcamento", "/manutencao", "/orcamento/x"]) expect(fabHiddenOn(p)).toBe(true);
    for (const p of ["/", "/c", "/p/pixel-led", "/carrinho", "/orcamentos-antigos", "/minha-conta", null]) expect(fabHiddenOn(p)).toBe(false);
  });
});
