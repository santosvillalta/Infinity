import { storeBrand } from "./store";

/**
 * Formas do nome da marca em português, a partir de `config/store.ts › storeBrand` (fonte única do texto).
 * Marca feminina ("a") → "da/na/pela/à Infinity"; masculina ("o") → "do/no/pelo/ao Nome". Para a Infinity os valores são
 * EXATAMENTE os textos que já estavam escritos nas telas (um teste fixa isso). Puro: serve a servidor e a componentes de navegador.
 */
export type BrandArticle = "a" | "o";
export interface BrandForms {
  /** "Infinity" */ name: string;
  /** "a Infinity" */ the: string;
  /** "A Infinity" (começo de frase) */ The: string;
  /** "com a Infinity" */ with: string;
  /** "da Infinity" */ of: string;
  /** "na Infinity" */ in: string;
  /** "pela Infinity" */ by: string;
  /** "à Infinity" */ to: string;
  /** concorda com o nome: "sozinha" (marca feminina) / "sozinho" (masculina) — para frases como "A Infinity atualiza sozinha" */ alone: string;
}

export function brandForms(b: { shortName: string; article: BrandArticle }): BrandForms {
  const { shortName: n, article: a } = b;
  return { name: n, the: `${a} ${n}`, The: `${a.toUpperCase()} ${n}`, with: `com ${a} ${n}`, of: `d${a} ${n}`, in: `n${a} ${n}`, by: `pel${a} ${n}`, to: `${a === "a" ? "à" : "ao"} ${n}`, alone: a === "a" ? "sozinha" : "sozinho" };
}

/** Formas da marca desta loja. */
export const brand: BrandForms = brandForms(storeBrand);
/** Para nomes de arquivo baixados pelo cliente ("infinity" hoje). */
export const brandSlug: string = storeBrand.slug;
