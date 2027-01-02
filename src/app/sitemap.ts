import type { MetadataRoute } from "next";
import { buildSitemap } from "@/modules/seo/seo.service";
import { warmSquareSweep } from "@/modules/photo-variants/square-warm";

/**
 * Gerado sob demanda (Etapa 21): se fosse pré-renderizado, o build congelaria o conteúdo do banco daquele
 * momento — e um build de CI/Docker sem acesso ao banco falharia.
 */
export const dynamic = "force-dynamic";

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const entries = await buildSitemap();
  // Foto quadrada do Google (Arq 43): o robô lê o mapa antes de buscar as imagens; esquenta a principal de cada produto em segundo plano (uma por vez, com pausa), sem esperar e sem poder falhar o mapa
  void warmSquareSweep(entries.map((e) => e.images?.[0])).catch(() => undefined);
  return entries;
}
