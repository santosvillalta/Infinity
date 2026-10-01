/**
 * Gateway de pagamento de TESTE (Etapa 25) — NÃO é integração real e não move dinheiro. Só atende pagamentos gravados com
 * `gateway = "fixture"` (criados por scripts de prévia em banco `_test`) e só fora de produção (`PAYMENT_GATEWAY_MODE=fixture`;
 * `getGateway` recusa em produção).
 * Estorno — comportamento determinístico pelos CENTAVOS do valor (26C.3: injeção de falha pelo MESMO serviço real):
 *   ,13 → requisição que nem saiu (não executado)           ,17 → EXECUTA e a resposta se perde (timeout) → resultado desconhecido
 *   ,19 → NÃO executa e a resposta se perde (timeout)   demais → concluído
 * Os estornos "executados" ficam em memória do processo (servidor da prévia/E2E) para a consulta de conciliação.
 * Cobrança (R-37) — o "lado do gateway" fica em ARQUIVOS (`storage/fixture-gateway/payments`, fora do git) porque a cobrança é
 * criada num processo (fixture) e conciliada em outro (servidor). Falha injetada por `FIXTURE_PAYMENT_CREATE` no processo que
 * cria: `ok` (padrão) · `reject` (requisição que nem saiu, não criada) · `lost_before` (timeout sem criar) · `exec_timeout` (CRIA e perde a resposta).
 */
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { GatewayCallError, type CreatePaymentInput, type PaymentGateway, type PaymentResult, type PaymentStatusResult, type ProviderRefund, type RefundResult } from "@/modules/payments/ports/payment-gateway";

type FxPayment = { externalId: string; idempotencyKey: string; externalReference: string; amountCents: number; method: string; status: "pending" | "approved"; createdAt: string };
const STORE = path.resolve(process.env.FIXTURE_GATEWAY_DIR ?? "./storage/fixture-gateway/payments");
const all = (): FxPayment[] => { try { return readdirSync(STORE).filter((f) => f.endsWith(".json")).map((f) => JSON.parse(readFileSync(path.join(STORE, f), "utf8")) as FxPayment); } catch { return []; } };
const save = (p: FxPayment) => { mkdirSync(STORE, { recursive: true }); writeFileSync(path.join(STORE, `${p.externalId}.json`), JSON.stringify(p)); };
const toStatus = (p: FxPayment): PaymentStatusResult => ({ externalId: p.externalId, status: p.status, amountCents: p.amountCents, externalReference: p.externalReference,
  pixQrCode: p.method === "pix" ? `00020126FIXTURE-TESTE-${p.externalId}` : null, pixExpiresAt: null, boletoUrl: null, raw: { fixture: true } });

const executed = new Map<string, ProviderRefund[]>();
const byKey = new Map<string, ProviderRefund>();
let seq = 9_000_000_000;

export class FixturePaymentGateway implements PaymentGateway {
  id = "fixture";
  isConfigured() { return true; }
  async createPayment(i: CreatePaymentInput): Promise<PaymentResult> {
    const mode = process.env.FIXTURE_PAYMENT_CREATE ?? "ok";
    if (mode === "reject") throw new GatewayCallError("not_executed", "not_sent_refused");   // "nem saiu" — única recusa provada na criação
    if (mode === "lost_before") throw new GatewayCallError("unknown", "timeout");
    // mesma chave = mesma cobrança (idempotência do gateway)
    const p = all().find((x) => x.idempotencyKey === i.idempotencyKey)
      ?? { externalId: `fx-mp-${randomUUID().slice(0, 12)}`, idempotencyKey: i.idempotencyKey, externalReference: i.externalReference, amountCents: i.amountCents, method: i.method, status: "pending" as const, createdAt: new Date().toISOString() };
    save(p);
    if (mode === "exec_timeout") throw new GatewayCallError("unknown", "timeout");
    const st = toStatus(p);
    return { externalId: p.externalId, status: p.status, pixQrCode: st.pixQrCode, raw: { fixture: true } };
  }
  /** Cobrança criada por este gateway de teste (arquivo) ou, para os pagamentos de cenário antigos, aprovado. */
  async getPayment(externalId: string): Promise<PaymentStatusResult> {
    const p = all().find((x) => x.externalId === externalId);
    return p ? toStatus(p) : { externalId, status: "approved" };
  }
  async findPaymentsByReference(externalReference: string): Promise<PaymentStatusResult[]> { return all().filter((x) => x.externalReference === externalReference).map(toStatus); }
  async refund(externalId: string, amountCents?: number, idempotencyKey?: string): Promise<RefundResult> {
    const cents = amountCents ?? 0;
    if (cents % 100 === 13) throw new GatewayCallError("not_executed", "not_sent_refused");   // R-38: "nem saiu" (única recusa provada)
    if (cents % 100 === 19) throw new GatewayCallError("unknown", "timeout");
    // mesma chave = mesmo estorno (idempotência do gateway)
    const again = idempotencyKey ? byKey.get(idempotencyKey) : undefined;
    const r = again ?? { providerRefundId: String(++seq), amountCents: cents, status: "approved" as const, createdAt: new Date() };
    if (!again) { executed.set(externalId, [...(executed.get(externalId) ?? []), r]); if (idempotencyKey) byKey.set(idempotencyKey, r); }
    if (cents % 100 === 17) throw new GatewayCallError("unknown", "timeout");
    return { externalId, refundedCents: cents, status: amountCents != null ? "partially_refunded" : "refunded", providerRefundId: r.providerRefundId, providerStatus: "approved", raw: { fixture: true } };
  }
  async listRefunds(externalId: string): Promise<ProviderRefund[]> { return [...(executed.get(externalId) ?? [])]; }
  async cancel() { /* nada a cancelar */ }
  verifyWebhook() { return { valid: false, externalEventId: null, resourceId: null, reason: "gateway de teste não recebe webhook" }; }
}
