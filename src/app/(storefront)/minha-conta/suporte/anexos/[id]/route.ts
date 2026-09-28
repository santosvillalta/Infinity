import { currentCustomer } from "@/lib/customer-session";
import { privateFile, privateNotFound } from "@/lib/private-file-response";
import { readCustomerAttachment } from "@/modules/support/support.service";

export const dynamic = "force-dynamic";

/**
 * Anexo do PRÓPRIO atendimento (Etapa 26). Sem sessão / de outra conta / inexistente → 404 genérico.
 * Imagem inline (CSP sandbox); PDF SEMPRE como download (nunca renderizado pelo navegador dentro do site).
 */
export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const me = await currentCustomer();
  if (!me) return privateNotFound();
  const a = await readCustomerAttachment(me.id, (await params).id);
  if (!a) return privateNotFound();
  return privateFile(a.body, a.contentType, a.contentType.startsWith("image/") ? { inline: true } : { filename: a.fileName });
}
