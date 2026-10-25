/**
 * TRABALHOS (portfólio de manutenção) — limites e textos fixos. Desenho e decisões do dono (D-1 a D-12):
 * docs/03-funcionalidades/TRABALHOS_E_MANUTENCAO.md. Os CHECKs da migration `20261029090000_portfolio` repetem os tetos de
 * tamanho e duração (2ª barreira); quem mudar um número aqui muda lá também, com migration nova.
 */
const MB = 1024 * 1024;

/** Objeto mutável só para os testes trocarem o teto total (ex.: `totalMaxBytes`); o código nunca altera. */
export const portfolioLimits = {
  photoMaxBytes: 8 * MB,
  videoMaxBytes: 20 * MB,
  videoMaxMs: 60_000,
  posterMaxBytes: 2 * MB,
  maxPhotosPerCase: 10,
  maxVideosPerCase: 4,
  /** soma de TODOS os arquivos (fotos, vídeos e capas) de todos os trabalhos — disco do servidor e backup R-04 (D-6) */
  totalMaxBytes: 1024 * MB,
  /** corpo do envio: 1 vídeo + capa + folga do multipart; abaixo dos 30 MB do nginx (scripts/deploy/05-proxy.sh) */
  requestMaxBytes: 24 * MB,
  /** envios por pessoa do painel (instância única — ver lib/rate-limit) */
  uploadRate: { max: 60, windowMs: 10 * 60_000 },
  text: { panelType: 80, problem: 300, solution: 600, alt: 160 },
};

export const PORTFOLIO_KINDS = ["repair", "preventive"] as const;
export type PortfolioKindCode = (typeof PORTFOLIO_KINDS)[number];
export const PORTFOLIO_KIND_LABEL: Record<PortfolioKindCode, string> = { repair: "Reparo avulso", preventive: "Manutenção preventiva" };
export const PORTFOLIO_KIND_SHORT: Record<PortfolioKindCode, string> = { repair: "Reparo", preventive: "Preventiva" };
export const PORTFOLIO_PHASES = ["before", "after"] as const;
export type PortfolioPhaseCode = (typeof PORTFOLIO_PHASES)[number];
export const PORTFOLIO_PHASE_LABEL: Record<PortfolioPhaseCode, string> = { before: "Antes", after: "Depois" };

/** Sugestões do campo "Tipo de painel" (texto livre; só ajuda a escrever igual). */
export const PANEL_TYPE_SUGGESTIONS = ["Painel indoor", "Painel outdoor", "Painel de fachada", "Totem", "Painel de palco / locação", "Letreiro"];
