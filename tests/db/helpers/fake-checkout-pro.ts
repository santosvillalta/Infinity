/**
 * Checkout Pro — "lado do Mercado Pago" SIMULADO para testes de banco: preferências (idempotência por chave, falhas antes/
 * depois de criar, busca com atraso), cobranças e merchant orders consultáveis por id, buscas com página incompleta e falhas
 * por fronteira. Segue o contrato do SDK oficial 3.6.1: o recurso da preferência NÃO traz `live_mode` (só a busca traz).
 * Nada sai da máquina; não é o adapter real.
 */
import { GatewayCallError } from "@/modules/payments/ports/payment-gateway";
import type { CheckoutProGateway, CreatePreferenceInput, Paged, PreferenceResult, ProviderAccount, ProviderCharge, ProviderMerchantOrder } from "@/modules/payments/ports/checkout-pro-gateway";

export type PrefMode = "ok" | "not_sent" | "lost_before" | "exec_timeout" | "exec_500" | "reject_400" | "hang";
let seq = 9_000_000;
let chargeSeq = 7_000_000_000;
export type Pref = PreferenceResult & { key: string; input: CreatePreferenceInput; searchLiveMode: boolean | null };
export type FakeCharge = ProviderCharge;

export class FakeCheckoutPro implements CheckoutProGateway {
  id = "teste-cp";
  modes: PrefMode[] = [];
  /** Conta das credenciais (`/users/me`) e o que a preferência criada devolve (collector_id/site_id OBSERVADOS). */
  account: ProviderAccount | "down" = { accountId: "123456", siteId: "MLB" };
  collectorId: string | null = "123456";
  siteId: string | null = "MLB";
  /** `live_mode` que a BUSCA de preferências devolve (o recurso criado não traz o campo). */
  liveMode: boolean | null = false;
  checkoutHost = "www.mercadopago.com.br";
  searchDown = false;
  extraSearch: PreferenceResult[] = [];
  searchLag = false;
  prefs: Pref[] = []; calls = 0; searches = 0; accountCalls = 0;
  hangs: (() => void)[] = [];
  // cobranças / merchant orders
  charges = new Map<string, FakeCharge>();
  mos = new Map<string, ProviderMerchantOrder>();
  chargeSearchDown = false; chargeSearchIncomplete = false; chargeSearchLag = false; moSearchDown = false;
  chargeGetDown = new Set<string>();
  expireCalls: { preferenceId: string; at: Date }[] = []; expireFails = false;
  cancelCalls: string[] = []; cancelEffective = true;
  getChargeCalls = 0; chargeSearches = 0;
  /** Barreira opcional antes de responder getCharge (corridas determinísticas). */
  beforeGetCharge: ((id: string) => Promise<void>) | null = null;
  /** Barreira DEPOIS de ler o estado (a resposta já está "em trânsito": simula consulta antiga que chega atrasada). */
  afterReadBarrier: ((id: string) => Promise<void>) | null = null;
  /** Relógio do provedor (`date_last_updated`): avança a cada mudança feita por `pay`/`set`. */
  private providerClock = Date.parse("2026-10-02T10:00:00Z");
  tick() { this.providerClock += 1_000; return new Date(this.providerClock); }

