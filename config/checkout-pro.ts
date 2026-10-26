/**
 * Checkout Pro (checkout HOSPEDADO pelo Mercado Pago, Preferences API) — a ÚNICA forma de pagamento (decisão do dono,
 * 10/10/2026; cobrança direta desligada por `PAYMENT_DIRECT_CHARGE_ENABLED`). Desligado até ser configurado
 * (`CHECKOUT_PRO_ENABLED`). K1/K6 comprovados com o MP real em 25/10/2026 (K1_K6_COMPROVADOS.md): em produção a sessão pode
 * abrir; ligar o modo produção é passo do servidor (`infinity-pagamento producao`), com autorização do dono.
 * Decisões fixadas: cartão + Pix; boleto excluído; reserva de estoque de 30 min SEM extensão automática; `binary_mode=false`;
 * aprovação tardia pelo tratamento seguro existente. Plano, estados e contratos: docs/04-pagamentos/CHECKOUT_PRO.md.
 */
import { checkoutConfig } from "./checkout";
import { stockConsumedStatuses } from "./order-status";

/** Estados da sessão — fonte única (serviço, SQL da migration 20261016120000, testes). */
export const CHECKOUT_SESSION_STATES = ["creating", "open", "term_elapsed", "unknown", "env_mismatch", "failed", "closed_proven"] as const;
export type CheckoutSessionState = (typeof CHECKOUT_SESSION_STATES)[number];
/**
 * Estados que BLOQUEIAM outra sessão e nova cobrança do pedido. `term_elapsed` está aqui de propósito: prazo vencido é fato de
 * relógio, não prova de que a preferência deixou de aceitar pagamento (K2). Só `failed` (nada criado) e `closed_proven` liberam.
 */
export const BLOCKING_SESSION_STATES = ["creating", "open", "term_elapsed", "unknown", "env_mismatch"] as const satisfies readonly CheckoutSessionState[];

/**
 * R-89: cobrança do pedido em andamento — o cliente não recebe link nem convite para pagar de novo. Dois casos (revisão do PR
 * #49, M-1): `live` (Pix gerado, cartão em análise — o Mercado Pago confirma sozinho) e `held` (cobrança retida pela conferência —
 * só a equipe resolve). Texto NOVO: precisa do "sim" do dono (capturas no PR #49).
 */
export const CHARGE_IN_PROGRESS_TEXT = {
  live: {
    title: "Já existe um pagamento deste pedido em andamento no Mercado Pago.",
    body: "Se você já pagou, não pague de novo: a confirmação aparece aqui assim que o Mercado Pago confirmar. Se gerou um Pix e ainda está com o código, pode pagar por ele; se não tiver mais o código ou precisar de ajuda,",
  },
  held: {
    title: "Identificamos um pagamento deste pedido que a nossa equipe precisa conferir.",
    body: "Não pague de novo. Se tiver dúvida,",
  },
} as const;
export type ChargeInProgress = keyof typeof CHARGE_IN_PROGRESS_TEXT;

/**
 * R-114 (baixos parte 3; MÉDIA-1 e BAIXA-1 da revisão do PR #57): cancelar o pedido com cobrança RETIDA não devolve esse dinheiro
 * (`cancelOrderPayment` não mexe nela). Texto ÚNICO das duas telas que cancelam o pedido não pago — o cartão "Cancelar" do pedido
 * e o "Executar cancelamento" do pós-venda —, mostrado quando `chargeInProgress(orderId) === "held"` (a regra do R-89).
 */
export const HELD_CHARGE_CANCEL = {
  notice: "Há uma cobrança retida deste pedido no Mercado Pago (veja o bloco do Mercado Pago no pedido): cancelar não devolve esse dinheiro. Aprovada: o cliente pagou — devolva pelo painel do Mercado Pago (o e-mail de cancelamento avisa que o estorno é feito pelo mesmo meio). Pendente: cancele-a no Mercado Pago. Em disputa: confira antes de devolver.",
  confirm: "A cobrança retida no Mercado Pago NÃO é devolvida por aqui.",
} as const;

export const CHECKOUT_PRO_METHODS = ["credit_card", "pix"] as const;
export type CheckoutProMethod = (typeof CHECKOUT_PRO_METHODS)[number];
export type ExpectedEnvironment = "homologation" | "production";

