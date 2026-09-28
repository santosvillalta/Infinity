import { describe, expect, it } from "vitest";
import { OrderStatus } from "@/generated/prisma/enums";
import { orderTransitions, canTransition } from "../order-status";

describe("config/order-status cobre o enum do Prisma (R3)", () => {
  it("toda chave e todo destino são valores do enum persistido; todo valor do enum tem entrada", () => {
    const values = Object.values(OrderStatus);
    for (const v of values) expect(orderTransitions).toHaveProperty(v);
    for (const [from, tos] of Object.entries(orderTransitions)) {
      expect(values).toContain(from);
      for (const t of tos) expect(values).toContain(t);
    }
  });
  it("estados finais não transitam; awaiting_payment nunca vai direto a shipped", () => {
    expect(canTransition("cancelled", "paid")).toBe(false);
    expect(canTransition("refunded", "paid")).toBe(false);
    expect(canTransition("awaiting_payment", "shipped")).toBe(false);
    expect(canTransition("awaiting_payment", "paid")).toBe(true);
  });
});
