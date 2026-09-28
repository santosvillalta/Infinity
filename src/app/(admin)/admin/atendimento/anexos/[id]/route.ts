import { currentUser } from "@/lib/auth";
import { ForbiddenError } from "@/modules/auth/rbac";
import { privateFile, privateNotFound } from "@/lib/private-file-response";
import { readStaffAttachment } from "@/modules/support/support.service";

export const dynamic = "force-dynamic";

/** Painel (middleware + `support.read` no service): anexo do atendimento. Sem URL pública; PDF sempre como download. */
export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const user = await currentUser();
  if (!user) return privateNotFound();
  try {
    const a = await readStaffAttachment(user, (await params).id);
    if (!a) return privateNotFound();
    return privateFile(a.body, a.contentType, a.contentType.startsWith("image/") ? { inline: true } : { filename: a.fileName });
  } catch (e) {
    if (e instanceof ForbiddenError) return privateNotFound();
    throw e;
  }
}