/**
 * Contratos EXTERNOS ainda não comprovados. `proven` só muda por mudança de código revisada, com a evidência registrada em
 * docs/04-pagamentos/CHECKOUT_PRO.md — nunca por configuração de ambiente nem por observação automática.
 */
export const EXTERNAL_CONTRACTS = {
  // K1 e K6 COMPROVADOS com o Mercado Pago real em 25/10/2026 (compras-teste nº 2–4, credencial de produção; buscas só leitura
  // autorizadas pelo dono) — docs/04-pagamentos/K1_K6_COMPROVADOS.md, docs/evidence/k1-k6/buscas.log
  K1: { proven: true, what: "pagamento herda exatamente o external_reference da preferência; busca por referência (pagamentos e preferências) consistente", blocks: "adapter real; descoberta pela referência; adoção de sessão unknown fora do simulado" },
  K2: { proven: false, what: "prazo vencido / PUT de expiração impedem pagamento novo (inclusive Pix já gerado); validade de date_of_expiration do Pix no Checkout Pro", blocks: "encerramento comprovado (closed_proven) e qualquer substituição de sessão" },
  K3: { proven: false, what: "manifesto de assinatura sem x-request-id; se notificações de merchant_order e de contestação vêm assinadas", blocks: "aceitar esses webhooks (até lá: recusa e consulta)" },
  K4: { proven: false, what: "semântica de charged_back × status_detail / coverage_applied", blocks: "efeitos de contestação (até lá: retenção sem efeito)" },
  K5: { proven: false, what: "campos dos relatórios Dinheiro em conta / Liberações (id do pagamento, external_reference)", blocks: "conciliação diária automática por relatório" },
  K6: { proven: true, what: "valores de live_mode (busca de preferência / pagamento) e is_test (merchant order) observados com a conta esperada em cada ambiente", blocks: "operação em PRODUÇÃO (link e efeitos); em homologação o valor é observado e registrado, nunca adotado" },
  K7: { proven: false, what: "transaction_amount da cobrança = valor da preferência (inclusive parcelado com juros pagos pelo comprador)", blocks: "nada é relaxado: valor diferente = cobrança retida (held_amount), sem efeito" },
  K8: { proven: false, what: "meios realmente exibidos com excluded_payment_types=[ticket] (a lista longa com débito, pré-pago e saldo deu HTTP 400 na compra-teste real de 25/10/2026 — CP06_PREFERENCIA_400.md); quais aparecem (saldo apareceu na compra-teste real; débito, pré-pago, Linha de Crédito)", blocks: "nada é relaxado: meio fora de cartão de crédito/débito, saldo e Pix (CP-07) = cobrança retida (held_method), sem efeito" },
} as const;
export type ExternalContractId = keyof typeof EXTERNAL_CONTRACTS;
/**
 * Contratos que a HOMOLOGAÇÃO precisa exercitar para serem comprovados: com ambiente esperado `homologation` (credenciais de
 * conta de TESTE, banco isolado — docs/04-pagamentos/HOMOLOGACAO_R06.md) a funcionalidade roda para PRODUZIR a evidência; em `production`
 * continua bloqueada até `proven`. K2–K5 bloqueiam suas funcionalidades nos dois ambientes.
 */
export const HOMOLOGATION_PROBE_CONTRACTS: readonly ExternalContractId[] = ["K1", "K6"];

