/**
 * R-38 — "lado do Mercado Pago" com cobranças (FakeMP) E estornos: POST com modos programáveis, listagem com ocultação,
 * estornos feitos no PAINEL (inclusive com id/situação escolhidos) e o saldo do próprio gateway como barreira externa.
 * Nada sai da máquina.
 */
import { FakeMP, nextGatewayId } from "./fake-mp";
import { GatewayCallError, type ProviderRefund, type ProviderRefundStatus, type RefundResult } from "@/modules/payments/ports/payment-gateway";

export type RefundMode = "ok" | "exec_timeout" | "in_process" | "dup_id" | "panel_race"
  // A-5 (homologação local): o gateway RECUSA com status HTTP (credencial) — nada executado; o adapter real devolve `unknown`
  | "http_401"
  // R-38 (3ª revisão): o gateway executa e informa, para o MESMO id, o DOBRO do valor pedido
  | "approved_double" | "in_process_double" | "unrecognized_double";
type Stored = ProviderRefund & { key: string | null; hidden: boolean };

export class RefundMP extends FakeMP {
  refundModes: RefundMode[] = []; posts = 0; listFails: GatewayCallError | null = null; configured = true;
  ledger = new Map<string, Stored[]>();
  paidOf = new Map<string, number>();
  override isConfigured() { return this.configured; }
  private add(ext: string, cents: number, key: string | null, status: ProviderRefundStatus = "approved", id = nextGatewayId()) {
    const r: Stored = { providerRefundId: id, amountCents: cents, status, createdAt: new Date(), key, hidden: false };
    this.ledger.set(ext, [...(this.ledger.get(ext) ?? []), r]);
    return r;
  }
  /** Estorno feito no PAINEL do gateway (fora da Infinity). */
  panel(ext: string, cents: number, status: ProviderRefundStatus = "approved", id?: string) { return this.add(ext, cents, null, status, id); }
  private available(ext: string) { return (this.paidOf.get(ext) ?? 10_000) - this.moneyOut(ext); }
  override async refund(ext: string, amountCents?: number, key?: string): Promise<RefundResult> {
    this.posts += 1;
    const m = this.refundModes.shift() ?? "ok";
    if (m === "http_401") throw new GatewayCallError("unknown", "http_401", 401);
    if (m === "panel_race") this.panel(ext, 4_000);
    const again = (this.ledger.get(ext) ?? []).find((x) => key && x.key === key);
    if (!again && this.available(ext) < (amountCents ?? 0)) throw new GatewayCallError("unknown", "http_400", 400);
    const doubled = m.endsWith("_double");
    const st: ProviderRefundStatus = m === "in_process" || m === "in_process_double" ? "in_process" : m === "unrecognized_double" ? "unrecognized" : "approved";
    const r = again ?? (m === "dup_id" ? { ...this.ledger.get(ext)![0], amountCents: amountCents!, status: "approved" as const } : this.add(ext, doubled ? amountCents! * 2 : amountCents!, key ?? null, st));
    if (m === "dup_id") this.ledger.get(ext)!.push({ ...r, key: key ?? null });
    if (m === "exec_timeout") throw new GatewayCallError("unknown", "timeout");
    return { externalId: ext, refundedCents: r.amountCents, status: "partially_refunded", providerRefundId: r.providerRefundId, providerStatus: r.status };
  }
  override async listRefunds(ext: string): Promise<ProviderRefund[]> {
    if (this.listFails) throw this.listFails;
    const seen = new Set<string>();
    return (this.ledger.get(ext) ?? []).filter((x) => !x.hidden && !seen.has(x.providerRefundId) && seen.add(x.providerRefundId))
      .map((x) => ({ providerRefundId: x.providerRefundId, amountCents: x.amountCents, status: x.status, createdAt: x.createdAt }));
  }
  /** Dinheiro que saiu de fato no gateway (aprovado/em processamento; o mesmo id conta uma vez). */
  moneyOut(ext: string) {
    const seen = new Set<string>();
    return (this.ledger.get(ext) ?? []).filter((x) => (x.status === "approved" || x.status === "in_process") && !seen.has(x.providerRefundId) && seen.add(x.providerRefundId)).reduce((a, x) => a + x.amountCents, 0);
  }
}
