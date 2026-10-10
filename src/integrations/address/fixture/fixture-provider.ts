/**
 * Provedor de TESTE (E2E/prévia determinística): endereços FICTÍCIOS, marcados "Teste". Recusado em produção.
 * Casos especiais para exercitar a resiliência da tela: CEP 09999-998 / rua "Indisponivel" → provedor fora do ar;
 * CEP 09999-997 → não responde (estoura o timeout); CEP 00000-000 → inexistente; CEP 04567-001 → CEP geral (sem rua/bairro).
 */
import { assertNotProductionRuntime } from "@/lib/runtime-guard";
import { foldKey } from "@/modules/address/address-normalize";
import { AddressProviderError, type AddressCandidate, type AddressLookupProvider, type AddressSearchQuery } from "@/modules/address/ports/address-lookup-provider";

const DATA: AddressCandidate[] = [
  { zip: "04567000", street: "Rua Teste Alfa", district: "Bairro Teste Um", city: "São Paulo", state: "SP", range: "lado ímpar" },
  { zip: "04567100", street: "Rua Teste Alfa", district: "Bairro Teste Dois", city: "São Paulo", state: "SP", range: "lado par" },
  { zip: "04567200", street: "Avenida Teste Beta", district: "Bairro Teste Um", city: "São Paulo", state: "SP", range: null },
  { zip: "04567001", street: "", district: "", city: "São Paulo", state: "SP", range: null },
  { zip: "13000000", street: "Rua Teste Alfa", district: "Centro Teste", city: "Campinas", state: "SP", range: null },
];

const never = (signal: AbortSignal) => new Promise<never>((_, reject) => signal.addEventListener("abort", () => reject(new AddressProviderError("timeout")), { once: true }));

export class FixtureAddressProvider implements AddressLookupProvider {
  readonly id = "fixture";
  constructor() { assertNotProductionRuntime("FixtureAddressProvider"); }
  async lookupByPostalCode(zip: string, signal: AbortSignal) {
    if (zip === "09999998") throw new AddressProviderError("http");
    if (zip === "09999997") return never(signal);
    return DATA.find((d) => d.zip === zip) ?? null;
  }
  async searchAddress(q: AddressSearchQuery, signal: AbortSignal) {
    if (foldKey(q.street).includes("indisponivel")) throw new AddressProviderError("http");
    if (foldKey(q.street).includes("lenta")) return never(signal);
    return DATA.filter((d) => d.street && d.state === q.state && foldKey(d.city) === foldKey(q.city) && foldKey(d.street).includes(foldKey(q.street)));
  }
}