export const checkoutProConfig = {
  methods: CHECKOUT_PRO_METHODS,
  /** Site esperado da conta (Brasil). Decisão de negócio, não observação. */
  expectedSiteId: "MLB",
  /**
   * Prazo da preferência (`expiration_date_to`) = reserva de estoque. Sem extensão automática (nem para cartão em análise).
   * Se a reserva ATIVA do pedido termina antes, o prazo termina junto (revisão do PR #9); abaixo de `minTermSeconds` a sessão
   * nem abre (link curto demais para pagar vira sessão vencida, que só o atendimento resolve — K2) e a mensagem diz o horário;
   * vencida a reserva, a próxima tentativa a libera na hora (sem esperar o job) e realoca 30 min inteiros se houver saldo.
   */
  termMinutes: checkoutConfig.reservationTtlMinutes,
  minTermSeconds: 5 * 60,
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
    production: { liveMode: true, isTest: false },   // K6 observado em 25/10/2026 (busca de preferências, cobranças, merchant orders)
  } as Record<ExpectedEnvironment, { liveMode: boolean | null; isTest: boolean | null }>,
  /**
   * A-10 (decisão do dono, 02/10/2026): estorno de pagamento do Checkout Pro SÓ no painel do Mercado Pago; a Infinity só lê e
   * reflete (estornos observados). `provider_panel` (padrão) = nenhum estorno NOVO pela Infinity para essas cobranças — botões
   * ocultos e o SERVIDOR recusa. Voltar a `infinity` exige mudança de código revisada (decisão deliberada, nunca variável de
   * ambiente). O código de estorno não foi apagado; outros meios de pagamento não mudam.
   */
  refundChannel: "provider_panel" as "provider_panel" | "infinity",
  /** Moeda única aceita na cobrança. */
  currency: "BRL",
  /** Parcelas oferecidas no cartão (à vista e parcelado). */
  maxInstallments: 12,
  /**
   * Tipos excluídos na preferência: SÓ boleto. A lista longa da A-3 (boleto, débito, pré-pago e saldo em conta) nunca foi
   * testada contra o Mercado Pago real e, na compra-teste de 25/10/2026, a criação da preferência voltou HTTP 400 — o CP-06 do
   * roteiro manda voltar a `["ticket"]` (HOMOLOGACAO_R06.md §11.3). Saldo e débito o MP mostra e PAGAM o pedido (CP-07, decisão do dono 26/10/2026);
   * pré-pago, Linha de Crédito ou outro meio ficam RETIDOS na conferência (`held_method`, K8) e nunca pagam o pedido. Ampliar só com evidência da homologação (código e mensagem
   * do 400 agora ficam na auditoria `checkout_session.create.unknown`).
   */
  excludedPaymentTypes: ["ticket"] as readonly string[],
  /**
   * Cobranças aceitas como pagamento do pedido: cartão de crédito, cartão de débito, saldo do Mercado Pago e Pix (CP-07 —
   * docs/04-pagamentos/CP07_SALDO_E_DEBITO.md). Qualquer outro meio (pré-pago, Linha de Crédito, desconhecido) = retida, sem efeito.
   */
  acceptedCharges: [
    { paymentTypeId: "credit_card", method: "credit_card" },
    { paymentTypeId: "debit_card", method: "debit_card" },
    { paymentTypeId: "account_money", paymentMethodId: "account_money", method: "account_money" },
    { paymentTypeId: "bank_transfer", paymentMethodId: "pix", method: "pix" },
  ] as const,
  /** Hosts aceitos para o link de pagamento (`init_point`): HTTPS, sem porta/credencial. Outro host = link não entregue. */
  checkoutHosts: ["www.mercadopago.com.br", "mercadopago.com.br"] as readonly string[],
  /** Paginação das buscas (pagamentos, merchant orders, preferências): página e teto de páginas por consulta. */
  search: { pageSize: 50, maxPages: 20 },
  /**
   * Descoberta PERIÓDICA de cobranças das sessões (só consulta). Intervalo cresce com a idade da sessão; depois de `stopAfterDays`
   * a busca do gateway já não cobre a sessão com segurança (preferências/merchant orders: 90 dias; pagamentos: 12 meses) e a
   * descoberta automática PARA — a sessão segue pendente e visível (conciliação manual/relatório).
   */
  discovery: {
    steps: [ { untilMinutes: 120, everyMinutes: 5 }, { untilMinutes: 24 * 60, everyMinutes: 30 }, { untilMinutes: 31 * 24 * 60, everyMinutes: 6 * 60 }, { untilMinutes: 85 * 24 * 60, everyMinutes: 24 * 60 } ],
    stopAfterDays: 85,
    cooldownSeconds: 20,
    batch: 20,
  },
  /** Retorno do navegador e "verificar agora": no máximo N consultas por pedido na janela. */
  customerRateLimit: { max: 6, windowMs: 60_000 },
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

