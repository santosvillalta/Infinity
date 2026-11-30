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

/**
 * TIPOS DE SERVIÇO — EDITÁVEIS NO PAINEL (tabela `portfolio_kinds`, Arquiteto 30, 06/11; pedido do dono: "deixa eu poder escrever novos
 * tipos ou modificar os existentes por nome"). Aqui ficam só as REGRAS e os TEXTOS; os tipos em si vêm do banco
 * (`portfolio-kinds.service.ts`). Os 4 iniciais (Reparo, Preventiva, Instalação, Outro serviço) nascem na migration
 * `20261106120000_portfolio_kinds`. `code` é estável (endereço do filtro e chave gravada no trabalho); o dono muda só o NOME.
 */
export type PortfolioKindCode = string;
/** limites do cadastro de tipos (o CHECK do banco repete o tamanho do nome e o formato do código) */
export const portfolioKindLimits = { nameMax: 40, codeMax: 40, maxKinds: 30 };
/**
 * Código do tipo que é o PADRÃO da coluna `portfolio_cases.kind` no banco (DEFAULT 'repair'): pode ser renomeado ou desativado, mas não
 * excluído — senão um cadastro que dependa do padrão (seed, script) quebraria na chave estrangeira (revisão r220 B-4).
 */
export const PORTFOLIO_DEFAULT_KIND = "repair";
/** formato do código do tipo (minúsculas, números e hífen) — o mesmo do CHECK */
export const PORTFOLIO_KIND_CODE_RE = /^[a-z0-9]+(-[a-z0-9]+)*$/;
/** Tipo como a tela recebe (o banco é a fonte; isto é só o formato). */
export type PortfolioKindView = { code: string; name: string; maintenance: boolean; active: boolean };

/**
 * Textos que mudam com o tipo (as colunas do banco continuam `problem`/`solution`). Dois jeitos, escolhidos por tipo com a opção
 * "É manutenção": manutenção fala em problema e solução (os trabalhos já publicados não mudam de texto); qualquer outro tipo — instalação
 * ou o que o dono criar — fala no que o cliente precisava e no que foi feito. `before`/`after` = dica de cada lado no painel.
 */
export type PortfolioKindText = { problem: string; solution: string; problemShort: string; solutionShort: string; before: string; after: string };
export const PORTFOLIO_TEXT: Record<"maintenance" | "service", PortfolioKindText> = {
  maintenance: { problem: "Problema encontrado", solution: "Solução aplicada", problemShort: "Problema", solutionShort: "Solução",
    before: "O painel como chegou ou antes da revisão.", after: "O painel consertado ou revisado, funcionando." },
  service: { problem: "O que o cliente precisava", solution: "O que foi feito", problemShort: "Necessidade", solutionShort: "O que foi feito",
    before: "Como estava antes do serviço (o local, a fachada, o painel).", after: "Como ficou depois do serviço." },
};
export const kindText = (k: { maintenance: boolean } | null | undefined): PortfolioKindText => PORTFOLIO_TEXT[k?.maintenance === false ? "service" : "maintenance"];

/**
 * Título e descrição de um trabalho para o Google (SEO.md §15). Conserto e manutenção levam o nome do serviço, que é o que as pessoas
 * buscam; instalação e outros tipos continuam "antes e depois" (não são conserto). Só texto que o dono escreveu no trabalho.
 */
export function portfolioCaseSeo(c: { panelType: string; problem: string; solution: string; kind: { code: string; name: string; maintenance: boolean } }) {
  if (c.kind.maintenance) {
    const service = c.kind.code === PORTFOLIO_DEFAULT_KIND ? "reparo de painel de LED" : "manutenção de painel de LED";
    return { title: `${c.panelType} — ${service}`, description: `${service.charAt(0).toUpperCase()}${service.slice(1)}: ${c.problem} ${c.solution}` };
  }
  const t = kindText(c.kind);
  return { title: `${c.panelType} — antes e depois`, description: `${c.kind.name}. ${t.problemShort}: ${c.problem} ${t.solutionShort}: ${c.solution}` };
}

/** Página pública `/trabalhos` (SEO pelo `pageMetadata`; título ABSOLUTO para não passar de 60 com o nome da loja). */
export const PORTFOLIO_PAGE = {
  title: "Trabalhos: instalação e manutenção de painéis de LED",
  absoluteTitle: true as boolean,
  description: "Antes e depois de painéis de LED instalados, consertados e revisados pela Infinity, de São Paulo, com fotos e vídeos de cada serviço.",
  heading: "Trabalhos da Infinity",
  lead: "Antes e depois de cada serviço: tipo de painel, o que o cliente precisava e o que foi feito.",
} as const;
export const PORTFOLIO_PHASES = ["before", "after"] as const;
export type PortfolioPhaseCode = (typeof PORTFOLIO_PHASES)[number];
export const PORTFOLIO_PHASE_LABEL: Record<PortfolioPhaseCode, string> = { before: "Antes", after: "Depois" };

/** Sugestões do campo "Tipo de painel" (texto livre; só ajuda a escrever igual). */
export const PANEL_TYPE_SUGGESTIONS = ["Painel indoor", "Painel outdoor", "Painel de fachada", "Totem", "Painel de palco / locação", "Letreiro"];
