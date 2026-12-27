/** Regras do "Antes e depois" da Manutenção (R-228). Fora do componente de cliente para a página (servidor) poder usar. */
export const CASES_PHONE = 4;     // celular: 2 colunas × 2 linhas
export const CASES_DESKTOP = 8;   // computador: 4 colunas × 2 linhas
export const CASES_STEP = 8;      // cada "Ver mais consertos" mostra mais 8

/**
 * A seção só aparece a partir do 2º conserto publicado: com 1, ele já é a capa da abertura (`heroShown`).
 * Se esse 1 não tem antes e depois (sem capa na abertura), a seção aparece para ele não sumir da página.
 * Os exemplos de desenvolvimento (`demo`) sempre aparecem, para ver o desenho.
 */
export const showBeforeAfter = (count: number, demo: boolean, heroShown = true) => demo || count >= 2 || (count === 1 && !heroShown);
