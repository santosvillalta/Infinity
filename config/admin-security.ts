/**
 * SEGURANÇA DO PAINEL (B1 — R-02; docs/05-seguranca/R-02_2FA_PAINEL.md). Fonte única dos números da verificação em duas
 * etapas, da sessão do painel e da reautenticação. Mudar aqui muda o comportamento (os testes conferem os valores prometidos).
 */
export const adminSecurity = {
  /** papéis com 2FA OBRIGATÓRIO: sem 2FA ativo, a sessão sai sem permissões e leva à ativação (os outros podem ativar) */
  mfaRequiredRoles: ["admin"] as readonly string[],
  /** sessão guardada no servidor: vence parada ou pelo total, o que vier primeiro */
  session: { idleMinutes: 30, absoluteHours: 8, touchEverySeconds: 60, ticketSeconds: 120 },
  /** reautenticação: vale por alguns minutos na sessão; o campo fica obrigatório quando falta pouco para vencer */
  stepUp: { validMinutes: 5, requireFieldBelowSeconds: 90 },
  /** 2º passo do login (senha já conferida): prazo e tentativas do desafio */
  challenge: { minutes: 5, maxAttempts: 5 },
  /** ativação em andamento (QR mostrado, código ainda não confirmado) */
  enrollment: { pendingMinutes: 15 },
  /** bloqueio progressivo do 2º fator: a cada N erros seguidos, base × 2^(bloco−1), com teto */
  lock: { everyFailures: 5, baseMinutes: 15, maxHours: 24 },
  recovery: { count: 10 },
  device: { cookieDays: 365 },
  cookies: { challenge: "adm_2fa", device: "adm_device" },
} as const;
