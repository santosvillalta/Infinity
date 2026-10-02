/**
 * Checkout Pro — "lado do Mercado Pago" SIMULADO para testes de banco: guarda as preferências criadas (idempotência por
 * chave), injeta falhas antes/depois de criar e responde à busca por referência. Nada sai da máquina; não é o adapter real.
 */
import { GatewayCallError } from "@/modules/payments/ports/payment-gateway";
import type { CheckoutProGateway, CreatePreferenceInput, PreferenceResult, ProviderAccount } from "@/modules/payments/ports/checkout-pro-gateway";

export type PrefMode = "ok" | "not_sent" | "lost_before" | "exec_timeout" | "exec_500" | "hang";
let seq = 9_000_000;
export type Pref = PreferenceResult & { key: string; input: CreatePreferenceInput };

export class FakeCheckoutPro implements CheckoutProGateway {
  id = "teste-cp";
  modes: PrefMode[] = [];
  /** Conta das credenciais (`/users/me`) e o que a preferência criada devolve (collector_id/live_mode OBSERVADOS). */
  account: ProviderAccount | "down" = { accountId: "123456", siteId: "MLB" };
  collectorId: string | null = "123456";
  liveMode: boolean | null = false;
  searchDown = false;
  /** Preferências "fantasma" devolvidas pela busca (ex.: outra preferência com a mesma referência). */
  extraSearch: PreferenceResult[] = [];
  /** Busca ainda não indexada: não devolve nada mesmo existindo. */
  searchLag = false;
  prefs: Pref[] = []; calls = 0; searches = 0; accountCalls = 0;
  hangs: (() => void)[] = [];

  async getAccount(): Promise<ProviderAccount> {
    this.accountCalls += 1;
    if (this.account === "down") throw new GatewayCallError("unknown", "timeout");
    return this.account;
  }
  async createPreference(input: CreatePreferenceInput): Promise<PreferenceResult> {
    this.calls += 1;
    const m = this.modes.shift() ?? "ok";
    if (m === "not_sent") throw new GatewayCallError("not_executed", "not_sent_refused");
    if (m === "lost_before") throw new GatewayCallError("unknown", "timeout");
    if (m === "hang") await new Promise<void>((r) => this.hangs.push(r));
    let p = this.prefs.find((x) => x.key === input.idempotencyKey);
    if (!p) {
      const id = `pref-${++seq}`;
      p = { key: input.idempotencyKey, input, preferenceId: id, externalReference: input.externalReference, checkoutUrl: `https://checkout.simulado.invalid/${id}`,
        liveMode: this.liveMode, collectorId: this.collectorId };
      this.prefs.push(p);
    }
    if (m === "exec_timeout") throw new GatewayCallError("unknown", "timeout");
    if (m === "exec_500") throw new GatewayCallError("unknown", "http_500", 500);
    return strip(p);
  }
  async findPreferencesByReference(ref: string): Promise<PreferenceResult[]> {
    this.searches += 1;
    if (this.searchDown) throw new GatewayCallError("unknown", "timeout");
    if (this.searchLag) return [];
    return [...this.prefs.filter((p) => p.externalReference === ref).map(strip), ...this.extraSearch.filter((p) => p.externalReference === ref)];
  }
  /** Preferências criadas para um pedido (pela referência INFS-<nº>-…). */
  forOrder(orderNumber: string) { return this.prefs.filter((p) => p.externalReference?.startsWith(`INFS-${orderNumber}-`)); }
}
const strip = (p: Pref): PreferenceResult =>
  ({ preferenceId: p.preferenceId, externalReference: p.externalReference, checkoutUrl: p.checkoutUrl, liveMode: p.liveMode, collectorId: p.collectorId });
