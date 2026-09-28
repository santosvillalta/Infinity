import { currentCustomer } from "@/lib/customer-session";
import { privateFile, privateNotFound } from "@/lib/private-file-response";
import { readAttachment } from "@/modules/after-sales/attachments.service";

export const dynamic = "force-dynamic";

/** Foto que o PRÓPRIO cliente enviou (Etapa 25). Sem sessão / de outra pessoa / inexistente → 404 genérico. */
export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const me = await currentCustomer();
  if (!me) return privateNotFound();
  const a = await readAttachment({ customerId: me.id }, (await params).id);
  return a ? privateFile(a.body, a.contentType, { inline: true }) : privateNotFound();
}
