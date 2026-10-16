/**
 * Alertas de segurança por e-mail ao dono (docs/05-seguranca/ALERTAS_SEGURANCA_EMAIL.md): janelas, limites e sinais.
 * Os limiares moram AQUI (fonte única); só o limite de estorno tem override opcional na tabela `settings`.
 */
export const ALERT_KINDS = ["login_failures", "new_device", "refunds", "payment_anomaly", "role_change", "company_change", "mfa"] as const;
export type AlertKind = (typeof ALERT_KINDS)[number];

export const alertConfig = {
  /** só olha a auditoria dos últimos N minutos (sem aviso anterior): o histórico antigo não dispara depois de um deploy */
  lookbackMinutes: 120,
  /** quantos eventos o e-mail LISTA (o resto entra só na contagem) */
  maxListed: 10,
  /** teto de linhas de auditoria lidas por varredura (enxurrada) */
  maxRows: 5000,
  /** no máximo 1 e-mail por tipo por janela; o seguinte cobre tudo desde o anterior */
  windowMinutes: { login_failures: 30, new_device: 5, refunds: 30, payment_anomaly: 15, role_change: 5, company_change: 5, mfa: 5 } satisfies Record<AlertKind, number>,
  login: { perAccount: 5, total: 10, spanMinutes: 15 },
  refunds: { limitCents: 100_000, burstCount: 3, burstMinutes: 60 },
  /** destino: o campo PRÓPRIO dos alertas e, vazio/inválido, o e-mail de avisos de venda (PR #64); limite de estorno opcional */
  settings: { alertsEmail: "notifications.alerts_email", ownerEmail: "notifications.owner_email", refundLimit: "alerts.refund_limit_cents" },
  /** dados da Empresa cuja mudança alerta (chave da tabela `settings`) */
  companyKeys: ["store.whatsapp_number", "store.email", "store.address", "store.pickup_address", "store.origin_zip", "notifications.owner_email", "notifications.alerts_email"],
  /** sinais de "atenção no dinheiro" (ação da auditoria) */
  paymentActions: ["payment.webhook.amount_mismatch", "checkout_session.failed_but_charged", "checkout_charge.orphan", "checkout_session.create.unknown", "refund.provider_amount_divergence"],
  paymentExceptionPrefix: "payment.exception.opened.",
  loginActions: ["auth.login.failed", "auth.login.rate_limited"],
  newDeviceAction: "auth.login.new_device",
  /** 2FA do painel (B1 do Arquiteto): erros de código até bloquear, código de recuperação usado, redefinição por administrador e de emergência */
  mfaActions: ["auth.mfa.locked", "auth.mfa.recovery_used", "auth.mfa.reset", "auth.mfa.reset_breakglass"],
  refundAction: "refund.requested",
  roleActions: ["user.roles.changed", "user.created", "user.password.reset"],
  settingAction: "setting.updated",
} as const;

/** template da fila de avisos de cada tipo (`notification_deliveries.template`) */
export const alertTemplate = (k: AlertKind) => `alert_${k}` as const;
export const ALERT_TEMPLATES = ALERT_KINDS.map(alertTemplate);
export const kindOfTemplate = (t: string): AlertKind | null => ALERT_KINDS.find((k) => alertTemplate(k) === t) ?? null;
