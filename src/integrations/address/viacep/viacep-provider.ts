/**
 * Adapter ViaCEP (https://viacep.com.br): CEP → endereço (`/ws/{cep}/json/`) e busca por logradouro
 * (`/ws/{UF}/{cidade}/{logradouro}/json/`, que EXIGE UF + cidade ≥ 3 + logradouro ≥ 3; até 50 resultados).
 * CEP inexistente: 200 com `{"erro": "true"}`; formato inválido: 400. Serviço público sem autenticação e sem SLA:
 * uso massivo pode ser bloqueado pelo provedor — por isso cache e rate limit no nosso lado.
 * Segurança: host fixo de config/address; entrada já validada no serviço e codificada por segmento; resposta limitada
 * em tamanho e normalizada; sem cookies/credenciais; nenhum dado do cliente enviado.
 */
import { addressLookup } from "@config/address";
import { AddressProviderError, type AddressCandidate, type AddressLookupProvider, type AddressSearchQuery } from "@/modules/address/ports/address-lookup-provider";
import { toCandidate } from "@/modules/address/address-normalize";

type Fetch = typeof fetch;

export class ViaCepProvider implements AddressLookupProvider {
  readonly id = "viacep";
  constructor(private readonly fetchImpl: Fetch = fetch, private readonly baseUrl: string = addressLookup.viacep.baseUrl) {}

  async lookupByPostalCode(zip: string, signal: AbortSignal): Promise<AddressCandidate | null> {
    const body = await this.get(`${encodeURIComponent(zip)}/json/`, signal);
    if (body && typeof body === "object" && !Array.isArray(body) && "erro" in body) return null;   // CEP inexistente
    const c = toCandidate(body);
    if (!c) throw new AddressProviderError("malformed");
    return c;
  }

  async searchAddress(q: AddressSearchQuery, signal: AbortSignal): Promise<AddressCandidate[]> {
    const body = await this.get(`${encodeURIComponent(q.state)}/${encodeURIComponent(q.city)}/${encodeURIComponent(q.street)}/json/`, signal);
    if (body && typeof body === "object" && !Array.isArray(body) && "erro" in body) return [];
    if (!Array.isArray(body)) throw new AddressProviderError("malformed");
    return body.slice(0, 50).map(toCandidate).filter((c): c is AddressCandidate => c !== null);
  }

  private async get(path: string, signal: AbortSignal): Promise<unknown> {
    let res: Response;
    try {
      res = await this.fetchImpl(`${this.baseUrl}/${path}`, { signal, headers: { Accept: "application/json" }, credentials: "omit", redirect: "error", cache: "no-store" });
    } catch (e) {
      throw new AddressProviderError(signal.aborted || (e as Error).name === "AbortError" || (e as Error).name === "TimeoutError" ? "timeout" : "network");
    }
    if (res.status === 400) return { erro: true };                       // formato recusado pelo provedor = sem resultado
    if (!res.ok) throw new AddressProviderError("http");
    const declared = Number(res.headers.get("content-length") ?? "0");
    if (declared > addressLookup.maxResponseBytes) throw new AddressProviderError("malformed");
    let text: string;
    try { text = await res.text(); } catch { throw new AddressProviderError(signal.aborted ? "timeout" : "network"); }
    if (text.length > addressLookup.maxResponseBytes) throw new AddressProviderError("malformed");
    try { return JSON.parse(text); } catch { throw new AddressProviderError("malformed"); }
  }
}
