/**
 * RANKING EXPLICÁVEL (24B.2.5) — puro: recebe a consulta normalizada, o vocabulário casado e os candidatos que o banco
 * trouxe, e devolve score + MOTIVOS por produto. Níveis de peso bem separados (config/search.ts): um sinal fraco
 * (fuzzy, termo relacionado) nunca passa um forte (código exato, vocabulário aprovado).
 * Nunca usa custo, margem, tarifa ou popularidade. Produto ≠ oferta: um resultado por PRODUTO (a oferta só vira dica).
 */
import { SEARCH } from "@config/search";
import { canonicalCode, modelTokens, pitchOfToken, searchText, tokenize, wordSimilarity, type NormalizedQuery } from "./normalize";

const W = SEARCH.weights;

export type Candidate = {
  id: string; sku: string; gtin: string | null; name: string;
  categoryId: string | null; categoryName: string | null; brandName: string | null;
  /** atributos públicos úteis à busca (sem estoque, custo ou preço) */
  pitch: number | null; ambiente: string | null;
  /** tensão cadastrada (atributo `tensao`, V) — opcional: ausente = desconhecida */
  tensao?: number | null;
  /** identificadores RESOLVIDOS de product_aliases (SKU antigo, título de anúncio); offerId quando o código é de um pack */
  identifiers: { alias: string; offerId: string | null }[];
};

export type VocabKind = "synonym" | "commercial_name" | "technical_name" | "english_name" | "typo" | "model_variant" | "abbreviation" | "related_term";
export type VocabMatch = {
  /** termo do vocabulário casado (normalizado) + destino */
  term: string; kind: VocabKind;
  target: { type: "product"; id: string } | { type: "category"; id: string } | { type: "term"; term: string };
};

export type Reason = { code: string; weight: number; detail?: string };
export type RankedHit = { productId: string; score: number; reasons: Reason[]; offerId: string | null };

/** Plural simples do português: "placas receptoras" ≈ "placa receptora"; "pixels" ≈ "pixel". */
export const stem = (t: string) => (t.length > 4 && /[rzl]es$/.test(t) ? t.slice(0, -2) : t.length > 3 && t.endsWith("s") && !/\d/.test(t) ? t.slice(0, -1) : t);
const stems = (s: string) => tokenize(s).map(stem);
const covers = (have: Set<string>, want: string[]) => want.length > 0 && want.every((t) => have.has(t));

/** Variantes da consulta: a original + substituições por termos do vocabulário (sinônimo/tradução/erro comum). */
export function queryVariants(q: NormalizedQuery, vocab: VocabMatch[]): { tokens: string[]; via: VocabMatch | null }[] {
  const out: { tokens: string[]; via: VocabMatch | null }[] = [{ tokens: q.tokens, via: null }];
  for (const v of vocab) {
    if (v.target.type !== "term" || v.kind === "related_term") continue;
    const replaced = ` ${q.normalized} `.replace(` ${v.term} `, ` ${searchText(v.target.term)} `).trim();
    if (replaced !== q.normalized) out.push({ tokens: tokenize(replaced), via: v });
  }
  return out;
}

/**
 * INTENÇÃO POR ATRIBUTO EXPLÍCITO (hardening 24B.2.5). Só quando a consulta diz o valor de forma inequívoca E o atributo
 * existe no cadastro: ambiente (indoor/outdoor, inclusive via sinônimo aprovado interno/externo), tensão ("5v", "12 v"),
 * marca real citada (placeholder não conta). Pitch já é tratado à parte (q.pitch). Consulta com os dois valores
 * ("indoor outdoor") ou sem valor → nenhuma intenção. Nada disso é filtro de texto: só atributo estruturado.
 */
const AMBIENTES = ["indoor", "outdoor"] as const;
export function attributeIntents(q: NormalizedQuery, variants: { tokens: string[] }[], cands: Candidate[]) {
  const amb = new Set(variants.flatMap((v) => v.tokens.filter((t): t is (typeof AMBIENTES)[number] => (AMBIENTES as readonly string[]).includes(t))));
  const v = /(?:^| )(\d{1,3}(?:\.\d)?) ?v(?= |$)/.exec(q.normalized);
  const qs = new Set(q.tokens.map(stem));
  const brands = [...new Set(cands.map((c) => c.brandName).filter((b): b is string => !!b))].filter((b) => covers(qs, stems(searchText(b))));
  return { ambiente: amb.size === 1 ? [...amb][0] : null, tensao: v ? Number(v[1]) : null, brand: brands.length === 1 ? searchText(brands[0]) : null };
}

