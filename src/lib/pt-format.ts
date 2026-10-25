/**
 * Lote L4 (docs/03-funcionalidades/UIUX_L4_NUMEROS_E_PLURAIS.md): número, plural e porcentagem em bom português — fonte única das
 * telas. Antes cada tela fazia o seu ("pedido(s)", "62.2%", "43000"). Só apresentação: nenhuma conta muda.
 */

/** Número inteiro com ponto de milhar: 43000 → "43.000". */
export const num = (n: number) => n.toLocaleString("pt-BR", { maximumFractionDigits: 0 });

/** "1 pedido", "0 pedidos", "2 pedidos" (em português, zero vai no plural). */
export const plural = (n: number, um: string, varios: string) => `${num(n)} ${n === 1 ? um : varios}`;

/** Fração → porcentagem com vírgula: 0.622 → "62,2%"; nulo → "—". */
export const pct = (r: number | null | undefined, digits = 1) => (r == null ? "—" : `${(r * 100).toFixed(digits).replace(".", ",")}%`);
