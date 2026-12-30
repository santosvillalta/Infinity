/**
 * ATENDIMENTO (Etapa 26) — categorias, estados, rótulos e limites num lugar só.
 * Comunicação NÃO controla o domínio: nenhum estado daqui cancela pedido, estorna, autoriza devolução ou muda orçamento.
 * Sem SLA, sem "atrasado", sem prioridade inferida do texto: só fatos (quem está esperando, desde quando).
 */

import { brand } from "@config/brand-text";

/**
 * Assuntos. Fonte ÚNICA: o suporte contextual do pedido (24B.3, `afterSalesConfig.supportTopics`) e o analytics
 * (`support_topic_selected`) derivam daqui. `orderContext` = aparece na ajuda do pedido; `needsOrder` = pede o pedido.
 */
export const SUPPORT_CATEGORIES = [
  { code: "payment", label: "Pagamento", orderContext: true, needsOrder: false },
  { code: "delivery", label: "Entrega", orderContext: true, needsOrder: false },
  { code: "product", label: "Produto", orderContext: true, needsOrder: false },
  { code: "documents", label: "Nota fiscal / documentos", orderContext: true, needsOrder: false },
  { code: "cancel", label: "Cancelamento", orderContext: true, needsOrder: true },
  { code: "return", label: "Devolução", orderContext: true, needsOrder: true },
  { code: "refund", label: "Reembolso", orderContext: true, needsOrder: true },
  { code: "maintenance", label: "Manutenção de painel", orderContext: false, needsOrder: false },
  { code: "other", label: "Outro assunto", orderContext: true, needsOrder: false },
] as const;
export type SupportCategory = (typeof SUPPORT_CATEGORIES)[number]["code"];
export const SUPPORT_CATEGORY_CODES = SUPPORT_CATEGORIES.map((c) => c.code) as unknown as readonly [SupportCategory, ...SupportCategory[]];
export const categoryLabel = (code: string) => SUPPORT_CATEGORIES.find((c) => c.code === code)?.label ?? "Outro assunto";

/** Estados (state machine simples). "Aberto" = waiting_staff | waiting_customer. Não existe "fechado" nem "atrasado". */
export const SUPPORT_STATUSES = ["waiting_staff", "waiting_customer", "resolved"] as const;
export type SupportStatus = (typeof SUPPORT_STATUSES)[number];
export const OPEN_SUPPORT: readonly SupportStatus[] = ["waiting_staff", "waiting_customer"];

/**
 * Transições MANUAIS da equipe. As automáticas são: cliente escreve → waiting_staff (resolvido = REABRE);
 * equipe responde → waiting_customer. Nota interna não muda estado.
 */
export const SUPPORT_TRANSITIONS: Record<SupportStatus, readonly SupportStatus[]> = {
  waiting_staff: ["waiting_customer", "resolved"],
  waiting_customer: ["waiting_staff", "resolved"],
  resolved: ["waiting_staff"],
};
export const canSupportTransition = (from: SupportStatus, to: SupportStatus) => SUPPORT_TRANSITIONS[from]?.includes(to) ?? false;

/**
 * Cliente lê (sem nome de funcionário, sem RBAC, sem nota interna). Situação sempre com texto, nunca só cor.
 * 26A.2: linguagem de CONVERSA assíncrona (nada de "tempo real", nada de prazo prometido).
 */
export const SUPPORT_STATUS_PUBLIC: Record<SupportStatus, { label: string; hint: string; tone: "neutral" | "info" | "success" }> = {
  waiting_staff: { label: `Aguardando resposta ${brand.of}`, hint: `Recebemos sua mensagem. A equipe ${brand.name} vai responder nesta conversa e avisar você por e-mail.`, tone: "neutral" },
  waiting_customer: { label: "Aguardando sua resposta", hint: "A equipe respondeu. Se ainda precisar de algo, responda nesta conversa.", tone: "info" },
  resolved: { label: "Resolvido", hint: "Este atendimento foi marcado como resolvido. Ainda precisa de ajuda? Responda para reabrir a conversa.", tone: "success" },
};

export const SUPPORT_STATUS_ADMIN: Record<SupportStatus, { label: string; tone: "warning" | "info" | "success" }> = {
  waiting_staff: { label: "Precisa responder", tone: "warning" },
  waiting_customer: { label: "Aguardando cliente", tone: "info" },
  resolved: { label: "Resolvido", tone: "success" },
};

/**
 * 26A.2 — TIPO da conversa (dimensão diferente do ASSUNTO: "Reclamação" + "Entrega"). Escolhido pelo cliente; entra na
 * prioridade com peso limitado. Casos anteriores à 26A ficam SEM tipo (NULL) — nada é inventado para o histórico.
 */
