/**
 * Porta do Checkout Pro (Preferences API + consulta de pagamentos e merchant orders). Adapter real:
 * `src/integrations/payments/mercadopago/mercadopago-checkout-pro.ts`; simulado nos testes. Dados de cartão nunca passam por
 * aqui: o pagamento acontece na página do Mercado Pago. Falhas usam `GatewayCallError` (mesma classificação da cobrança
 * direta): só `not_executed` prova que nada foi feito. Contratos ainda não comprovados: docs/04-pagamentos/CHECKOUT_PRO.md §5.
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
  /** Meios aceitos; boleto excluído na preferência. */
  methods: readonly CheckoutProMethod[];
  /** Início da vigência (`expiration_date_from`) = abertura da sessão (o prazo pode ser menor que 30 min). */
  opensAt: Date;
  /** Fim do prazo da preferência (`expires` + `expiration_date_to`). */
  termEndsAt: Date;
  /** `date_of_expiration` proposto para o Pix (efeito real = K2). */
  pixExpiresAt: Date;
  /** Retorno do navegador (`back_urls`) — página da Infinity que só dispara consulta. */
  returnUrl: string;
};

/** Preferência como o gateway a devolve. Campos ausentes chegam `null` — nunca preenchidos com o valor esperado. */
export type PreferenceResult = {
  preferenceId: string;
  externalReference: string | null;
  /** `init_point` (link a entregar; validado contra os hosts aceitos antes de entregar). */
  checkoutUrl: string | null;
  /** `live_mode` OBSERVADO — só a BUSCA de preferências o devolve (o recurso criado/consultado não traz esse campo). */
  liveMode: boolean | null;
  /** `collector_id` OBSERVADO (conta que recebe). */
  collectorId: string | null;
  /** `site_id` OBSERVADO. */
  siteId: string | null;
};

/** Conta das credenciais em uso (`GET /users/me`): só confere a configuração, nunca a define. */
export type ProviderAccount = { accountId: string; siteId: string | null };

/**
 * Cobrança (pagamento) consultada POR ID no gateway (`GET /v1/payments/{id}`): a única fonte de status/valor/identidade.
 * `status` é o texto do gateway (sem mapear): a tradução conservadora é do serviço.
 */
export type ProviderCharge = {
  externalId: string;
  status: string | null;
  statusDetail: string | null;
  amountCents: number | null;
  currencyId: string | null;
  collectorId: string | null;
  liveMode: boolean | null;
  externalReference: string | null;
  /** `order.id` quando `order.type = mercadopago` (merchant order). */
  merchantOrderId: string | null;
  paymentTypeId: string | null;
  paymentMethodId: string | null;
  installments: number | null;
  feeCents: number | null;
  netCents: number | null;
  /** `date_last_updated` do provedor: ordena consultas da MESMA cobrança (atualidade). Ausente = null (nunca inventado). */
  providerUpdatedAt: Date | null;
  /** Só campos operacionais (sem pagador, cartão ou documento). */
  raw: Record<string, unknown>;
};

/** Merchant order (`GET /merchant_orders/{id}` / busca por preferência). */
export type ProviderMerchantOrder = {
  id: string;
  preferenceId: string | null;
  externalReference: string | null;
  collectorId: string | null;
  siteId: string | null;
  /** `is_test` OBSERVADO ("criada em modo sandbox") — não é o ambiente esperado. */
  isTest: boolean | null;
  paymentIds: string[];
};

/** Resultado paginado: `complete = false` quando o teto de páginas foi atingido (lista incompleta ⇒ inconclusiva). */
export type Paged<T> = { items: T[]; complete: boolean };

export interface CheckoutProGateway {
  id: string;
  isConfigured(): boolean;
  getAccount(): Promise<ProviderAccount>;
  createPreference(input: CreatePreferenceInput): Promise<PreferenceResult>;
  /** Preferências com esta referência (descoberta de sessão `unknown`; janela de 90 dias). Só CONSULTA. */
  findPreferencesByReference(externalReference: string): Promise<PreferenceResult[]>;
  /** Pede o fim da vigência (`PUT /checkout/preferences/{id}`). Efeito sobre pagamentos ainda possíveis = K2 (não prova nada). */
  expirePreference(preferenceId: string, at: Date): Promise<void>;
  getCharge(externalId: string): Promise<ProviderCharge>;
  /** Ids das cobranças com esta referência EXATA (`/v1/payments/search`, 12 meses), todas as páginas até o teto. */
  searchChargeIdsByReference(externalReference: string): Promise<Paged<string>>;
  /** Merchant orders da preferência (`/merchant_orders/search?preference_id=`, 90 dias), todas as páginas até o teto. */
  searchMerchantOrdersByPreference(preferenceId: string): Promise<Paged<ProviderMerchantOrder>>;
  getMerchantOrder(id: string): Promise<ProviderMerchantOrder>;
  /** Cancela cobrança pendente (`PUT /v1/payments/{id}` status=cancelled). O resultado só vale depois de nova CONSULTA. */
  cancelCharge(externalId: string): Promise<void>;
}
