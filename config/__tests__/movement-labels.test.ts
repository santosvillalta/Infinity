/** Arq. 29 — o histórico do Estoque não mostra nome interno ao dono: todo tipo de movimento tem texto em português. */
import { describe, expect, it } from "vitest";
import { MovementType } from "@/generated/prisma/enums";
import { movementOriginLabels, movementOriginText, movementTypeLabels } from "@config/labels";

describe("rótulos do histórico de estoque", () => {
  it("todo MovementType do banco tem texto, e nenhum texto é o nome interno", () => {
    for (const t of Object.values(MovementType)) {
      expect(movementTypeLabels[t], `sem texto para ${t}`).toBeTruthy();
      expect(movementTypeLabels[t]).not.toBe(t);
      expect(movementTypeLabels[t]).not.toMatch(/[_]/);
    }
  });
  it("origens conhecidas viram texto; nenhuma tem sublinhado nem caminho", () => {
    for (const [k, v] of Object.entries(movementOriginLabels)) { expect(k).toMatch(/_/); expect(v).not.toMatch(/[_/]/); }
    expect(Object.keys(movementOriginLabels).sort()).toEqual(["movement_reversal", "return_decision", "stock_reservation"]);
  });
  it("origem desconhecida vira \"Outra origem\" (nunca em branco, nunca texto cru); sem origem fica vazio", () => {
    expect(movementOriginText("stock_reservation")).toBe("Reserva de pedido");
    expect(movementOriginText("origem_futura_qualquer")).toBe("Outra origem");
    expect(movementOriginText(null)).toBe("");
    expect(movementOriginText(undefined)).toBe("");
    expect(movementOriginText("")).toBe("");
  });
});