export const SUPPORT_INTENTS = [
  { code: "question", label: "Dúvida", hint: "Quero entender algo antes ou depois de comprar." },
  { code: "problem", label: "Problema", hint: "Algo não está funcionando como deveria." },
  { code: "complaint", label: "Reclamação", hint: "Não fiquei satisfeito com algo e quero registrar." },
] as const;
export type SupportIntent = (typeof SUPPORT_INTENTS)[number]["code"];
export const SUPPORT_INTENT_CODES = SUPPORT_INTENTS.map((i) => i.code) as unknown as readonly [SupportIntent, ...SupportIntent[]];
export const intentLabel = (code: string | null | undefined) => SUPPORT_INTENTS.find((i) => i.code === code)?.label ?? null;

/** Coluna LEGADA `priority` (Etapa 26: normal/alta manual). Mantida para rollback; a prioridade efetiva vem do motor. */
export const SUPPORT_PRIORITIES = ["normal", "high"] as const;
export type SupportPriority = (typeof SUPPORT_PRIORITIES)[number];

/**
 * 26A.2 — MOTOR DE PRIORIDADE (determinístico; sem LLM; NUNCA lê o texto da mensagem).
 * pontos = tipo + assunto + espera (tempo CORRIDO aguardando a equipe, desde `waiting_since`). Nível pelos pontos.
 * Tipo + assunto somam no máximo 3 → nenhuma conversa NASCE acima de "Atenção": subir mais exige tempo real de espera
 * (anti-abuso: escolher "Reclamação" não domina a fila). Aguardando cliente / resolvido: sem escalada.
 * Pesos e limites são OPERACIONAIS (não são SLA, não aparecem ao cliente). Horário comercial: NEEDS_REVIEW.
 */
export const SUPPORT_LEVELS = ["normal", "attention", "high", "urgent"] as const;
export type SupportLevel = (typeof SUPPORT_LEVELS)[number];
export const SUPPORT_LEVEL_UI: Record<SupportLevel, { label: string; tone: "neutral" | "info" | "warning" | "danger" }> = {
  normal: { label: "Normal", tone: "neutral" }, attention: { label: "Atenção", tone: "info" }, high: { label: "Alta", tone: "warning" }, urgent: { label: "Urgente", tone: "danger" },
};
export const supportPriority = {
  intentPoints: { question: 0, problem: 1, complaint: 2 } as Record<SupportIntent, number>,
  /** assuntos que envolvem dinheiro ou desfazer a compra pesam 1; demais 0 (proposta inicial — NEEDS_REVIEW do negócio) */
  categoryPoints: { payment: 1, cancel: 1, return: 1, refund: 1 } as Partial<Record<SupportCategory, number>>,
  /** cada limite ULTRAPASSADO de espera soma 1 ponto (horas corridas) */
  waitThresholdsHours: [4, 12, 24, 48, 72],
  /** pontos mínimos por nível (ordem crescente) */
  levelMinPoints: { normal: 0, attention: 2, high: 4, urgent: 6 } as Record<SupportLevel, number>,
  /** elevação manual: motivo curto obrigatório */
  escalationReason: { min: 5, max: 200 },
  /** fila "Precisa responder": ordenação calculada na aplicação sobre os abertos; acima disso, materializar (documentado) */
  maxOpenForInMemorySort: 5000,
} as const;

/** De onde o atendimento foi aberto (métrica futura: volume por contexto). */
/** "staff" = iniciada pela LOJA ("Falar com o cliente"); as outras, abertas pelo cliente. "product" = "Tire sua dúvida sobre este produto". */
export const SUPPORT_ORIGINS = ["account", "order", "return", "staff", "product"] as const;
export type SupportOrigin = (typeof SUPPORT_ORIGINS)[number];
/** Rótulo de "Aberta a partir de" no painel (origem sem rótulo = "Minha conta"). */
export const SUPPORT_ORIGIN_LABEL: Record<Exclude<SupportOrigin, "staff">, string> = { account: "Minha conta", order: "Pedido", return: "Devolução", product: "Página do produto" };

/**
 * "Tire sua dúvida sobre este produto" (docs/03-funcionalidades/PRODUTO_DUVIDAS_PERGUNTAS_AVALIACOES.md §3.1): assunto e tipo
 * FIXOS (do servidor, nunca do navegador); o produto vem do slug, resolvido só entre os publicados.
 */
export const PRODUCT_QUESTION = { category: "product", intent: "question", subjectPrefix: "Dúvida sobre ", subjectMax: 160 } as const;

