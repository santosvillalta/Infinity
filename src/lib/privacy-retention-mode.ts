/**
 * LGPD, PR-L4 (M-3 da revisão do #102; docs/05-seguranca/R-08_L4_GUARDA_E_REGISTRO.md §10): a chave da limpeza automática.
 * `off` = o job não roda; `ensaio` (PADRÃO, também para qualquer valor desconhecido) = conta e audita, não muda nada; `on` = limpa de verdade.
 * Apagar é irreversível: só com `on` escrito. Módulo próprio: o job, o comando, o serviço e a prontidão leem daqui (sem ciclo de import).
 */
export type PrivacyRetentionMode = "off" | "ensaio" | "on";
export function privacyRetentionMode(v = process.env.PRIVACY_RETENTION): PrivacyRetentionMode {
  const x = String(v ?? "").trim().toLowerCase();
  return x === "on" ? "on" : x === "off" ? "off" : "ensaio";
}
