/** R-241 B-2: esperas crescentes só para os avisos de pedido pago (5 min → 24 h); os demais ficam em 5 min. */
import { describe, expect, it } from "vitest";
import { retryDelayMs } from "../deliveries.service";
import { supportConfig } from "@config/support";

const MIN = 60_000;
describe("retryDelayMs", () => {
  it("aviso de pedido pago: 5 min, 15 min, 1 h, 3 h, 6 h, 12 h, 24 h e fica em 24 h", () => {
    const g = (n: number) => retryDelayMs("order_payment_approved", n) / MIN;
    expect([1, 2, 3, 4, 5, 6, 7, 8, 20].map(g)).toEqual([5, 15, 60, 180, 360, 720, 1440, 1440, 1440]);
    expect(retryDelayMs("owner_sale", 3)).toBe(retryDelayMs("order_payment_approved", 3));
    expect(retryDelayMs("owner_partner_sale", 2)).toBe(15 * MIN);
  });
  it("os outros avisos mantêm a espera de sempre", () => {
    for (const t of ["support_reply", "owner_quote_request", "alert_security", "review_invite"]) expect(retryDelayMs(t, 3)).toBe(supportConfig.emailRetry.minDelayMs);
  });
  it("o teto de idade é de 48 h e a soma das esperas cabe nele com folga para ~7 tentativas", () => {
    expect(supportConfig.orderNoticeRetry.maxAgeMs).toBe(48 * 60 * MIN);
    const six = supportConfig.orderNoticeRetry.delaysMs.slice(0, 6).reduce((a, b) => a + b, 0);
    expect(six).toBeLessThan(supportConfig.orderNoticeRetry.maxAgeMs);
  });
});