/** Conflito COMPROVADO: a consulta pede um valor e o produto tem OUTRO valor conhecido. Desconhecido nunca é conflito. */
export function attributeConflict(c: Candidate, i: ReturnType<typeof attributeIntents>): string | null {
  if (i.ambiente && c.ambiente) { const known = tokenize(searchText(c.ambiente)); if (known.some((t) => (AMBIENTES as readonly string[]).includes(t)) && !known.includes(i.ambiente)) return `ambiente:${known.join("/")}≠${i.ambiente}`; }
  if (i.tensao != null && c.tensao != null && c.tensao !== i.tensao) return `tensao:${c.tensao}≠${i.tensao}`;
  if (i.brand && c.brandName && searchText(c.brandName) !== i.brand) return `marca:${searchText(c.brandName)}≠${i.brand}`;
  return null;
}

export function rankCandidates(q: NormalizedQuery, cands: Candidate[], vocab: VocabMatch[]): RankedHit[] {
  const variants = queryVariants(q, vocab);
  const intents = attributeIntents(q, variants, cands);
  const strong = vocab.filter((v) => v.kind !== "related_term");
  const related = vocab.filter((v) => v.kind === "related_term");
  const hits: RankedHit[] = [];

  for (const c of cands) {
    const reasons: Reason[] = [];
    const add = (code: string, weight: number, detail?: string) => { if (weight > 0) reasons.push({ code, weight: Math.round(weight), ...(detail ? { detail } : {}) }); };
    const name = searchText(c.name); const cat = searchText(c.categoryName); const brand = searchText(c.brandName);
    const nameSet = new Set(stems(name)); const catStems = stems(cat); const brandStems = stems(brand);
    const attrWords = [c.ambiente ? searchText(c.ambiente) : "", c.pitch != null ? `p${c.pitch}` : ""].join(" ");
    const all = new Set([...nameSet, ...catStems, ...brandStems, ...stems(attrWords), ...c.identifiers.flatMap((i) => stems(searchText(i.alias)))]);
    let offerId: string | null = null;

    // 1. códigos (SKU, GTIN, modelo no nome/SKU, identificadores antigos) — só para consulta com cara de código
    if (q.codeLike) {
      const models = new Set([canonicalCode(c.sku), ...modelTokens(c.sku), ...modelTokens(c.name)]);
      const idCodes = c.identifiers.map((i) => ({ code: canonicalCode(i.alias), offerId: i.offerId }));
      const idExact = idCodes.find((i) => i.code === q.code);
      if (models.has(q.code) || c.gtin === q.code || idExact) {
        add("code_exact", W.codeExact, idExact && !models.has(q.code) ? "identificador" : "sku/modelo");
        offerId = idExact?.offerId ?? null;
      } else if (q.code.length >= 4 && ([...models].some((m) => m.startsWith(q.code)) || idCodes.some((i) => i.code.startsWith(q.code)))) {
        add("model_prefix", W.modelPrefix);
      }
    }
    // 2. vocabulário aprovado → produto / categoria
    const toProduct = strong.find((v) => v.target.type === "product" && v.target.id === c.id);
    if (toProduct) add("alias_exact", W.aliasExact, `${toProduct.kind}:${toProduct.term}`);
    const toCategory = strong.find((v) => v.target.type === "category" && v.target.id === c.categoryId);
    // 3. identificador textual idêntico (ex.: título de anúncio cadastrado como alias)
    if (!q.codeLike && c.identifiers.some((i) => searchText(i.alias) === q.normalized)) add("identifier_exact", W.identifierExact);

    // 4. nome / categoria / marca / atributos — melhor entre as variantes da consulta
    let best = { nameExact: false, nameAll: false, category: false, coverage: 0, via: null as VocabMatch | null };
    for (const v of variants) {
      const vs = v.tokens.map(stem);
      const norm = v.tokens.join(" ");
      const nameExact = norm === name;
      const nameAll = covers(nameSet, vs);
      const category = !!cat && (norm === cat || covers(new Set(catStems), vs) || (covers(new Set(vs), catStems) && catStems.length > 0));
      const coverage = vs.length ? vs.filter((t) => all.has(t)).length / vs.length : 0;
      const score = (nameExact ? 4 : 0) + (nameAll ? 2 : 0) + (category ? 1 : 0) + coverage;
      const bestScore = (best.nameExact ? 4 : 0) + (best.nameAll ? 2 : 0) + (best.category ? 1 : 0) + best.coverage;
      if (score > bestScore) best = { nameExact, nameAll, category, coverage, via: v.via };
    }
    const via = best.via ? `via ${best.via.kind}:${best.via.term}` : undefined;
    if (best.nameExact) add("name_exact", W.nameExact, via);
    else if (best.nameAll) add("name_all_tokens", W.nameAllTokens, via);
    if (toCategory) add("category_alias", W.categoryMatch, `${toCategory.kind}:${toCategory.term}`);
    else if (best.category) add("category_match", W.categoryMatch, via);
    if (q.pitch != null && (c.pitch === q.pitch || nameSet.has(`p${q.pitch}`))) add("pitch_match", W.pitchMatch, `p${q.pitch}`);
    if (brandStems.length && covers(new Set(q.tokens.map(stem)), brandStems)) add("brand_match", W.brandMatch);
    const amb = c.ambiente ? searchText(c.ambiente) : null;
    if (amb && variants.some((v) => v.tokens.includes(amb))) add("attribute_match", W.attributeMatch, `ambiente:${amb}`);
    if (best.coverage > 0 && !best.nameAll) add("token_coverage", W.tokenCoverage * best.coverage, `${Math.round(best.coverage * 100)}%`);

    // 5. identificador parecido e fuzzy — só texto (código não é "corrigido" em silêncio), só com tamanho mínimo
    if (!q.codeLike && q.normalized.length >= SEARCH.fuzzy.minLength && !best.nameAll && !reasons.some((r) => r.code === "identifier_exact")) {
      const limiar = q.normalized.length <= SEARCH.fuzzy.shortMaxLength ? SEARCH.fuzzy.shortThreshold : SEARCH.fuzzy.threshold;
      const idSim = Math.max(0, ...c.identifiers.map((i) => wordSimilarity(q.normalized, searchText(i.alias))));
      if (idSim >= limiar) add("alias_partial", W.aliasPartial * idSim, idSim.toFixed(2));
      // cada termo precisa existir ou ter um parecido no texto do produto; a média decide
      const text = `${name} ${cat} ${brand}`;
      const sims = q.tokens.map((t) => (all.has(stem(t)) ? 1 : pitchOfToken(t) != null ? 0 : wordSimilarity(t, text)));
      const worst = Math.min(...sims); const mean = sims.reduce((a, b) => a + b, 0) / sims.length;
      if (sims.some((s) => s < 1) && worst >= limiar && mean >= limiar) add("fuzzy_name", W.fuzzyName * mean, mean.toFixed(2));
    }
    // 6. termo relacionado: aproxima, nunca iguala
    if (related.some((v) => (v.target.type === "product" && v.target.id === c.id) || (v.target.type === "category" && v.target.id === c.categoryId))) add("related_term", W.relatedTerm);

    // precisão técnica: pitch pedido explicitamente e o produto tem OUTRO pitch conhecido → fora (P3.9 nunca traz P2.9)
    const knownPitch = c.pitch ?? [...nameSet].map(pitchOfToken).find((v) => v != null) ?? null;
    const codeHit = reasons.some((r) => r.code === "code_exact" || r.code === "model_prefix");
    if (q.pitch != null && knownPitch != null && knownPitch !== q.pitch && !codeHit) continue;
    // mesma regra para ambiente/tensão/marca: EXCLUIR (não só penalizar) — um produto tecnicamente incompatível não deve
    // aparecer como opção; o recall fica preservado porque valor desconhecido nunca exclui e código exato sempre vence.
    if (!codeHit && attributeConflict(c, intents)) continue;

    const score = reasons.reduce((a, r) => a + r.weight, 0);
    if (score >= SEARCH.minScore) hits.push({ productId: c.id, score, reasons, offerId });
  }

  // consulta de código com acerto de código: só os acertos de código (precisão — "MRV208" não traz "parecidos")
  if (q.codeLike && hits.some((h) => h.reasons.some((r) => r.code === "code_exact" || r.code === "model_prefix"))) {
    return sortHits(hits.filter((h) => h.reasons.some((r) => r.code === "code_exact" || r.code === "model_prefix")));
  }
  return sortHits(hits);
}

const sortHits = (h: RankedHit[]) => h.sort((a, b) => b.score - a.score || a.productId.localeCompare(b.productId));

/** Motivos em texto curto, para teste/depuração interna (NUNCA vai para a loja). */
export const explain = (h: RankedHit) => `${h.score}: ${h.reasons.map((r) => `${r.code}${r.detail ? `(${r.detail})` : ""}+${r.weight}`).join(" + ")}`;
