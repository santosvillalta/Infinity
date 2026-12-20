import { NextResponse, type NextRequest } from "next/server";
import { env } from "@config/env";
import { partnersConfig } from "@config/partners";
import { partnerForLink } from "@/modules/partners/partners.service";
import { encodePartnerCookie, partnerCookieOptions } from "@/modules/partners/partner-cookie";
import { safePartnerDest } from "@/modules/partners/partner-link";

export const dynamic = "force-dynamic";

/**
 * Link de parceiro (docs/03-funcionalidades/LINK_PARCEIRO.md §3): `/parceiro/rgbtech[?para=/p/...]`. Parceiro ativo → grava o cookie do
 * clique (só apelido + validade, assinado) e leva à home ou ao caminho interno pedido. Apelido inválido, inexistente ou parceiro pausado →
 * leva ao mesmo destino sem cookie e sem erro (e um cookie de outro parceiro que já existia fica como está). Nunca indexado, nunca em cache.
 */
export async function GET(req: NextRequest, { params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const dest = safePartnerDest(req.nextUrl.searchParams.get("para"));
  // destino no domínio PÚBLICO configurado (atrás do proxy o host da requisição pode ser o interno)
  const base = (env.NEXT_PUBLIC_SITE_URL || req.nextUrl.origin).replace(/\/$/, "");
  const res = NextResponse.redirect(new URL(dest, `${base}/`), 307);
  res.headers.set("Cache-Control", "no-store");
  res.headers.set("X-Robots-Tag", "noindex, nofollow");
  const p = await partnerForLink(slug).catch(() => null);
  if (p) {
    const c = encodePartnerCookie(p.slug, p.cookieDays);
    res.cookies.set(partnersConfig.cookieName, c.value, partnerCookieOptions(c.maxAge));
  }
  return res;
}
