/**
 * GUARDRAILS DA IA (Etapa 23D.3C) — só o servidor lê.
 * Orçamento conta TENTATIVAS de chamada ao provedor (sucesso ou falha), nunca reaproveitamento do cache.
 */
export const AI_GUARDRAILS = {
  /** chamadas ao provedor por dia (fuso de São Paulo), somando todos os usuários */
  maxCallsPerDay: 200,
  /** chamadas ao provedor por mês (calendário, fuso de São Paulo), somando todos os usuários */
  maxCallsPerMonth: 3000,
  /** tempo máximo de uma chamada ao provedor (ms); o serviço também corta, mesmo se o adapter não respeitar */
  providerTimeoutMs: 25_000,
  /** chamadas ao provedor por usuário por dia */
  maxCallsPerUserPerDay: 40,
  /** tokens máximos de saída por chamada */
  maxOutputTokens: 1500,
  /** circuit breaker: falhas SEGUIDAS do provedor que abrem o circuito e quanto tempo ele fica aberto */
  breakerFailureThreshold: 3,
  breakerCooldownMs: 10 * 60_000,
};

/**
 * INFINITY AI R1 — consulta e análise (somente leitura). Valores FINITOS e conservadores; o orçamento diário/mensal e por
 * usuário é o MESMO de `AI_GUARDRAILS` (compartilhado com a interpretação de insights — não há orçamento paralelo).
 * Cada pergunta consome no máximo `maxProviderCallsPerQuestion` unidades desse orçamento (uma por chamada ao provedor).
 */
export const AI_CHAT = {
  /** tamanho máximo da pergunta (caracteres) */
  maxQuestionChars: 500,
  /** chamadas ao provedor por pergunta: 1 plano (escolha das ferramentas) + 1 resposta. Sem laços. */
  maxProviderCallsPerQuestion: 2,
  /** ferramentas de leitura executadas por pergunta */
  maxToolCallsPerQuestion: 4,
  /** linhas por resultado de ferramenta (listas); o total real é sempre informado, nunca truncado em silêncio */
  maxRowsPerTool: 20,
  /** tamanho máximo do contexto enviado na chamada de resposta (bytes de JSON) */
  maxContextBytes: 16_000,
  /** tokens de saída: plano e resposta */
  maxOutputTokensPlan: 600,
  maxOutputTokensAnswer: 1200,
  /** tempo total de uma pergunta (ms), somando plano, ferramentas e resposta */
  totalTimeoutMs: 45_000,
  /** tempo máximo de cada ferramenta de leitura (ms) */
  toolTimeoutMs: 8_000,
  /** perguntas por usuário por hora (contadas no banco — vale para várias instâncias) */
  maxQuestionsPerUserPerHour: 12,
  /**
   * HISTÓRICO (decisão do dono do projeto): cada interação expira 7 DIAS após a criação (calculado no servidor, nunca
   * renovado por abrir/recarregar). O job `purge-ai-history` apaga o vencido; as telas só mostram o não vencido.
   */
  resultTtlHours: 7 * 24,
  /** contexto de follow-up enviado ao PLANO: últimas N interações da MESMA conversa, limitado em bytes (nunca os 7 dias) */
  maxHistoryTurns: 4,
  maxHistoryBytes: 3_000,
  /** conversas listadas na tela */
  maxConversationsListed: 30,
  /** interações exibidas por conversa */
  maxMessagesPerConversation: 60,
  /** consulta "em andamento" mais velha que isto é considerada abandonada (processo caiu) */
  staleInProgressMs: 2 * 60_000,
};

/**
 * INFINITY AI — Bloco 1: PROPOSTAS (prévia validada pelo servidor; NENHUMA execução). Decisões do dono do projeto:
 * validade de 15 min (relógio do servidor, nunca renovada) e retenção de 30 dias das propostas terminais. Esta retenção
 * vale só para propostas SEM efeito comercial; a de evidências de execução (Bloco 2) precisa de decisão própria.
 * Preparar usa a MESMA chamada de plano da consulta (orçamento compartilhado de `AI_GUARDRAILS`); não há chamada extra.
 */
export const AI_PROPOSALS = {
  /** validade da proposta após o preparo */
  ttlMs: 15 * 60_000,
  /** propostas terminais (expiradas/canceladas) são APAGADAS este tempo depois do encerramento */
  retentionDays: 30,
  /** propostas aguardando (não vencidas) por usuário */
  maxActivePerUser: 5,
  /** SKUs por proposta de promoção */
  maxPromotionSkus: 20,
  /** entrada de estoque: quantidade máxima por proposta */
  maxStockEntry: 100_000,
  /** motivo da entrada de estoque */
  reasonMin: 3, reasonMax: 120,
  /** expiração/expurgo pelo job: linhas por rodada */
  jobBatch: 500,
  /** tamanho máximo (bytes de JSON) — o banco repete com CHECK */
  maxBytes: { preview: 32_768, observed: 16_384, targets: 8_192, params: 4_096, issues: 8_192 },
};

/**
 * INFINITY AI — EXECUÇÃO CONFIRMADA (AI-05..AI-07). Executar NÃO chama a IA (determinístico sobre a proposta gravada) e
 * por isso não consome orçamento. Travas existem só dentro da transação curta do efeito (nunca durante IA, espera humana
 * ou chamada externa). Decisões do dono: permissão `ai.execute.<domínio>`; evidência de execução sem expurgo; teto de 30%
 * de desconto por proposta; cancelar pedido só como proposta.
 */
export const AI_ACTIONS = {
  /** autoridade de execução (lease): maior que o tempo máximo da transação do efeito */
  leaseMs: 120_000,
  /** transação do efeito: espera por trava e duração máxima */
  lockTimeout: "5s",
  statementTimeout: "20s",
  txTimeoutMs: 30_000,
  /** reconciliação (job `reconcile-ai-proposals`): propostas por rodada */
  reconcileBatch: 100,
  /** promoção/preço pelo assistente: desconto máximo por proposta (%) — abaixo do teto da central (90%) */
  maxDiscountPercent: 30,
};

/**
 * INFINITY AI — AGENTE PROATIVO (AI-09). Alertas DETERMINÍSTICOS (sem chamar a IA), só no painel. Limites explícitos
 * para que "queda" e "espera" não sejam ruído: com pouca base (menos pedidos que o mínimo), não há alerta de tendência.
 */
export const AI_PROACTIVE = {
  /** janela das comparações de tendência (dias): últimos N × N anteriores */
  compareDays: 7,
  /** queda de faturamento que vira alerta (fração: 0,5 = metade do período anterior) */
  salesDropRatio: 0.5,
  /** queda de margem de contribuição que vira alerta (pontos percentuais) */
  marginDropPp: 5,
  /** base mínima no período anterior para falar de tendência */
  minOrdersForTrend: 5,
  /** orçamento novo/em análise há mais que isto (dias) é "cliente esperando" */
  quoteWaitingDays: 2,
};
