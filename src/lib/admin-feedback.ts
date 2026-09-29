/**
 * Retorno das ações do painel (Etapa 23B): mensagens específicas em vez de `?ok=1`.
 * A mensagem viaja na URL de retorno (sem estado no servidor) e é exibida por <PageFeedback>.
 * Só textos gerados pelo servidor entram aqui — erros de domínio já vêm em português, sem detalhe técnico.
 */
import { redirect } from "next/navigation";

/** `warning` (26C.3): resultado que NÃO é erro nem sucesso (ex.: estorno sem confirmação) — exibido como atenção. */
export function backWith(path: string, result: { error?: string }, okMessage: string, warning?: string): never {
  const url = new URL(path, "http://x");
  url.searchParams.delete("ok"); url.searchParams.delete("erro"); url.searchParams.delete("msg"); url.searchParams.delete("aviso");
  if (result.error) url.searchParams.set("erro", result.error.slice(0, 400));
  else if (warning) url.searchParams.set("aviso", warning.slice(0, 400));
  else url.searchParams.set("msg", okMessage.slice(0, 200));
  redirect(`${url.pathname}${url.search}`);
}
