/**
 * Foto dos textos de telas e mensagens de DINHEIRO (marca, passo 6): a troca de "Infinity" escrito à mão por `brand` não pode mudar NENHUM caractere do
 * que pagamento, estorno e segurança de pagamento mostram. Guarda o texto inteiro (os curtos) e o hash (os que são objetos grandes).
 * `MONEY_TEXTS_UPDATE=1` regrava a foto — só num PR que diga que um texto de dinheiro mudou DE PROPÓSITO (revisão financeira).
 * Os textos montados dentro de telas e ações do painel são provados texto por texto por `scripts/ops/brand-text-proof.ts` (evidência do PR).
 */
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import * as adminActions from "../admin-actions";
import * as paymentsConfig from "../payments";
import { CHECKOUT_PRO_REFUND_MESSAGE } from "@/modules/payments/refunds.service";
import { STAFF_CONVERSATION_SAFETY_NOTE } from "@/modules/support/support-model";

const sha = (s: string) => createHash("sha256").update(s).digest("hex");
const plain = (m: object) => JSON.stringify(m, (_k, v) => (typeof v === "function" ? undefined : v));

function now(): Record<string, string> {
  return {
    "payments.PAYMENT_EXCEPTION_LABEL (hash)": sha(plain(paymentsConfig.PAYMENT_EXCEPTION_LABEL)),
    "payments (módulo inteiro, hash)": sha(plain(paymentsConfig)),
    "admin-actions (módulo inteiro, hash)": sha(plain(adminActions)),
    "refunds.CHECKOUT_PRO_REFUND_MESSAGE": CHECKOUT_PRO_REFUND_MESSAGE,
    "support-model.STAFF_CONVERSATION_SAFETY_NOTE": STAFF_CONVERSATION_SAFETY_NOTE,
  };
}

describe("textos de dinheiro (foto da main)", () => {
  it("iguais à foto guardada, caractere por caractere", () => {
    const file = path.join(__dirname, "money-texts-golden.json");
    const cur = now();
    if (process.env.MONEY_TEXTS_UPDATE) { writeFileSync(file, JSON.stringify(cur, null, 1) + "\n"); return; }
    const before = JSON.parse(readFileSync(file, "utf8")) as Record<string, string>;
    expect(Object.keys(cur)).toEqual(Object.keys(before));
    for (const k of Object.keys(cur)) expect(cur[k], k).toBe(before[k]);
  });
  it("os textos têm conteúdo (a foto não está vazia)", () => {
    const c = now();
    expect(c["refunds.CHECKOUT_PRO_REFUND_MESSAGE"]).toContain("Mercado Pago");
    expect(c["support-model.STAFF_CONVERSATION_SAFETY_NOTE"]).toContain("estorno");
    expect(Object.keys(adminActions).length).toBeGreaterThan(3);
  });
});