/** Nome do botão de consulta da sessão no painel — os rótulos citam o MESMO texto (R-90, revisão do PR #36). */
export const VERIFY_SESSION_BUTTON = "Verificar no Mercado Pago";

/** Rótulos do painel (sessão). O texto de ação diz o que a equipe faz — nada é automático. */
export const CHECKOUT_SESSION_STATE_LABEL: Record<CheckoutSessionState, { title: string; action?: string }> = {
  creating: { title: "Abrindo pagamento", action: "Criação em andamento ou interrompida — a verificação automática resolve; não ofereça outro pagamento." },
  open: { title: "Link de pagamento aberto" },
  // R-90 (decisão do dono, 10/10: "por ora, cancelar e refazer"; procedimento em docs/04-pagamentos/CHECKOUT_PRO.md §9)
  term_elapsed: { title: "Prazo do link vencido", action: `Prazo vencido não prova que não haverá pagamento: use “${VERIFY_SESSION_BUTTON}”; se não achar nada ou a consulta ficar inconclusiva, confira no painel do Mercado Pago pela referência (ref) abaixo antes de cancelar. Não existe pagamento manual nem link novo: se o cliente ainda quiser comprar, cancele este pedido (o cliente recebe o e-mail de cancelamento) e peça um pedido novo. Depois de cancelado, pagamento que chegar aparece neste pedido (como exceção ou como cobrança retida), com o dinheiro preservado; a devolução é feita só no painel do Mercado Pago.` },
  unknown: { title: "Criação não confirmada", action: `Pode existir link pagável no Mercado Pago. Use “${VERIFY_SESSION_BUTTON}” e não ofereça outro pagamento. Este pedido não pode ser cancelado enquanto a criação não for confirmada (a verificação pode nunca confirmar): se o cliente quiser comprar, ele faz um pedido novo e este fica parado e visível. A reserva dos itens deste pedido vence no prazo normal (${checkoutProConfig.termMinutes} min) e eles voltam ao estoque.` },
  env_mismatch: { title: "Conta/ambiente divergente", action: "A preferência foi criada mas não confere com a conta/ambiente configurados — o link não foi entregue. Revise a configuração e o painel do Mercado Pago." },
  failed: { title: "Não criado (nada foi enviado)" },
  closed_proven: { title: "Encerrado (comprovado)" },
};
/**
 * Orientação da sessão no painel. A orientação de cancelar/refazer (R-90) só vale para pedido AGUARDANDO pagamento: pedido
 * pago, cancelado ou estornado mantém a sessão no estado em que ficou (nada a "fecha" sem prova — K2), e mandar
 * "cancele"/"refaça" ali levaria a cobrar de novo (revisão do PR #36, MÉDIA-1). Fora de "aguardando", uma linha NEUTRA
 * por situação (R-101 c) — e, no pedido pago, "não exige ação" só quando não há pendência de pagamento: cobrança retida ou
 * em disputa na sessão, ou exceção de pagamento aberta no pedido (`chargeAction`, de `sessionNeedsChargeAction`; revisão do
 * PR #53, MÉDIA-1 e MÉDIA-A). Pedido estornado (nada decidido) fica sem linha.
 */
export function checkoutSessionAction(state: string, orderStatus: string, chargeAction = false): string | undefined {
  if (orderStatus === "awaiting_payment") return (CHECKOUT_SESSION_STATE_LABEL as Record<string, { action?: string } | undefined>)[state]?.action;
  if (!(BLOCKING_SESSION_STATES as readonly string[]).includes(state)) return undefined;
  if (orderStatus === "cancelled") return SESSION_LINE_ORDER_CANCELLED;
  if (!(stockConsumedStatuses as readonly string[]).includes(orderStatus)) return undefined;   // pedido pago = estoque consumido (fonte única)
  if (state === "env_mismatch") return SESSION_LINE_PAID_ENV_MISMATCH;
  return chargeAction ? SESSION_LINE_PAID_CHARGE_ACTION : SESSION_LINE_ORDER_PAID;
}
/**
 * Pendência de pagamento que pede ação da equipe: cobrança RETIDA (qualquer veredito que não seja "ligada"), com disputa
 * aberta (revisão do PR #53) ou exceção de pagamento ABERTA no pedido — 2ª aprovação, pago sem estoque (conferência do delta).
 */
