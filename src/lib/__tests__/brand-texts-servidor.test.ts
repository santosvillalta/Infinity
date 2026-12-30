/** Passo 5 da marca: textos montados no servidor leem `brand` e dizem EXATAMENTE o que diziam (a marca de hoje). */
import { describe, expect, it } from "vitest";
import { CHANNEL_LABEL } from "@/modules/analytics/analytics.service";
import { CALENDAR_KIND_LABEL } from "@config/promotions";
import { adminMenu } from "@config/admin-menu";

const W = "Infin" + "ity";
describe("textos de servidor com a marca (mesmo texto de antes)", () => {
  it("rótulo do canal e do calendário", () => {
    expect(CHANNEL_LABEL.site).toBe(`Site ${W}`);
    expect(CALENDAR_KIND_LABEL.internal).toBe(`Campanha da ${W}`);
  });
  it("menu do painel", () => {
    const all = JSON.stringify(adminMenu);
    expect(all).toContain(`Site ${W} e Mercado Livre, com total consolidado`);
  });
});
