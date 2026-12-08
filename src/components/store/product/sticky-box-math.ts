/**
 * Cálculo puro do `top` da caixa de compra fixa (StickyBox). Sem DOM: as medidas entram como números e o teste unitário cobre os casos.
 *
 * Regra de ouro (Arq 46, defeito visto pelo dono no PCB-P29 em 06e5eabb): o topo da caixa NUNCA fica acima do fim do cabeçalho. Antes,
 * `top = min(headBottom, innerHeight - essencial - 16)` ficava NEGATIVO quando o trecho essencial (do topo da caixa até os botões de
 * compra) passava da altura útil da tela, e a 1ª linha do título sumia por cima do topo da janela. Agora, se o essencial não cabe nem
 * assim, a caixa NÃO gruda (devolve `null`): ela rola com a página e todos os botões continuam alcançáveis rolando.
 */
export type StickyInput = {
  /** fim do cabeçalho fixo + 16 px de respiro (só o respiro, se o cabeçalho não for fixo) */
  headBottom: number;
  innerHeight: number;
  /** do topo da caixa até o fim dos botões (ou da mensagem de erro) */
  essentialHeight: number;
  /** altura da caixa inteira */
  wholeHeight: number;
  /** teclado num item abaixo da tela (r218 M-2): cola pelo FIM da caixa inteira para o item aparecer */
  focusLow?: boolean;
};

/** respiro entre o fim da compra e o pé da tela */
export const FOOT_GAP = 16;
/** respiro abaixo do cabeçalho (já somado em `headBottom`) */
export const HEAD_GAP = 16;

/** o trecho essencial cabe entre o cabeçalho e o pé da tela? (a caixa pode encostar no cabeçalho; nunca passa por baixo dele) */
export function essentialFits({ headBottom, innerHeight, essentialHeight }: StickyInput): boolean {
  const headerBottom = headBottom - HEAD_GAP;
  return innerHeight - essentialHeight - FOOT_GAP >= headerBottom;
}

/**
 * `top` em px para a caixa grudar, ou `null` = não gruda (rola normal).
 * - Essencial cabe: gruda logo abaixo do cabeçalho (`headBottom`); se sobrar pouco, desce só o necessário para os botões ficarem na tela.
 * - Essencial não cabe: `null`. Nunca um `top` que corte o topo da caixa.
 * - Teclado em item baixo (`focusLow`) com o essencial cabendo: cola pelo fim da caixa inteira (comportamento do r218, temporário
 *   enquanto o foco estiver ali). Com o essencial NÃO cabendo, o navegador rola a página até o item focado, sem grudar.
 */
export function stickyTop(i: StickyInput): number | null {
  if (!essentialFits(i)) return null;
  const byEssential = Math.min(i.headBottom, i.innerHeight - i.essentialHeight - FOOT_GAP);
  if (!i.focusLow) return Math.round(byEssential);
  return Math.round(Math.min(i.headBottom, i.innerHeight - i.wholeHeight - FOOT_GAP));
}

/**
 * Opção B (decisão do dono, 07/12/2026; ajuste "botões sempre visíveis", Coord 12): quando o essencial NÃO cabe (`stickyTop` = null), a
 * caixa inteira rola normal e, ASSIM QUE os botões "Comprar agora"/"Adicionar" dela deixam de aparecer inteiros por cima (o topo de um
 * deles passa para baixo do cabeçalho), aparece a versão COMPACTA (nome, preço, escolha atual e os dois botões), colada logo abaixo do cabeçalho. A parte de baixo da caixa inteira
 * (estoque, orçamento, frete…) continua aparecendo embaixo dela, mas ela não tem botões de compra: nunca há dois pares de botões na tela.
 * `buttonsTop`: topo do botão mais alto da caixa inteira na tela; `headerBottom`: fim do cabeçalho fixo (0 se não for fixo).
 * (Antes dos botões chegarem à tela — rolagem no início da página, botões abaixo da dobra — a compacta não aparece: ainda não foram vistos.)
 */
export const compactShown = (tight: boolean, buttonsTop: number, headerBottom: number): boolean => tight && buttonsTop < headerBottom;

/** altura INICIAL reservada para a compacta (px), usada até ela informar a real: o slot e o espaço no fim da coluna passam a ter a altura medida (ela mede ~168 px vazia e cresce com "Adicionado"/erro) */
export const COMPACT_RESERVE = 176;

/** modo da caixa: inteira grudada (cabe), ou inteira solta + compacta (não cabe) */
export type BoxMode = { mode: "inteira"; top: number } | { mode: "compacta" };
export function boxMode(i: StickyInput, isTabletUp: boolean): BoxMode | null {
  if (!isTabletUp) return null;                               // celular: nada muda (a barra fixa de baixo é outra)
  const t = stickyTop(i);
  return t === null ? { mode: "compacta" } : { mode: "inteira", top: t };
}
