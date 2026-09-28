"use server";
import { headers } from "next/headers";
import { allowAddressRequest, lookupPostalCode, searchAddresses, type PostalCodeResult, type SearchResult } from "@/modules/address/address.service";

/**
 * Busca de endereço do checkout: UI → estas actions → address.service → AddressLookupProvider → adapter.
 * Entrada mínima (CEP, ou rua + cidade + UF); nenhum dado do cliente/carrinho segue adiante. Nunca lança:
 * falha vira `unavailable` e a tela continua manual.
 */
async function ip() {
  const h = await headers();
  return (h.get("x-forwarded-for") ?? "").split(",")[0].trim() || h.get("x-real-ip") || "local";
}
export type LimitedResult = { status: "limited" };

export async function lookupZipAction(zip: string): Promise<PostalCodeResult | LimitedResult> {
  if (!allowAddressRequest("cep", await ip())) return { status: "limited" };
  return lookupPostalCode(typeof zip === "string" ? zip.slice(0, 12) : "");
}

export async function searchAddressAction(q: { street: string; city: string; state: string; zipPrefix?: string | null }): Promise<SearchResult | LimitedResult> {
  if (!allowAddressRequest("rua", await ip())) return { status: "limited" };
  return searchAddresses(q);
}
