import { NextResponse, type NextRequest } from "next/server";
import { env } from "@config/env";
import { customerAccount } from "@config/customer-account";
import { privacyAccount } from "@config/privacy-account";
import { isAllowedOrigin } from "@/lib/same-origin";
import { downloadMyData } from "@/modules/privacy/privacy-account.service";

export const dynamic = "force-dynamic";

const NO_STORE = { "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" };
const back = (q: string) => NextResponse.redirect(new URL(`${privacyAccount.paths.page}?${q}`, env.NEXT_PUBLIC_SITE_URL), { status: 303, headers: NO_STORE });

/**
 * "Baixar meus dados" (LGPD, PR-L3 — R-08 §15.2). Só POST, com Origin do próprio site (SEC-01) e a sessão do cookie. O arquivo é o do
 * `ops:privacy-export`; a auditoria é gravada ANTES dele (o serviço). Sem sessão, origem estranha ou no limite do dia: volta para a página.
 */
export async function POST(req: NextRequest) {
  if (!isAllowedOrigin(req.headers.get("origin"))) return new NextResponse(null, { status: 403, headers: NO_STORE });
  const form = await req.formData().catch(() => null);
  const format = form?.get("formato") === "json" ? "json" : "txt";
  // auditoria que falhou (ou banco fora) → nenhum arquivo e nenhum 500: volta para a página com o aviso
  const r = await downloadMyData(req.cookies.get(customerAccount.session.cookie)?.value, format)
    .catch((e) => { console.warn(`[privacidade] falha ao gerar o arquivo: ${(e as Error)?.name ?? "erro"}`); return null; });
  if (!r) return back("baixar=erro");
  if (!r.ok) return r.reason === "limited" ? back("baixar=limite") : NextResponse.redirect(new URL(`/entrar?voltar=${encodeURIComponent(privacyAccount.paths.page)}`, env.NEXT_PUBLIC_SITE_URL), { status: 303, headers: NO_STORE });
  return new NextResponse(r.body, { status: 200, headers: { ...NO_STORE, "Content-Type": r.contentType, "Content-Disposition": `attachment; filename="${r.filename}"` } });
}
