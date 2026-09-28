"use server";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { runAdminAction } from "@/lib/admin-action";
import { fromDecimal } from "@/lib/money";
import { changeOrderStatus, registerShipment, cancelOrder, refundOrder, setInternalNote } from "@/modules/orders/orders.service";
import type { OrderStatus } from "@/generated/prisma/enums";

const done = (id: string, r: { error?: string }) => { revalidatePath(`/admin/pedidos/${id}`); revalidatePath("/admin/pedidos"); redirect(`/admin/pedidos/${id}${r.error ? `?erro=${encodeURIComponent(r.error)}` : "?ok=1"}`); };

export async function changeStatusAction(fd: FormData) {
  const id = String(fd.get("orderId"));
  done(id, await runAdminAction(async (u) => { await changeOrderStatus(u, id, String(fd.get("status")) as OrderStatus); }));
}
export async function shipmentAction(fd: FormData) {
  const id = String(fd.get("orderId"));
  done(id, await runAdminAction(async (u) => {
    const cost = String(fd.get("costCents") ?? "").trim();
    await registerShipment(u, id, { provider: fd.get("provider"), serviceName: fd.get("serviceName"), trackingCode: fd.get("trackingCode") || null, costCents: cost ? fromDecimal(cost) : null,
      markShipped: fd.get("markShipped") === "on", trackingProvider: fd.get("trackingProvider") ? String(fd.get("trackingProvider")) : null });
  }));
}
export async function cancelAction(fd: FormData) {
  const id = String(fd.get("orderId"));
  done(id, await runAdminAction(async (u) => { await cancelOrder(u, id, String(fd.get("reason") ?? "cancelado pelo administrador")); }));
}
export async function refundAction(fd: FormData) {
  const id = String(fd.get("orderId"));
  done(id, await runAdminAction(async (u) => {
    const partial = String(fd.get("amount") ?? "").trim();
    const r = await refundOrder(u, id, partial ? fromDecimal(partial) : undefined, fd.get("k") ? String(fd.get("k")) : undefined);   // chave do formulário: clique duplo = 1 estorno
    if (r.status === "failed") return { error: "O meio de pagamento recusou o estorno. Nada foi devolvido." };
    if (r.status === "manual_pending") return { error: "Sem gateway ativo: o estorno ficou PENDENTE (manual). Devolva pelo meio de pagamento e confirme no pós-venda do pedido." };
  }));
}
export async function noteAction(fd: FormData) {
  const id = String(fd.get("orderId"));
  done(id, await runAdminAction(async (u) => { await setInternalNote(u, id, String(fd.get("note") ?? "")); }));
}
