/**
 * SEGURANÇA DO PAINEL (B1 — R-02; docs/05-seguranca/R-02_2FA_PAINEL.md). Fonte única dos números da verificação em duas
 * etapas, da sessão do painel e da reautenticação. Mudar aqui muda o comportamento (os testes conferem os valores prometidos).
 */
export const adminSecurity = {
  /** sessão guardada no servidor: vence parada ou pelo total, o que vier primeiro */
  session: { idleMinutes: 30, absoluteHours: 8, touchEverySeconds: 60, ticketSeconds: 120 },
  /**
   * reautenticação: vale por alguns minutos na sessão; o campo fica obrigatório quando falta pouco para vencer. Erros contam POR
   * SESSÃO (não no bloqueio do login — revisão do #69, P-5): no `maxFailuresPerSession`º a sessão é encerrada.
   * 2FA OBRIGATÓRIO (revisão do #69, P-1): não há lista de papéis — vale para quem tem qualquer permissão de uma chave `stepUp`
   * de `config/admin-actions.ts` (`MFA_CRITICAL_PERMISSIONS`, em `admin-security-rules.ts`).
   */
  stepUp: { validMinutes: 5, requireFieldBelowSeconds: 90, maxFailuresPerSession: 5 },
  /** 2º passo do login (senha já conferida): prazo e tentativas do desafio */
  challenge: { minutes: 5, maxAttempts: 5 },
  /** ativação em andamento (QR mostrado, código ainda não confirmado) */
  enrollment: { pendingMinutes: 15 },
  /** bloqueio progressivo do 2º fator: a cada N erros seguidos, base × 2^(bloco−1), com teto */
  lock: { everyFailures: 5, baseMinutes: 15, maxHours: 24 },
  /**
   * códigos de recuperação (HMAC no banco; 3ª revisão do #69, R3-1/R3-2): sem teto por pessoa — o limite de palpites é o do desafio
   * (`challenge.maxAttempts`, e cada desafio pede a senha); erro de recuperação não soma no bloqueio do código do aplicativo
   */
  recovery: { count: 10 },
  device: { cookieDays: 365 },
  cookies: { challenge: "adm_2fa", device: "adm_device" },
} as const;
