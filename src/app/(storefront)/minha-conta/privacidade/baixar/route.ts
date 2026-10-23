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
 * "Baixar meus dados" (LGPD, PR-L3 — R-08 §15.2 e §15.9). Só POST, com Origin do próprio site (SEC-01), a sessão do cookie e o CÓDIGO do
 * e-mail (campo `codigo`). O arquivo é o DA CONTA (só o que a conta mostra); a auditoria é gravada ANTES dele (o serviço). Sem sessão, origem
 * estranha, código errado ou no limite do dia: volta para a página com o aviso.
 */
export async function POST(req: NextRequest) {
  if (!isAllowedOrigin(req.headers.get("origin"))) return new NextResponse(null, { status: 403, headers: NO_STORE });
  const form = await req.formData().catch(() => null);
  const format = form?.get("formato") === "json" ? "json" : "txt";
  // auditoria que falhou (ou banco fora) → nenhum arquivo e nenhum 500: volta para a página com o aviso
  const code = String(form?.get("codigo") ?? "").slice(0, 12);
  const r = await downloadMyData(req.cookies.get(customerAccount.session.cookie)?.value, format, code)
    .catch((e) => { console.warn(`[privacidade] falha ao gerar o arquivo: ${(e as Error)?.name ?? "erro"}`); return null; });
  if (!r) return back("baixar=erro");
  if (!r.ok && (r.reason === "code" || r.reason === "locked")) return back(r.reason === "locked" ? "baixar=bloqueado" : "baixar=codigo");
  if (!r.ok) return r.reason === "limited" ? back("baixar=limite") : NextResponse.redirect(new URL(`/entrar?voltar=${encodeURIComponent(privacyAccount.paths.page)}`, env.NEXT_PUBLIC_SITE_URL), { status: 303, headers: NO_STORE });
  return new NextResponse(r.body, { status: 200, headers: { ...NO_STORE, "Content-Type": r.contentType, "Content-Disposition": `attachment; filename="${r.filename}"` } });
}
