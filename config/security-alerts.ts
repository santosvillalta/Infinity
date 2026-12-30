/**
 * Alertas de segurança por e-mail ao dono (docs/05-seguranca/ALERTAS_SEGURANCA_EMAIL.md): janelas, limites e sinais.
 * Os limiares moram AQUI (fonte única); só o limite de estorno tem override opcional na tabela `settings`.
 */
export const ALERT_KINDS = ["login_failures", "new_device", "refunds", "payment_anomaly", "role_change", "company_change", "mfa", "ops_failure"] as const;
export type AlertKind = (typeof ALERT_KINDS)[number];

export const alertConfig = {
  /** só olha a auditoria dos últimos N minutos (sem aviso anterior): o histórico antigo não dispara depois de um deploy */
  lookbackMinutes: 120,
  /** quantos eventos o e-mail LISTA (o resto entra só na contagem) */
  maxListed: 10,
  /** teto de linhas de auditoria lidas por varredura (enxurrada) */
  maxRows: 5000,
  /** alerta de dinheiro: de quantas ocorrências (as mais recentes) o e-mail descobre o pedido; o resto entra só na contagem */
  maxOrderLookups: 200,
  /** no máximo 1 e-mail por tipo por janela; o seguinte cobre tudo desde o anterior */
  windowMinutes: { login_failures: 30, new_device: 5, refunds: 30, payment_anomaly: 15, role_change: 5, company_change: 5, mfa: 5, ops_failure: 60 } satisfies Record<AlertKind, number>,
  login: { perAccount: 5, total: 10, spanMinutes: 15 },
  refunds: { limitCents: 100_000, burstCount: 3, burstMinutes: 60 },
  /** destino: o campo PRÓPRIO dos alertas e, vazio/inválido, o e-mail de avisos de venda (PR #64); limite de estorno opcional */
  settings: { alertsEmail: "notifications.alerts_email", ownerEmail: "notifications.owner_email", refundLimit: "alerts.refund_limit_cents" },
  /** dados da Empresa cuja mudança alerta (chave da tabela `settings`) */
  // M-5 da revisão do #70: nome da loja, razão social e CNPJ também (o nome vai no cabeçalho de TODO e-mail: vetor do R-121 por outro campo)
  companyKeys: ["store.whatsapp_number", "store.email", "store.address", "store.pickup_address", "store.origin_zip", "notifications.owner_email", "notifications.alerts_email", "store.name", "store.legal_name", "store.cnpj"],
  /** os dois campos que decidem PARA ONDE vão os alertas (a troca avisa o destino efetivo ANTERIOR, mesmo vindo do campo vazio) */
  destinationKeys: ["notifications.alerts_email", "notifications.owner_email"],
  /** sinais de "atenção no dinheiro" (ação da auditoria) */
  paymentActions: ["payment.webhook.amount_mismatch", "checkout_session.failed_but_charged", "checkout_charge.orphan", "checkout_session.create.unknown", "refund.provider_amount_divergence",
    // M-4 da revisão do #70 (todas já auditadas pelo sistema): divergência na conferência, conta/ambiente inesperado, estorno sem liquidação, disputa, cobrança retida
    "payment.attach.amount_mismatch", "checkout_session.env_mismatch", "payment.refunded.without_settlement", "checkout_charge.dispute_open", "checkout_charge.held", "payment.refund_effects_held",
    // R-23 completo (ALERTAS_SEGURANCA_EMAIL.md §9): estorno recusado pelo provedor, com resultado desconhecido ou recusado na conferência
    "refund.failed", "refund.unknown", "refund.reconciled.failed"],
  paymentExceptionPrefix: "payment.exception.opened.",
  loginActions: ["auth.login.failed", "auth.login.rate_limited"],
  newDeviceAction: "auth.login.new_device",
  /** 2FA do painel (B1 do Arquiteto): erros de código até bloquear, código de recuperação usado, redefinição por administrador e de emergência */
  mfaActions: ["auth.mfa.locked", "auth.mfa.recovery_used", "auth.mfa.reset", "auth.mfa.reset_breakglass",
    // M-6 da revisão do #70 (gravados pelo 2FA do painel, #69/#72): ativado/trocado, códigos de recuperação refeitos, sessão revogada na reautenticação, todas as sessões encerradas
    "auth.mfa.enabled", "auth.mfa.changed", "auth.mfa.recovery_regenerated", "auth.stepup.session_revoked", "auth.sessions.revoked_all"],
  /** código do 2FA errado na entrada (senha certa): sozinho só alerta a partir de N erros na janela — um engano é normal */
  secondFactorFailedAction: "auth.login.second_factor_failed",
  secondFactorFailedMin: 2,
  refundAction: "refund.requested",
  roleActions: ["user.roles.changed", "user.created", "user.password.reset", "user.deactivated", "user.activated"],
  settingAction: "setting.updated",
  /**
   * R-23 completo (§9): OPERAÇÃO — o que já é auditado (e-mail ao cliente que não saiu, Mercado Pago recusando criar o pagamento, backup)
   * e os sinais `ops.*` (`src/modules/ops/ops-signals.ts`: 5xx, job com erro, webhook, token do Melhor Envio), com a contagem em `after.count`
   */
  opsActions: ["email.failed", "notification.expired", "checkout_session.create.failed", "backup.offsite.failed", "backup.retention.failed"],
  opsPrefix: "ops.",
  /** webhook recusado por assinatura só alerta a partir de N na janela (soma das contagens): um robô isolado não acorda o dono */
  webhookRejectedMin: 3,
} as const;

/** template da fila de avisos de cada tipo (`notification_deliveries.template`) */
export const alertTemplate = (k: AlertKind) => `alert_${k}` as const;
export const ALERT_TEMPLATES = ALERT_KINDS.map(alertTemplate);
export const kindOfTemplate = (t: string): AlertKind | null => ALERT_KINDS.find((k) => alertTemplate(k) === t) ?? null;
