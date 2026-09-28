/**
 * Normalização de dados de endereço vindos de FONTE NÃO CONFIÁVEL (provedor externo). Puro, testável.
 * Remove marcação/controle/bidi, limita tamanho e descarta item que não tem o mínimo coerente (CEP + cidade + UF válidos).
 * Nada daqui é renderizado como HTML (o React escapa); ainda assim `<`/`>` são removidos na origem.
 */
import { BR_STATES } from "@config/address";
import type { AddressCandidate } from "./ports/address-lookup-provider";

const CONTROL = /[\u0000-\u001f\u007f-\u009f​-‏‪-‮⁦-⁩]/g;

export function cleanText(v: unknown, max: number): string {
  if (typeof v !== "string") return "";
  return v.replace(CONTROL, " ").replace(/[<>]/g, "").replace(/\s+/g, " ").trim().slice(0, max);
}

export function toCandidate(raw: unknown): AddressCandidate | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const r = raw as Record<string, unknown>;
  const zip = typeof r.cep === "string" ? r.cep.replace(/\D/g, "") : "";
  const state = cleanText(r.uf, 2).toUpperCase();
  const city = cleanText(r.localidade, 80);
  if (!/^\d{8}$/.test(zip) || !(BR_STATES as readonly string[]).includes(state) || city.length < 2) return null;
  return { zip, state, city, street: cleanText(r.logradouro, 150), district: cleanText(r.bairro, 80), range: cleanText(r.complemento, 80) || null };
}

/** Chave de cache/comparação: minúsculas, sem acento, espaços únicos. */
export function foldKey(v: string): string {
  return v.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/\s+/g, " ").trim();
}
