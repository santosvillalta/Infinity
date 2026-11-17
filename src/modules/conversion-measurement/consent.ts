/**
 * CONSENTIMENTO DE COOKIES DE MARKETING (LGPD) — R-220, docs/03-funcionalidades/MEDICAO_ANUNCIOS_GOOGLE.md.
 * Um cookie próprio, sem identificador de pessoa: só guarda a escolha (`granted` = Aceitar, `denied` = Recusar). Qualquer outro valor
 * vale como "sem escolha", e sem escolha o padrão é NEGADO (nada do Google carrega). Funções puras (sem Next, sem banco): o layout, a
 * página do pedido e a ação da faixa leem por aqui. Separado de `infinity_stats` (estatística PRÓPRIA da loja, sem terceiros).
 */
export const CONSENT_COOKIE = "infinity_consent";
/** 6 meses: a loja volta a perguntar depois disso. */
export const CONSENT_MAX_AGE_SECONDS = 180 * 24 * 3600;
export type AdsConsent = "granted" | "denied";

export function parseAdsConsent(value: string | null | undefined): AdsConsent | null {
  return value === "granted" || value === "denied" ? value : null;
}

/**
 * - `consent`: o que vale para carregar (ou não) o Google — `granted` SÓ com escolha explícita;
 * - `explicit`: a pessoa escolheu no botão;
 * - `askUser`: mostrar a faixa. Quem manda Sec-GPC/DNT (pedido de privacidade do próprio navegador) sem escolha própria é tratado
 *   como "recusou" e não vê a faixa; só uma escolha explícita (rodapé › Preferências de cookies) liga.
 */
export function adsConsentState(cookieValue: string | null | undefined, browserOptOut: boolean): { consent: AdsConsent; explicit: boolean; askUser: boolean } {
  const choice = parseAdsConsent(cookieValue);
  if (choice) return { consent: choice, explicit: true, askUser: false };
  return { consent: "denied", explicit: false, askUser: !browserOptOut };
}
