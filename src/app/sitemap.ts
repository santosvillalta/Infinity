import type { MetadataRoute } from "next";
import { buildSitemap } from "@/modules/seo/seo.service";

/**
 * Gerado sob demanda (Etapa 21): se fosse pré-renderizado, o build congelaria o conteúdo do banco daquele
 * momento — e um build de CI/Docker sem acesso ao banco falharia.
 */
export const dynamic = "force-dynamic";

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  return buildSitemap();
}
