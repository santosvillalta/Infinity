import type { MetadataRoute } from "next";
import { buildRobots } from "@/modules/seo/seo.service";

/** Lido em tempo de execução: trocar o domínio (A6) não exige novo build para o robots refletir. */
export const dynamic = "force-dynamic";

export default function robots(): MetadataRoute.Robots {
  const r = buildRobots();
  return { rules: r.rules, ...(r.sitemap ? { sitemap: r.sitemap } : {}), ...(r.host ? { host: r.host } : {}) };
}
