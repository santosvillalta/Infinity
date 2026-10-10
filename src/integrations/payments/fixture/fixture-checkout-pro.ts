/**
 * Checkout Pro — gateway de TESTE (E2E/prévia). NÃO é integração real e não move dinheiro. Só com
 * `CHECKOUT_PRO_GATEWAY_MODE=fixture` e só fora de produção (`checkoutProGatewayFor` recusa em produção; readiness acusa).
 *
 * O "lado do Mercado Pago" fica em ARQUIVOS (`FIXTURE_CHECKOUT_PRO_DIR`, padrão `storage/fixture-gateway/checkout-pro`, fora do
 * git) porque a preferência é criada no servidor e o "comprador paga" em outro processo (script de fixture chamado pelo spec).
 * O link (`init_point`) usa o host REAL do Mercado Pago: o navegador de teste intercepta essa navegação (Playwright) e mostra uma
 * página controlada — nenhum tráfego sai da máquina. Falha injetada na criação por `control.json` (`createMode`):
 * `ok` · `exec_timeout` (CRIA e perde a resposta) · `lost_before` (perde sem criar) · `not_sent` (requisição não saiu).
 */
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { GatewayCallError } from "@/modules/payments/ports/payment-gateway";
import type { CheckoutProGateway, CreatePreferenceInput, Paged, PreferenceResult, ProviderAccount, ProviderCharge, ProviderMerchantOrder } from "@/modules/payments/ports/checkout-pro-gateway";

export const FIXTURE_ACCOUNT_ID = "100200300";
export type FxPref = { id: string; key: string; externalReference: string; amountCents: number; moId: string; createdAt: string; expiredAt: string | null; creates: number };
export type FxCharge = { id: string; preferenceId: string; externalReference: string; status: string; statusDetail: string; amountCents: number; paymentTypeId: string; paymentMethodId: string;
  installments: number; updatedAt: string };
export type FxControl = { createMode: "ok" | "exec_timeout" | "lost_before" | "not_sent"; createCalls: number };

const root = () => path.resolve(process.env.FIXTURE_CHECKOUT_PRO_DIR ?? "./storage/fixture-gateway/checkout-pro");
const dir = (k: "prefs" | "charges") => { const d = path.join(root(), k); mkdirSync(d, { recursive: true }); return d; };
const list = <T,>(k: "prefs" | "charges"): T[] => readdirSync(dir(k)).filter((f) => f.endsWith(".json")).map((f) => JSON.parse(readFileSync(path.join(dir(k), f), "utf8")) as T);
const put = (k: "prefs" | "charges", id: string, v: unknown) => writeFileSync(path.join(dir(k), `${id}.json`), JSON.stringify(v));
export function readControl(): FxControl { try { return JSON.parse(readFileSync(path.join(root(), "control.json"), "utf8")) as FxControl; } catch { return { createMode: "ok", createCalls: 0 }; } }
export function writeControl(c: FxControl) { mkdirSync(root(), { recursive: true }); writeFileSync(path.join(root(), "control.json"), JSON.stringify(c)); }
export const fixturePrefs = () => list<FxPref>("prefs");
export const fixtureCharges = () => list<FxCharge>("charges");
let seq = Date.now() % 1_000_000_000;
const nextId = () => String(8_000_000_000 + (++seq % 1_000_000_000));

/** O comprador "paga" na página simulada: cria (ou atualiza) a cobrança da preferência. Só scripts de fixture usam. */
export function fixturePay(preferenceId: string, o: { chargeId?: string; status: string; method: "card" | "pix"; installments?: number }) {
  const p = fixturePrefs().find((x) => x.id === preferenceId);
  if (!p) throw new Error("preferência de teste inexistente");
  const prev = o.chargeId ? fixtureCharges().find((c) => c.id === o.chargeId) : undefined;
  const c: FxCharge = { id: prev?.id ?? nextId(), preferenceId: p.id, externalReference: p.externalReference, status: o.status, statusDetail: o.status === "approved" ? "accredited" : o.status,
    amountCents: p.amountCents, paymentTypeId: o.method === "card" ? "credit_card" : "bank_transfer", paymentMethodId: o.method === "card" ? "visa" : "pix",
    installments: o.installments ?? 1, updatedAt: new Date(Math.max(Date.now(), prev ? Date.parse(prev.updatedAt) + 1000 : 0)).toISOString() };
  put("charges", c.id, c);
  return c;
}

