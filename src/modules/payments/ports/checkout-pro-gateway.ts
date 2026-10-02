/**
 * Porta do Checkout Pro (preferências hospedadas). 1ª entrega: só o gateway SIMULADO dos testes a implementa — o adapter real
 * depende de K1 (docs/CHECKOUT_PRO.md). Dados de cartão nunca passam por aqui: o pagamento acontece na página do gateway.
 * Falhas usam `GatewayCallError` (mesma classificação da cobrança direta): só `not_executed` prova que nada foi criado.
 */
import type { CheckoutProMethod } from "@config/checkout-pro";

export type CreatePreferenceInput = {
  /** Chave de idempotência da SESSÃO (gravada antes da chamada). O adapter faz UMA requisição: sem reenvio automático. */
  idempotencyKey: string;
  /** Referência EXCLUSIVA da sessão (`external_reference`). */
  externalReference: string;
  amountCents: number;
  title: string;
  payerEmail: string | null;
  /** Meios oferecidos; os demais (boleto incluído) são excluídos na preferência. */
  methods: readonly CheckoutProMethod[];
  /** Fim do prazo da preferência (`expiration_date_to`). */
  termEndsAt: Date;
  /** `date_of_expiration` proposto para o Pix (efeito real = K2). */
  pixExpiresAt: Date;
};

/** Preferência como o gateway a devolve. Campos ausentes chegam `null` — nunca preenchidos com o valor esperado. */
export type PreferenceResult = {
  preferenceId: string;
  externalReference: string | null;
  /** `init_point` (link a entregar). Qual link vale em homologação faz parte de K6. */
  checkoutUrl: string | null;
  /** `live_mode` OBSERVADO ("criada com token de produção") — não é o ambiente esperado. */
  liveMode: boolean | null;
  /** `collector_id` OBSERVADO (conta que recebe). */
  collectorId: string | null;
};

/** Conta das credenciais em uso (`GET /users/me`): só confere a configuração, nunca a define. */
export type ProviderAccount = { accountId: string; siteId: string | null };

export interface CheckoutProGateway {
  id: string;
  getAccount(): Promise<ProviderAccount>;
  createPreference(input: CreatePreferenceInput): Promise<PreferenceResult>;
  /** Preferências com esta referência (descoberta de sessão `unknown`). Só CONSULTA. Consistência da busca = K1. */
  findPreferencesByReference(externalReference: string): Promise<PreferenceResult[]>;
}
