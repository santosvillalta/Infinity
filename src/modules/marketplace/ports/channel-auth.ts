/**
 * Porta de AUTORIZAÇÃO de canal de venda (OAuth 2.0) — separada da leitura de propósito (docs/03-funcionalidades/MERCADO_LIVRE_INTEGRACAO.md
 * §6.4). Nenhum método aqui escreve no canal: só troca código por token, renova e diz de quem é a conta.
 * Os tokens nunca saem do servidor: nem para a tela, nem para log, auditoria ou mensagem de erro.
 */
export type ChannelTokens = {
  accessToken: string; refreshToken: string | null;
  /** ISO; null = desconhecido (tratado como vencido na hora de usar) */
  expiresAt: string | null;
  /** id da conta no canal, vindo da resposta do token (evita chamar `/users/me` a cada página — §5.4) */
  userId?: string | null;
};

/** Quem é a conta autorizada (sem segredo). `isTestUser`: conta de TESTE do ML (proibida em produção — §4.8). */
export type ExternalAccountInfo = { id: string; nickname: string | null; siteId: string | null; isTestUser: boolean };

export interface ChannelAuth {
  isConfigured(): boolean;
  /** URL do site do canal onde o dono clica "Permitir": `state` + PKCE S256 */
  buildAuthorizeUrl(i: { state: string; codeChallenge: string; redirectUri: string }): string;
  /** troca o `code` (uso único) pelo token, com o `code_verifier` do PKCE; parâmetros no CORPO, nunca na URL */
  exchangeCode(i: { code: string; codeVerifier: string; redirectUri: string }): Promise<ChannelTokens>;
  /** renova; refresh de USO ÚNICO no ML (cada renovação devolve outro) — só chamar sob a trava do `ChannelTokenStore` */
  refresh(refreshToken: string): Promise<ChannelTokens>;
  whoAmI(accessToken: string): Promise<ExternalAccountInfo>;
}

/**
 * Guarda dos tokens (implementada no módulo, com banco e cifra). `withRefreshLock` serializa a renovação ENTRE PROCESSOS (painel e
 * worker — R-158): dentro dela, `current` é relido sob a trava e `save` grava ANTES de o token novo ser usado.
 */
export interface ChannelTokenStore {
  load(): Promise<ChannelTokens | null>;
  withRefreshLock<T>(fn: (current: ChannelTokens | null, save: (t: ChannelTokens) => Promise<void>) => Promise<T>): Promise<T>;
  /** a renovação foi recusada de vez (`invalid_grant`): o painel mostra "Reconectar" — nunca um laço de tentativas */
  markReconnectRequired?(reason: string): Promise<void>;
}

/** Balde de taxa compartilhado (§5.4): consome UMA ficha antes de cada chamada HTTP; sem ficha ⇒ `ChannelError("rate_limited")`. */
export interface RateGate { take(): Promise<void> }