  isConfigured() { return true; }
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
    // o MP recusou a preferência (compra-teste de 25/10/2026): nada criado, mas a resposta HTTP não PROVA isso ⇒ desconhecido
    if (m === "reject_400") throw new GatewayCallError("unknown", "http_400", 400, { error: "bad_request", message: "payment_methods inválido", causes: [{ code: "4037", description: null }] });
    if (m === "hang") await new Promise<void>((r) => this.hangs.push(r));
    let p = this.prefs.find((x) => x.key === input.idempotencyKey);
    if (!p) {
      const id = `${this.collectorId ?? "0"}-pref-${++seq}`;
      p = { key: input.idempotencyKey, input, preferenceId: id, externalReference: input.externalReference, checkoutUrl: `https://${this.checkoutHost}/checkout/v1/redirect?pref_id=${id}`,
        liveMode: null, collectorId: this.collectorId, siteId: this.siteId, searchLiveMode: this.liveMode };
      this.prefs.push(p);
    }
    if (m === "exec_timeout") throw new GatewayCallError("unknown", "timeout");
    if (m === "exec_500") throw new GatewayCallError("unknown", "http_500", 500);
    return strip(p, false);
  }
  async findPreferencesByReference(ref: string): Promise<PreferenceResult[]> {
    this.searches += 1;
    if (this.searchDown) throw new GatewayCallError("unknown", "timeout");
    if (this.searchLag) return [];
    return [...this.prefs.filter((p) => p.externalReference === ref).map((p) => strip(p, true)), ...this.extraSearch.filter((p) => p.externalReference === ref)];
  }
  async expirePreference(preferenceId: string, at: Date) {
    this.expireCalls.push({ preferenceId, at });
    if (this.expireFails) throw new GatewayCallError("unknown", "timeout");
  }
  async getCharge(id: string): Promise<ProviderCharge> {
    this.getChargeCalls += 1;
    if (this.beforeGetCharge) await this.beforeGetCharge(id);
    if (this.chargeGetDown.has(id)) throw new GatewayCallError("unknown", "timeout");
    const c = this.charges.get(id);
    if (!c) throw new GatewayCallError("unknown", "http_404", 404);
    const snapshot = { ...c, raw: { ...c.raw } };
    if (this.afterReadBarrier) await this.afterReadBarrier(id);
    return snapshot;
  }
  async searchChargeIdsByReference(ref: string): Promise<Paged<string>> {
    this.chargeSearches += 1;
    if (this.chargeSearchDown) throw new GatewayCallError("unknown", "timeout");
    if (this.chargeSearchLag) return { items: [], complete: true };
    const ids = [...this.charges.values()].filter((c) => c.externalReference === ref).map((c) => c.externalId);
    return this.chargeSearchIncomplete ? { items: ids.slice(0, 1), complete: false } : { items: ids, complete: true };
  }
  async searchMerchantOrdersByPreference(preferenceId: string): Promise<Paged<ProviderMerchantOrder>> {
    if (this.moSearchDown) throw new GatewayCallError("unknown", "timeout");
    return { items: [...this.mos.values()].filter((m) => m.preferenceId === preferenceId).map((m) => ({ ...m, paymentIds: [...m.paymentIds] })), complete: true };
  }
  async getMerchantOrder(id: string): Promise<ProviderMerchantOrder> {
    const m = this.mos.get(id);
    if (!m) throw new GatewayCallError("unknown", "http_404", 404);
    return { ...m, paymentIds: [...m.paymentIds] };
  }
  async cancelCharge(id: string) {
    this.cancelCalls.push(id);
    const c = this.charges.get(id);
    if (c && this.cancelEffective && (c.status === "pending" || c.status === "in_process")) { c.status = "cancelled"; c.providerUpdatedAt = this.tick(); }
  }

  /**
   * O comprador PAGA na página do Mercado Pago: cria a cobrança (e a merchant order da preferência) com os dados da sessão,
   * permitindo divergir campo a campo. Devolve o id da cobrança.
   */
  pay(prefOrRef: Pref | string, o: Partial<Omit<FakeCharge, "externalId">> & { method?: "card" | "pix" | "account_money" | "debit" | "prepaid" | "credit_line" } = {}) {
    const p = typeof prefOrRef === "string" ? this.prefs.find((x) => x.externalReference === prefOrRef) : prefOrRef;
    const ref = typeof prefOrRef === "string" ? prefOrRef : prefOrRef.externalReference;
    const id = String(++chargeSeq);
    const method = o.method ?? "card";
    const typeOf = { card: ["credit_card", "visa"], pix: ["bank_transfer", "pix"], account_money: ["account_money", "account_money"], debit: ["debit_card", "debvisa"], prepaid: ["prepaid_card", "visa"], credit_line: ["digital_currency", "consumer_credits"] }[method];
    let moId: string | null = null;
    if (p) {
      const existing = [...this.mos.values()].find((m) => m.preferenceId === p.preferenceId);
      moId = existing?.id ?? String(++chargeSeq);
      const mo = existing ?? { id: moId, preferenceId: p.preferenceId, externalReference: p.externalReference, collectorId: this.collectorId, siteId: "MLB", isTest: true, paymentIds: [] };
      mo.paymentIds.push(id);
      this.mos.set(moId, mo);
    }
    const c: FakeCharge = { externalId: id, status: "approved", statusDetail: "accredited", amountCents: p?.input.amountCents ?? 10_000, currencyId: "BRL", collectorId: this.collectorId,
      liveMode: false, externalReference: ref ?? null, merchantOrderId: moId, paymentTypeId: typeOf[0], paymentMethodId: typeOf[1], installments: 1, feeCents: null, netCents: null,
      providerUpdatedAt: this.tick(), raw: { id }, ...o };
    delete (c as Record<string, unknown>).method;
    this.charges.set(id, c);
    return id;
  }
  /** Mudança no provedor: avança `date_last_updated` (a menos que o teste fixe outro valor no patch). */
  set(id: string, patch: Partial<FakeCharge>) { Object.assign(this.charges.get(id)!, { providerUpdatedAt: this.tick() }, patch); }
  forOrder(orderNumber: string) { return this.prefs.filter((p) => p.externalReference?.startsWith(`INFS-${orderNumber}-`)); }
}
const strip = (p: Pref, fromSearch: boolean): PreferenceResult =>
  ({ preferenceId: p.preferenceId, externalReference: p.externalReference, checkoutUrl: p.checkoutUrl, liveMode: fromSearch ? p.searchLiveMode : null, collectorId: p.collectorId, siteId: p.siteId });
