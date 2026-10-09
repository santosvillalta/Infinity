/**
 * Defesas HTTP comuns das rotas do Infinity AI (R1). Consultar CONSOME orçamento, então toda chamada é protegida:
 *  1. Origin obrigatório e igual ao Host (mesmo padrão de /api/suporte) — sem Origin, Origin inválido ou de outro site → 403;
 *  2. corpo JSON (content-type) e tamanho declarado ≤ 4 KB — formulário cross-site "simples" não passa;
 *  3. usuário relido do BANCO (desativado / senha trocada / sem papel → 401/403) — o middleware é só a 1ª barreira.
 * Respostas sempre `no-store`; erros sem stack nem detalhe interno.
 */
import { currentUser } from "@/lib/auth";
import type { SessionUser } from "@/modules/auth/rbac";

export const json = (status: number, body: unknown) => Response.json(body, { status, headers: { "Cache-Control": "no-store, private", "X-Content-Type-Options": "nosniff" } });

export function sameOrigin(req: Request): boolean {
  const origin = req.headers.get("origin"); const host = req.headers.get("host") ?? new URL(req.url).host;
  let originHost: string | null = null;
  try { originHost = origin ? new URL(origin).host : null; } catch { /* inválida */ }
  return !!originHost && originHost === host;
}

export async function guardPost(req: Request): Promise<{ user: SessionUser; body: unknown } | Response> {
  if (!sameOrigin(req)) return json(403, { error: "Origem não permitida." });
  if (!(req.headers.get("content-type") ?? "").toLowerCase().startsWith("application/json")) return json(415, { error: "Formato inválido." });
  const declared = Number(req.headers.get("content-length") ?? "0");
  if (Number.isFinite(declared) && declared > 4096) return json(413, { error: "Pergunta grande demais." });
  const user = await currentUser();
  if (!user) return json(401, { error: "Sua sessão expirou. Entre novamente." });
  let text: string;
  try { text = await req.text(); } catch { return json(400, { error: "Não foi possível ler o envio." }); }
  if (text.length > 4096) return json(413, { error: "Pergunta grande demais." });
  try { return { user, body: JSON.parse(text) as unknown }; } catch { return json(400, { error: "Formato inválido." }); }
}
