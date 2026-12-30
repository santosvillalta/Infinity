/** Comparação das fotos de telas (usada por tests/e2e/telas-texto.spec.ts). Pura: sem navegador, testável. */
import { existsSync, readFileSync } from "node:fs";

export type Foto = Record<string, { text: string[]; html: string }>;

/** Lê a foto guardada. Falha se o arquivo não existir, estiver vazio, não for JSON ou não tiver nenhuma tela (comparar com "nada" passaria em silêncio). */
export function lerFoto(arquivo: string): Foto {
  if (!existsSync(arquivo)) throw new Error(`arquivo de comparação não existe: ${arquivo}`);
  const bruto = readFileSync(arquivo, "utf8").trim();
  if (!bruto) throw new Error(`arquivo de comparação vazio: ${arquivo}`);
  let foto: unknown;
  try { foto = JSON.parse(bruto); } catch { throw new Error(`arquivo de comparação não é JSON: ${arquivo}`); }
  if (!foto || typeof foto !== "object" || Array.isArray(foto) || Object.keys(foto).length === 0) throw new Error(`arquivo de comparação sem nenhuma tela: ${arquivo}`);
  return foto as Foto;
}

const contar = (linhas: string[]) => { const m = new Map<string, number>(); for (const l of linhas) m.set(l, (m.get(l) ?? 0) + 1); return m; };
const cortar = (l: string) => l.slice(0, 100);

/** Diferenças entre a foto de antes e a de agora: linha que sumiu ou apareceu (contando repetições), linha repetida a mais ou a menos, fora de ordem, e HTML diferente com texto igual. */
export function compararFotos(antes: Foto, agora: Foto, opts: { parcial?: boolean } = {}): string[] {
  const dif: string[] = [];
  for (const k of Object.keys(antes)) {
    const d = agora[k];
    if (!d) { if (!opts.parcial) dif.push(`${k}: tela não fotografada agora`); continue; }
    const a = contar(antes[k].text), b = contar(d.text);
    for (const [l, n] of a) { const m = b.get(l) ?? 0; if (m === 0) dif.push(`${k}: sumiu «${cortar(l)}»`); else if (m < n) dif.push(`${k}: «${cortar(l)}» aparecia ${n} vezes e agora ${m}`); }
    for (const [l, m] of b) { const n = a.get(l) ?? 0; if (n === 0) dif.push(`${k}: novo «${cortar(l)}»`); else if (m > n) dif.push(`${k}: «${cortar(l)}» aparecia ${n} vez(es) e agora ${m}`); }
    const igualTexto = antes[k].text.length === d.text.length && antes[k].text.every((l, i) => l === d.text[i]);
    if (!igualTexto && !dif.some((x) => x.startsWith(`${k}:`))) {
      const i = antes[k].text.findIndex((l, j) => l !== d.text[j]);
      dif.push(`${k}: mesmas linhas, ordem diferente (primeira diferença na linha ${i + 1}: «${cortar(antes[k].text[i])}» × «${cortar(d.text[i])}»)`);
    }
    if (igualTexto && antes[k].html !== d.html) dif.push(`${k}: texto igual, HTML diferente`);
  }
  return dif;
}
