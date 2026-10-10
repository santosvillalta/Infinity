import { NextResponse } from "next/server";
import { SEARCH } from "@config/search";
import { createRateLimiter } from "@/lib/rate-limit";
import { trustedRequestIp } from "@/lib/request-ip";
import { suggest } from "@/modules/search/suggest.service";

export const dynamic = "force-dynamic";

// limite separado do "buscar": digitar gera várias requisições (com debounce); o teto só barra abuso
const limiter = createRateLimiter(SEARCH.rate.suggestPerIp);

/** Autocomplete público: só GET, só dados publicados; a consulta NÃO é registrada (nem em log, nem em analytics). */
export async function GET(req: Request) {
  const q = (new URL(req.url).searchParams.get("q") ?? "").slice(0, SEARCH.maxQueryLength);
  const headers = { "Cache-Control": "private, max-age=15", "X-Content-Type-Options": "nosniff" };
  const ip = await trustedRequestIp();   // R-33: só origem confiável; null = sem política (sem limite por IP)
  if (ip && !limiter.hit(`sugestoes:${ip}`).allowed) return NextResponse.json({ products: [], categories: [], terms: [], limited: true }, { status: 429, headers });
  try {
    return NextResponse.json(await suggest(q), { headers });
  } catch (e) {
    console.error("[busca] sugestões:", (e as Error)?.name ?? "erro");     // tipo do erro, nunca a consulta
    return NextResponse.json({ products: [], categories: [], terms: [] }, { headers });
  }
}
