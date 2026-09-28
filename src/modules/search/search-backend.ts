/**
 * FRONTEIRA DO BACKEND DE BUSCA (24B.2.5). A loja depende deste contrato, não do Postgres: trocar por outro motor
 * (Meilisearch, OpenSearch…) é escrever outro adapter com o mesmo contrato e rodar o golden set.
 * O backend só RECUPERA candidatos publicados e o vocabulário casado; quem ordena é `rank.ts` (igual para qualquer backend).
 */
import type { NormalizedQuery } from "./normalize";
import type { Candidate, VocabMatch } from "./rank";

export interface SearchBackend {
  readonly id: string;
  /** vocabulário ativo que casa com a consulta (termo inteiro ou trecho contíguo) */
  vocabulary(q: NormalizedQuery): Promise<VocabMatch[]>;
  /** candidatos PUBLICADOS com os campos de busca (nunca custo, estoque exato, preço) */
  candidates(q: NormalizedQuery, vocab: VocabMatch[], limit: number): Promise<Candidate[]>;
  /** palavras do catálogo público parecidas com um termo (para "você quis dizer") */
  similarWords(term: string, limit: number): Promise<{ word: string; similarity: number }[]>;
  /** modelos/códigos de produtos publicados parecidos com um código (para "você quis dizer" — nunca substitui) */
  similarCodes(code: string, limit: number): Promise<{ sku: string; name: string }[]>;
  /** categorias ativas COM produto publicado relacionadas à consulta (para "sem resultado" não ser beco sem saída) */
  relatedCategories(q: NormalizedQuery, vocab: VocabMatch[], limit: number): Promise<{ name: string; slug: string }[]>;
}
