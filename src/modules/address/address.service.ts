/**
 * BUSCA DE ENDEREÇO (checkout). Conveniência: qualquer falha vira `unavailable` e o cliente segue preenchendo à mão.
 * Não valida frete, prazo nem entrega — isso continua no `shipping.service`/`placeOrder`.
 *  - entrada validada ANTES de sair para o provedor (tamanho, caracteres, UF da lista);
 *  - timeout aplicado aqui também (vale para qualquer adapter);
 *  - cache em memória por processo, com TTL de config/address — só de respostas já normalizadas, chave derivada da
 *    entrada validada (sem envenenamento por entrada arbitrária); `unavailable` nunca é guardado;
 *  - rate limit por IP (em memória — compartilhar antes de escalar horizontalmente).
 */
import { z } from "zod";
import { addressLookup, BR_STATES } from "@config/address";
import { env } from "@config/env";
import { createRateLimiter } from "@/lib/rate-limit";
import { ViaCepProvider } from "@/integrations/address/viacep/viacep-provider";
import { FixtureAddressProvider } from "@/integrations/address/fixture/fixture-provider";
import { foldKey } from "./address-normalize";
import { AddressProviderError, type AddressCandidate, type AddressLookupProvider } from "./ports/address-lookup-provider";

export type { AddressCandidate } from "./ports/address-lookup-provider";
export type PostalCodeResult = { status: "found"; address: AddressCandidate } | { status: "not_found" } | { status: "invalid" } | { status: "unavailable" };
export type SearchResult = { status: "found"; results: AddressCandidate[] } | { status: "not_found" } | { status: "invalid"; reason: "short" | "context" | "chars" } | { status: "unavailable" };

// ---------------------------------------------------------------- provedor (trocável sem mexer na UI)
let override: AddressLookupProvider | null | undefined;
export function setAddressProviderForTests(p: AddressLookupProvider | null | undefined) { override = p; clearAddressCache(); }
function provider(): AddressLookupProvider | null {
  if (override !== undefined) return override;
  if (env.ADDRESS_LOOKUP_PROVIDER === "none") return null;
  if (env.ADDRESS_LOOKUP_PROVIDER === "fixture") return new FixtureAddressProvider();
  return new ViaCepProvider();
}

// ---------------------------------------------------------------- validação
/** Letras (com acento), números, espaço e pontuação comum de endereço. Nada de barra, <, >, %, controle. */
const ADDRESS_CHARS = /^[\p{L}\p{N} .,'ºª°-]+$/u;
const zipSchema = z.string().transform((v) => v.replace(/\D/g, "")).refine((v) => /^\d{8}$/.test(v));
const searchSchema = z.object({
  street: z.string().max(200), city: z.string().max(200), state: z.string().max(10),
  /** Contexto opcional: início de CEP já digitado filtra os candidatos (nunca é enviado ao provedor). */
  zipPrefix: z.string().max(9).optional().nullable(),
}).strict();

// ---------------------------------------------------------------- cache
type Entry = { at: number; ttl: number; value: unknown };
const cache = new Map<string, Entry>();
export function clearAddressCache() { cache.clear(); }
function cached<T>(key: string): T | undefined {
  const e = cache.get(key); if (!e) return undefined;
  if (Date.now() - e.at > e.ttl) { cache.delete(key); return undefined; }
  return e.value as T;
}
function remember(key: string, value: unknown, ttl: number) {
  if (cache.size >= addressLookup.cache.maxEntries) cache.delete(cache.keys().next().value!);   // descarta o mais antigo
  cache.set(key, { at: Date.now(), ttl, value });
}

/** Timeout do lado do serviço: corta mesmo que o adapter ignore o sinal. */
async function withTimeout<T>(fn: (signal: AbortSignal) => Promise<T>): Promise<T> {
  const ctrl = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => { timer = setTimeout(() => { ctrl.abort(); reject(new AddressProviderError("timeout")); }, addressLookup.timeoutMs); });
  try { return await Promise.race([fn(ctrl.signal), timeout]); } finally { clearTimeout(timer); }
}
function logFailure(op: string, e: unknown) {
  // sem CEP/rua/cidade no log: só a operação e o motivo
  console.warn(`[endereço] ${op} indisponível: ${e instanceof AddressProviderError ? e.reason : (e as Error)?.name ?? "erro"}`);
}