const toPref = (p: FxPref, fromSearch: boolean): PreferenceResult => ({ preferenceId: p.id, externalReference: p.externalReference,
  checkoutUrl: `https://www.mercadopago.com.br/checkout/v1/redirect?pref_id=${p.id}`, liveMode: fromSearch ? false : null, collectorId: FIXTURE_ACCOUNT_ID, siteId: "MLB" });
const toCharge = (c: FxCharge): ProviderCharge => ({ externalId: c.id, status: c.status, statusDetail: c.statusDetail, amountCents: c.amountCents, currencyId: "BRL",
  collectorId: FIXTURE_ACCOUNT_ID, liveMode: false, externalReference: c.externalReference, merchantOrderId: fixturePrefs().find((p) => p.id === c.preferenceId)?.moId ?? null,
  paymentTypeId: c.paymentTypeId, paymentMethodId: c.paymentMethodId, installments: c.installments, feeCents: null, netCents: null,
  providerUpdatedAt: new Date(c.updatedAt), raw: { fixture: true } });
const toMo = (p: FxPref): ProviderMerchantOrder => ({ id: p.moId, preferenceId: p.id, externalReference: p.externalReference, collectorId: FIXTURE_ACCOUNT_ID, siteId: "MLB",
  isTest: true, paymentIds: fixtureCharges().filter((c) => c.preferenceId === p.id).map((c) => c.id) });

export class FixtureCheckoutPro implements CheckoutProGateway {
  id = "fixture";
  isConfigured() { return true; }
  async getAccount(): Promise<ProviderAccount> { return { accountId: FIXTURE_ACCOUNT_ID, siteId: "MLB" }; }
  async createPreference(i: CreatePreferenceInput): Promise<PreferenceResult> {
    const ctl = readControl(); writeControl({ ...ctl, createCalls: ctl.createCalls + 1 });
    if (ctl.createMode === "not_sent") throw new GatewayCallError("not_executed", "not_sent_refused");
    if (ctl.createMode === "lost_before") throw new GatewayCallError("unknown", "timeout");
    let p = fixturePrefs().find((x) => x.key === i.idempotencyKey);
    if (!p) { p = { id: `${FIXTURE_ACCOUNT_ID}-${randomUUID()}`, key: i.idempotencyKey, externalReference: i.externalReference, amountCents: i.amountCents, moId: nextId(), createdAt: new Date().toISOString(), expiredAt: null, creates: 0 }; }
    p.creates += 1; put("prefs", p.id, p);
    if (ctl.createMode === "exec_timeout") throw new GatewayCallError("unknown", "timeout");
    return toPref(p, false);
  }
  async findPreferencesByReference(ref: string) { return fixturePrefs().filter((p) => p.externalReference === ref).map((p) => toPref(p, true)); }
  async expirePreference(preferenceId: string, at: Date) { const p = fixturePrefs().find((x) => x.id === preferenceId); if (p) put("prefs", p.id, { ...p, expiredAt: at.toISOString() }); }
  async getCharge(id: string) { const c = fixtureCharges().find((x) => x.id === id); if (!c) throw new GatewayCallError("unknown", "http_404", 404); return toCharge(c); }
  async searchChargeIdsByReference(ref: string): Promise<Paged<string>> { return { items: fixtureCharges().filter((c) => c.externalReference === ref).map((c) => c.id), complete: true }; }
  async searchMerchantOrdersByPreference(preferenceId: string): Promise<Paged<ProviderMerchantOrder>> { return { items: fixturePrefs().filter((p) => p.id === preferenceId).map(toMo), complete: true }; }
  async getMerchantOrder(id: string) { const p = fixturePrefs().find((x) => x.moId === id); if (!p) throw new GatewayCallError("unknown", "http_404", 404); return toMo(p); }
  async cancelCharge(id: string) { const c = fixtureCharges().find((x) => x.id === id); if (c && (c.status === "pending" || c.status === "in_process")) fixturePay(c.preferenceId, { chargeId: c.id, status: "cancelled", method: c.paymentTypeId === "credit_card" ? "card" : "pix" }); }
}
