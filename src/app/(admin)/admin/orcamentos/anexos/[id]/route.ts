import { currentUser } from "@/lib/auth";
import { ForbiddenError } from "@/modules/auth/rbac";
import { NotFoundError } from "@/lib/errors";
import { readQuoteAttachment } from "@/modules/quotes/maintenance.service";

export const dynamic = "force-dynamic";

/** Foto de solicitação de manutenção — SÓ painel, com permissão de orçamentos (middleware + service).
 *  Sem URL pública: o arquivo vive no armazenamento privado. Servido como imagem, sem sniffing e em sandbox. */
export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const user = await currentUser();
  if (!user) return new Response("Not found", { status: 404 });
  try {
    const { data, contentType } = await readQuoteAttachment(user, (await params).id);
    return new Response(new Uint8Array(data), { headers: {
      "Content-Type": contentType, "X-Content-Type-Options": "nosniff", "Content-Disposition": "inline",
      "Content-Security-Policy": "default-src 'none'; img-src 'self'; sandbox", "Cache-Control": "private, no-store, max-age=0",
    } });
  } catch (e) {
    if (e instanceof NotFoundError || e instanceof ForbiddenError) return new Response("Not found", { status: 404 });
    throw e;
  }
}