// ---------------------------------------------------------------- operações
export async function lookupPostalCode(raw: unknown): Promise<PostalCodeResult> {
  const zip = zipSchema.safeParse(typeof raw === "string" ? raw : "");
  if (!zip.success) return { status: "invalid" };
  const key = `cep:${zip.data}`;
  const hit = cached<PostalCodeResult>(key); if (hit) return hit;
  const p = provider(); if (!p) return { status: "unavailable" };
  try {
    const address = await withTimeout((s) => p.lookupByPostalCode(zip.data, s));
    const out: PostalCodeResult = address ? { status: "found", address } : { status: "not_found" };
    remember(key, out, address ? addressLookup.cache.postalCodeTtlMs : addressLookup.cache.notFoundTtlMs);
    return out;
  } catch (e) { logFailure("cep", e); return { status: "unavailable" }; }
}

export async function searchAddresses(raw: unknown): Promise<SearchResult> {
  const parsed = searchSchema.safeParse(raw);
  if (!parsed.success) return { status: "invalid", reason: "chars" };
  const s = addressLookup.search;
  const street = parsed.data.street.replace(/\s+/g, " ").trim(); const city = parsed.data.city.replace(/\s+/g, " ").trim(); const state = parsed.data.state.trim().toUpperCase();
  if (street.length < s.minStreetChars) return { status: "invalid", reason: "short" };
  if (city.length < s.minCityChars || !(BR_STATES as readonly string[]).includes(state)) return { status: "invalid", reason: "context" };
  if (street.length > s.maxStreetChars || city.length > s.maxCityChars || !ADDRESS_CHARS.test(street) || !ADDRESS_CHARS.test(city)) return { status: "invalid", reason: "chars" };
  const prefix = (parsed.data.zipPrefix ?? "").replace(/\D/g, "").slice(0, 8);

  const key = `rua:${state}|${foldKey(city)}|${foldKey(street)}`;
  let list = cached<AddressCandidate[]>(key);
  if (!list) {
    const p = provider(); if (!p) return { status: "unavailable" };
    try { list = await withTimeout((sig) => p.searchAddress({ state, city, street }, sig)); }
    catch (e) { logFailure("rua", e); return { status: "unavailable" }; }
    // contexto: só a cidade/UF pedidas (o provedor pode devolver vizinhas); nada inventado — só o que veio
    list = list.filter((c) => c.state === state && foldKey(c.city) === foldKey(city));
    remember(key, list, list.length ? addressLookup.cache.searchTtlMs : addressLookup.cache.notFoundTtlMs);
  }
  const results = (prefix ? list.filter((c) => c.zip.startsWith(prefix)) : list).slice(0, s.maxResults);
  return results.length ? { status: "found", results } : { status: "not_found" };
}

// ---------------------------------------------------------------- rate limit (usado pelas actions)
const zipLimiter = createRateLimiter(addressLookup.rate.postalCode);
const searchLimiter = createRateLimiter(addressLookup.rate.search);
/** `ip` = chave de origem CONFIÁVEL (`trustedRequestIp`); null (sem política) pula o limite — nunca uma chave comum (R-33). */
export function allowAddressRequest(kind: "cep" | "rua", ip: string | null): boolean {
  return !ip || (kind === "cep" ? zipLimiter : searchLimiter).hit(`endereco-${kind}:${ip}`).allowed;
}
export function resetAddressRateForTests(ip: string) { zipLimiter.reset(`endereco-cep:${ip}`); searchLimiter.reset(`endereco-rua:${ip}`); }
