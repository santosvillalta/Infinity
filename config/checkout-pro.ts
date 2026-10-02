/**
 * Checkout Pro (checkout HOSPEDADO pelo Mercado Pago, Preferences API) — 1ª entrega: só o modelo de sessões.
 * DESLIGADO por padrão (`CHECKOUT_PRO_ENABLED`) e SEM adapter real: o checkout atual (cobrança direta, R-37) não muda.
 * Decisões fixadas: cartão + Pix; boleto excluído; reserva de estoque de 30 min SEM extensão automática; `binary_mode=false`;
 * aprovação tardia pelo tratamento seguro existente. Plano, estados e contratos: docs/CHECKOUT_PRO.md.
 */
import { checkoutConfig } from "./checkout";

/** Estados da sessão — fonte única (serviço, SQL da migration 20261016120000, testes). */
export const CHECKOUT_SESSION_STATES = ["creating", "open", "term_elapsed", "unknown", "env_mismatch", "failed", "closed_proven"] as const;
export type CheckoutSessionState = (typeof CHECKOUT_SESSION_STATES)[number];
/**
 * Estados que BLOQUEIAM outra sessão e nova cobrança do pedido. `term_elapsed` está aqui de propósito: prazo vencido é fato de
 * relógio, não prova de que a preferência deixou de aceitar pagamento (K2). Só `failed` (nada criado) e `closed_proven` liberam.
 */
export const BLOCKING_SESSION_STATES = ["creating", "open", "term_elapsed", "unknown", "env_mismatch"] as const satisfies readonly CheckoutSessionState[];

export const CHECKOUT_PRO_METHODS = ["credit_card", "pix"] as const;
export type CheckoutProMethod = (typeof CHECKOUT_PRO_METHODS)[number];
export type ExpectedEnvironment = "homologation" | "production";

/**
 * Contratos EXTERNOS ainda não comprovados. `proven` só muda por mudança de código revisada, com a evidência registrada em
 * docs/CHECKOUT_PRO.md — nunca por configuração de ambiente nem por observação automática.
 */
export const EXTERNAL_CONTRACTS = {
  K1: { proven: false, what: "pagamento herda exatamente o external_reference da preferência; busca por referência (pagamentos e preferências) consistente", blocks: "adapter real; descoberta pela referência; adoção de sessão unknown fora do simulado" },
  K2: { proven: false, what: "prazo vencido / PUT de expiração impedem pagamento novo (inclusive Pix já gerado); validade de date_of_expiration do Pix no Checkout Pro", blocks: "encerramento comprovado (closed_proven) e qualquer substituição de sessão" },
  K3: { proven: false, what: "manifesto de assinatura sem x-request-id; se notificações de merchant_order e de contestação vêm assinadas", blocks: "aceitar esses webhooks (até lá: recusa e consulta)" },
  K4: { proven: false, what: "semântica de charged_back × status_detail / coverage_applied", blocks: "efeitos de contestação (até lá: retenção sem efeito)" },
  K5: { proven: false, what: "campos dos relatórios Dinheiro em conta / Liberações (id do pagamento, external_reference)", blocks: "conciliação diária automática por relatório" },
  K6: { proven: false, what: "valores de live_mode (preferência/pagamento) e is_test (merchant order) observados com a conta esperada em cada ambiente", blocks: "conferência de ambiente = match (até lá: unverified → link não entregue)" },
} as const;
export type ExternalContractId = keyof typeof EXTERNAL_CONTRACTS;

export const checkoutProConfig = {
  methods: CHECKOUT_PRO_METHODS,
  /** Site esperado da conta (Brasil). Decisão de negócio, não observação. */
  expectedSiteId: "MLB",
  /** Prazo da preferência (`expiration_date_to`) = reserva de estoque. Sem extensão automática (nem para cartão em análise). */
  termMinutes: checkoutConfig.reservationTtlMinutes,
  /**
   * `date_of_expiration` proposto para o Pix gerado DENTRO do prazo (cliente que gera o QR no minuto 29 ainda paga). Pagamento
   * depois da reserva = aprovação tardia (realoca estoque ou `paid_without_stock`). Se isso de fato limita o Pix no Checkout Pro é K2.
   */
  pixExpirationMinutes: checkoutConfig.reservationTtlMinutes + 30,
  /**
   * Valores OBSERVADOS esperados por ambiente (K6). `null` = ainda não homologado → conferência `unverified` → link NÃO é
   * entregue. Preenchidos só depois da homologação, por mudança de código revisada. Ambiente esperado, `live_mode` e `is_test`
   * são campos DIFERENTES: nenhum é deduzido do outro.
   */
  observedByEnvironment: {
    homologation: { liveMode: null, isTest: null },
    production: { liveMode: null, isTest: null },
  } as Record<ExpectedEnvironment, { liveMode: boolean | null; isTest: boolean | null }>,
  /** Descoberta de sessão com resultado desconhecido (só CONSULTA; nunca cria preferência). */
  reconcile: {
    /** `creating` mais velho que isto = o processo pode ter caído entre a gravação e a resposta. */
    staleCreatingMinutes: 2,
    baseBackoffMinutes: 1,
    maxBackoffMinutes: 60,
    /** Depois disto a sessão continua `unknown` (nunca vira `failed`) e é consultada a cada `reviewBackoffMinutes`. */
    maxAutoAttempts: 30,
    reviewBackoffMinutes: 360,
    cooldownSeconds: 30,
    batch: 20,
  },
} as const;
