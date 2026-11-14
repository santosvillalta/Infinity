import { NextResponse } from "next/server";
import { optOutReviewInvites } from "@/modules/product-feedback/review-invites.service";
import { publicBaseUrl } from "@/modules/notifications/email-layout";

export const dynamic = "force-dynamic";
const TOKEN = /^[A-Za-z0-9._-]{1,200}$/;

/**
 * 1 clique do próprio programa de e-mail (RFC 8058 — `List-Unsubscribe` + `List-Unsubscribe-Post: List-Unsubscribe=One-Click`, r230 M-1). SÓ o POST descadastra;
 * o corpo precisa ser o do padrão. A assinatura do token é conferida pelo serviço (adulterado → 404, nada gravado). Sem sessão, sem cookie.
 */
export async function POST(req: Request, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  if (!TOKEN.test(token)) return new NextResponse(null, { status: 404 });
  if (Number(req.headers.get("content-length") ?? 0) > 1024) return new NextResponse(null, { status: 413 });
  const body = await req.text().catch(() => "");
  if (!body.includes("List-Unsubscribe=One-Click")) return new NextResponse(null, { status: 400 });
  return new NextResponse(null, { status: (await optOutReviewInvites(token)) ? 200 : 404 });
}

/** GET (alguém colou o endereço no navegador, ou um scanner abriu): NUNCA descadastra — leva para a página de confirmação. */
export async function GET(_req: Request, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const base = publicBaseUrl();
  if (!TOKEN.test(token) || !base) return new NextResponse(null, { status: 404 });
  return NextResponse.redirect(`${base}/avaliar/nao-quero/${token}`, 307);
}
