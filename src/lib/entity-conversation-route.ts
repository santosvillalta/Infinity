import { ZodError } from "zod";
import { DomainError } from "@/lib/errors";

const json = (status: number, body: Record<string, unknown>) => Response.json(body, { status, headers: { "Cache-Control": "no-store" } });
/** só texto: mensagem (até 4.000 caracteres) + chave + número — nada de arquivo nesta rota */
const MAX_BODY = 64 * 1024;

/**
 * "Falar com o cliente" — resposta do cliente pela página do pedido ou da consulta do orçamento. Defesas, nesta ordem: mesma
 * origem (CSRF) → multipart pequeno, sem arquivo → serviço (acesso da página conferido de novo, `.strict()`, texto simples,
 * limite, idempotência). Nunca registra o texto, o e-mail ou o número em log.
 */
export async function entityReplyRoute(req: Request, run: (fields: Record<string, string>) => Promise<{ duplicate: boolean; reopened: boolean }>) {
  const origin = req.headers.get("origin"); const host = req.headers.get("host") ?? new URL(req.url).host;
  let originHost: string | null = null; try { originHost = origin ? new URL(origin).host : null; } catch { /* inválida */ }
  if (!originHost || originHost !== host) return json(403, { error: "Origem não permitida." });
  if (!(req.headers.get("content-type") ?? "").startsWith("multipart/form-data")) return json(415, { error: "Formato inválido." });
  const declared = Number(req.headers.get("content-length") ?? "NaN");
  if (!Number.isFinite(declared) || declared > MAX_BODY) return json(413, { error: "Mensagem grande demais." });
  let form: FormData;
  try { form = await req.formData(); } catch { return json(400, { error: "Não foi possível ler o envio." }); }
  const fields: Record<string, string> = {};
  for (const [k, v] of form.entries()) { if (typeof v !== "string") return json(400, { error: "Arquivo não é aceito por aqui." }); fields[k] = v; }
  try {
    return json(200, { ok: true, ...(await run(fields)) });
  } catch (e) {
    if (e instanceof ZodError) return json(400, { error: "Confira a mensagem: algo não foi aceito." });
    if (e instanceof DomainError) return json(e.code === "not_found" ? 404 : 400, { error: e.code === "not_found" ? "Não foi possível abrir esta conversa. Abra a página de novo pelo link do e-mail." : e.message });
    console.error("[conversa] resposta", (e as Error)?.name ?? "erro");
    return json(500, { error: "Não foi possível enviar agora. Sua resposta continua na tela — tente de novo em instantes." });
  }
}
