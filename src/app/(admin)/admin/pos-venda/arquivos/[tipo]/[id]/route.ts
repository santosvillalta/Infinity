import { currentUser } from "@/lib/auth";
import { ForbiddenError } from "@/modules/auth/rbac";
import { privateFile, privateNotFound } from "@/lib/private-file-response";
import { readAttachment } from "@/modules/after-sales/attachments.service";
import { readReturnLabel } from "@/modules/returns/returns.service";

export const dynamic = "force-dynamic";

/** Painel (middleware + orders.read no service): foto do cliente ou etiqueta de devolução. Sem URL pública. */
export async function GET(_req: Request, { params }: { params: Promise<{ tipo: string; id: string }> }) {
  const user = await currentUser();
  if (!user) return privateNotFound();
  const { tipo, id } = await params;
  try {
    if (tipo === "foto") { const a = await readAttachment({ user }, id); return a ? privateFile(a.body, a.contentType, { inline: true }) : privateNotFound(); }
    if (tipo === "etiqueta") { const l = await readReturnLabel({ user }, id); return l ? privateFile(l.body, l.contentType, { filename: l.filename }) : privateNotFound(); }
    return privateNotFound();
  } catch (e) {
    if (e instanceof ForbiddenError) return privateNotFound();
    throw e;
  }
}
