/** R-232: os avisos do que ficou de fora (textos aprovados pelo dono, 29/12). Os números vêm do endereço: só inteiro de 1 a 999. */
const count = (v: string | string[] | undefined) => (typeof v === "string" && /^[1-9]\d{0,2}$/.test(v) ? Number(v) : 0);

/** No carrinho, depois de "Colocar no meu carrinho". */
export function leftOutTexts(params: Record<string, string | string[] | undefined>): string[] {
  const gone = count(params.indisponiveis), full = count(params["sem-lugar"]);
  return [
    ...(gone ? [gone === 1 ? "1 produto não entrou no carrinho, porque ficou indisponível." : `${gone} produtos não entraram no carrinho, porque ficaram indisponíveis.`] : []),
    ...(full ? [full === 1 ? "O carrinho chegou ao limite de itens, e 1 produto não entrou." : `O carrinho chegou ao limite de itens, e ${full} produtos não entraram.`] : []),
  ];
}

/** Na tela de montar, ao duplicar um link que tem produto fora da loja. */
export const notCopiedText = (n: number) => (n === 1 ? "1 produto saiu da loja e não foi copiado." : `${n} produtos saíram da loja e não foram copiados.`);
