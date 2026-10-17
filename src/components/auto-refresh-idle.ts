/**
 * Regra pura da atualização automática (revisão do PR #69, P-6): o `AutoRefresh` para depois de alguns minutos sem tecla, toque
 * ou clique, ABAIXO dos 30 min de sessão parada do painel — uma aba esquecida aberta na fila do Atendimento não mantém a sessão
 * viva (cada atualização passaria pelo servidor e contaria como uso). Volta a atualizar quando a pessoa interage.
 */
import { adminSecurity } from "@config/admin-security";

export const AUTO_REFRESH_STOP_MINUTES = adminSecurity.session.idleMinutes - 5;

/** Ainda pode atualizar sozinho? `lastInteractionMs` = última tecla/toque/clique na página. */
export const autoRefreshAllowed = (lastInteractionMs: number, nowMs: number, stopMinutes = AUTO_REFRESH_STOP_MINUTES) =>
  nowMs - lastInteractionMs < stopMinutes * 60_000;
