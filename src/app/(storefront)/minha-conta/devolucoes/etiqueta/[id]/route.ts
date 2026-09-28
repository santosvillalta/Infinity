import { currentCustomer } from "@/lib/customer-session";
import { privateFile, privateNotFound } from "@/lib/private-file-response";
import { readReturnLabel } from "@/modules/returns/returns.service";
import { analyticsContext } from "@/modules/analytics/session";
import { recordServerEvent } from "@/modules/analytics/collect";

export const dynamic = "force-dynamic";

/** Etiqueta de devolução do PRÓPRIO cliente (armazenamento privado). Qualquer outro caso → 404 genérico. */
export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const me = await currentCustomer();
  if (!me) return privateNotFound();
  const l = await readReturnLabel({ customerId: me.id }, (await params).id);
  if (!l) return privateNotFound();
  try { await recordServerEvent(await analyticsContext({ create: false }), { type: "return_label_downloaded", meta: { format: l.contentType === "application/pdf" ? "pdf" : "png" } }); } catch { /* não bloqueia */ }
  return privateFile(l.body, l.contentType, { filename: l.filename });
}