export function sessionNeedsChargeAction(observations: readonly { verdict: string; disputeOpen: boolean }[], openExceptions = 0): boolean {
  return openExceptions > 0 || observations.some((o) => o.verdict !== "linked" || o.disputeOpen);
}
const SESSION_LINE_ORDER_PAID = "Pedido já pago: esta sessão não exige ação.";
const SESSION_LINE_PAID_CHARGE_ACTION = "Pedido já pago, mas há pendência de pagamento (cobrança retida, em disputa ou aviso de exceção): siga a orientação de cada uma abaixo; disputa se acompanha e responde no painel do Mercado Pago, dentro do prazo de lá.";
const SESSION_LINE_PAID_ENV_MISMATCH = "Pedido já pago, mas esta sessão não confere com a conta/ambiente configurados: revise a configuração e o painel do Mercado Pago, e siga a orientação de cada cobrança e de cada aviso abaixo.";
const SESSION_LINE_ORDER_CANCELLED = "Pedido cancelado: pagamento que chegar por esta sessão aparece neste pedido (como exceção ou como cobrança retida), com o dinheiro preservado; a devolução é feita só no painel do Mercado Pago.";
/** Cobrança ligada ao pedido com disputa aberta (contestação/mediação): nada é decidido aqui (revisão do PR #53). */
export const CHECKOUT_CHARGE_DISPUTE_ACTION = "Disputa aberta no Mercado Pago: acompanhe e responda pelo painel do Mercado Pago, dentro do prazo de lá (disputa sem resposta pode virar perda do valor). Antes de devolver por fora, confira se a disputa já devolve o valor ao comprador (não devolva duas vezes). Nada é decidido nem estornado aqui.";
/** Rótulos do painel (cobrança observada). */
export const CHECKOUT_CHARGE_VERDICT_LABEL: Record<string, { title: string; action?: string }> = {
  linked: { title: "ligada ao pedido" },
  held_identity: { title: "RETIDA — referência/preferência não confere", action: "Confira no painel do Mercado Pago a quem pertence e devolva por lá se não for devida. Nada foi aplicado ao pedido." },
  held_account: { title: "RETIDA — conta recebedora diferente da esperada", action: "Recebida em outra conta: confira a configuração e o painel do Mercado Pago. Nada foi aplicado ao pedido." },
  held_environment: { title: "RETIDA — ambiente (live_mode/is_test) diferente do esperado", action: "Confira a configuração (teste × produção). Nada foi aplicado ao pedido." },
  held_currency: { title: "RETIDA — moeda diferente de BRL", action: "Confira no painel do Mercado Pago. Nada foi aplicado ao pedido." },
  // R-101 (a): não existe registro manual de pagamento no pedido (CHECKOUT_PRO.md §9.1) — o texto não o promete
  // revisão do PR #53 (MÉDIA-2): não existe "aceitar" — a cobrança retida nunca paga o pedido
  held_amount: { title: "RETIDA — valor diferente do pedido", action: "Esta cobrança não paga o pedido e não há como aceitá-la aqui (não existe registro manual de pagamento: o pedido só fica pago por cobrança aprovada e conferida). Confira o valor no painel do Mercado Pago (parcelamento com juros? — K7); se estiver aprovada, devolva por lá — sem a devolução, o dinheiro fica retido. Se estiver pendente ou em análise, confira de novo depois com “Verificar no Mercado Pago”." },
  held_method: { title: "RETIDA — meio de pagamento não aceito", action: "Cobrança com meio fora dos que a loja recebe (cartão de crédito ou débito, saldo do Mercado Pago, Pix — ex.: pré-pago, Linha de Crédito; K8) ou retida antes de o meio entrar nessa lista (CP-07, detalhe held_sticky_method). Esta cobrança não paga o pedido e não há como aceitá-la aqui (não existe registro manual de pagamento). Confira no painel do Mercado Pago; se estiver aprovada, devolva por lá — sem a devolução, o dinheiro fica retido. Se estiver pendente ou em análise, confira de novo depois com “Verificar no Mercado Pago”." },
  held_conflict: { title: "RETIDA — id já ligado a outro pagamento", action: "Conflito de identidade: revise antes de qualquer ação. Nada foi aplicado." },
};
