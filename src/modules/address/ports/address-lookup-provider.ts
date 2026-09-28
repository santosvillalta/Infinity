/**
 * Porta de busca de endereço. O checkout depende DISTO, nunca do fornecedor.
 * O provedor recebe só o necessário para a busca (CEP, ou UF + cidade + logradouro) — nada do cliente, carrinho ou pedido.
 */
export type AddressCandidate = {
  zip: string;            // 8 dígitos
  street: string;         // pode vir vazio (CEP geral de cidade)
  district: string;       // pode vir vazio
  city: string;
  state: string;          // UF
  /** Faixa do CEP na rua quando o provedor informa (ex.: "de 2533 ao fim - lado ímpar"). Só exibição; nunca preenche complemento. */
  range: string | null;
};

export type AddressSearchQuery = { state: string; city: string; street: string };

/** Falha do provedor (fora do ar, lento, resposta inválida). O serviço converte em "indisponível" — nunca bloqueia a compra. */
export class AddressProviderError extends Error {
  constructor(public readonly reason: "timeout" | "http" | "malformed" | "network" | "disabled") { super(`address provider: ${reason}`); this.name = "AddressProviderError"; }
}

export interface AddressLookupProvider {
  readonly id: string;
  /** null = CEP não existe na base do provedor. Lança `AddressProviderError` se não foi possível consultar. */
  lookupByPostalCode(zip: string, signal: AbortSignal): Promise<AddressCandidate | null>;
  /** Lista (possivelmente vazia) de candidatos. Lança `AddressProviderError` se não foi possível consultar. */
  searchAddress(query: AddressSearchQuery, signal: AbortSignal): Promise<AddressCandidate[]>;
}