export const supportConfig = {
  /** Texto de uma mensagem (texto simples; nada de HTML/Markdown renderizado). */
  messageMin: 2,
  messageMax: 4000,
  /** Nota interna da equipe. */
  noteMax: 2000,
  /** Anexos: conservador — imagens (conteúdo verificado, EXIF removido) e PDF (estrutura verificada). Sem vídeo. */
  attachments: {
    maxPerMessage: 4,
    maxPerCase: 20,
    maxBytes: 5 * 1024 * 1024,
    /** limite do corpo multipart ANTES de ler (≈ 4 × 5 MB + folga do texto) */
    maxRequestBytes: 22 * 1024 * 1024,
    /** extensões aceitas (conferidas contra o tipo detectado pelo conteúdo) */
    extensions: { "image/jpeg": ["jpg", "jpeg"], "image/png": ["png"], "image/webp": ["webp"], "application/pdf": ["pdf"] } as Record<string, string[]>,
    fileNameMax: 80,
  },
  /** Rate limits por cliente/usuário (memória, por processo — limitação conhecida de instância única). */
  rate: {
    createPerCustomer: { max: 5, windowMs: 60 * 60_000 },
    messagePerCustomer: { max: 30, windowMs: 10 * 60_000 },
    staffActionsPerUser: { max: 120, windowMs: 10 * 60_000 },
  },
  /** Thread: mensagens carregadas por página (evita carregar milhares). */
  threadPageSize: 100,
  /** Fila do painel. */
  queuePageSize: 25,
  /** Lista do cliente. */
  customerPageSize: 20,
  /** Pedidos oferecidos em "pedido relacionado" (os mais recentes; mais antigo = pelo atalho da página do pedido). */
  orderOptions: 50,
  /** Resumo da última mensagem na fila do painel (só equipe). */
  snippetMax: 90,
  /**
   * Retry de e-mail: tentativas e espera mínima entre elas. R-241 B-1: `sendLockMs` = quanto a linha fica "reservada" enquanto o
   * envio está em andamento (só se o envio falhar de verdade ela volta para `minDelayMs`; se o processo cair no meio, o aviso
   * atrasa até esse prazo, nunca some); `recordRetryMs` = esperas para repetir SÓ a gravação de "enviado" quando o e-mail já saiu —
   * UMA repetição curta (r288 B1: quem chamou, inclusive o cliente e o aviso do Mercado Pago, não fica preso; o resto é a reserva, a
   * chave do provedor e a fila); `workerBudgetMs` = teto de tempo da tarefa `retry-notifications` por rodada (a fila de tarefas roda uma
   * de cada vez: estourou, o resto fica para a próxima rodada e a expiração de reserva e a consulta de pagamentos não esperam).
   */
  /**
   * R-241 B-2 — avisos de PEDIDO PAGO (pagamento aprovado ao cliente, venda ao dono e ao parceiro): nascem junto com o pagamento e são
   * tentados até `maxAgeMs` (48 h, decisão do dono 29/12) com esperas crescentes (`delaysMs`, a última vale para as seguintes).
   * Passou do teto: não envia mais, fica visível (`failed`) e registra `notification.expired`. Os demais avisos seguem em `emailRetry`.
   */
  orderNoticeRetry: {
    maxAgeMs: 48 * 60 * 60_000, delaysMs: [5, 15, 60, 180, 360, 720, 1440].map((m) => m * 60_000) as readonly number[],
    /**
     * r291: o aviso NUNCA segura nem desfaz um pagamento. A gravação (depois do commit) tem espera curta pela trava (`lockTimeoutMs`) e pela
     * conexão livre (`enqueueMs`, total); a tentativa de envio na hora tem `deliverMs`. Estourou → a tarefa grava/envia depois.
     */
    afterCommit: { lockTimeoutMs: 1_000, enqueueMs: 2_000, deliverMs: 3_000 },
    /** quantos pedidos sem aviso a tarefa completa por rodada */
    sweepBatch: 25,
  },
  emailRetry: { maxAttempts: 4, minDelayMs: 5 * 60_000, batch: 25, sendLockMs: 60 * 60_000, recordRetryMs: [2_000] as readonly number[], workerBudgetMs: 30_000,
    /** r294 (r290 O3): teto de tempo do ENVIO ao provedor de e-mail (menor que `workerBudgetMs`). Estourou = falha de envio; a chave de idempotência do provedor evita a repetição se o e-mail tiver saído. */
    sendTimeoutMs: 12_000,
    /** r298 O1: o envio ao provedor leva no máximo o que RESTA do teto da rodada; restando menos que isto, o aviso fica para a rodada seguinte (não conta como falha). */
    minSendMs: 3_000 },
  /**
   * "Falar com o cliente" (conversa iniciada pela loja — docs/03-funcionalidades/FALAR_COM_O_CLIENTE.md §3): enquanto o cliente
   * não vê nem responde, no máximo um aviso por e-mail a cada `noticeGapHours` por conversa.
   */
  staffConversation: {
    noticeGapHours: 12,
    /**
     * M-3 da revisão do PR #62 ("golpe em nome da Infinity"): a equipe pode INICIAR contato, e o texto aparece numa página legítima.
     * Freios contados no BANCO (valem entre processos e reinícios), em 24 h corridas, além do limite em memória por pessoa:
     * conversas NOVAS por pessoa e da loja toda, e mensagens da equipe por conversa. Recusa = motivo na tela + auditoria
     * (`support.staff_conversation.limit_reached`). Valores para uma loja pequena; subir é decisão do dono.
     */
    limits: { newPerUserDay: 30, newGlobalDay: 100, staffMessagesPerCaseDay: 20 },
  },
} as const;
