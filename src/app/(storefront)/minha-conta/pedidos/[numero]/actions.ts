"use server";
import { revalidatePath } from "next/cache";
import { ZodError } from "zod";
import { DomainError } from "@/lib/errors";
import { currentCustomer } from "@/lib/customer-session";
import { createAfterSalesRequest } from "@/modules/after-sales/after-sales.service";
import { afterSalesNextStep } from "@/modules/after-sales/after-sales-model";
import { analyticsContext } from "@/modules/analytics/session";
import { recordServerEvent } from "@/modules/analytics/collect";

export type AfterSalesState = { ok: true; existing: boolean; message?: string } | { ok: false; error: string };

/**
 * Solicitar cancelamento/devolução — Server Action (Origin checado pelo Next; cookie SameSite=Lax).
 * O cliente vem da SESSÃO; só tipo, motivo e texto curto vêm do formulário (o serviço recusa qualquer outro campo).
 */
export async function requestAfterSalesAction(input: { orderNumber: string; type: string; reason: string; details?: string }): Promise<AfterSalesState> {
  const me = await currentCustomer();
  if (!me) return { ok: false, error: "Sua sessão expirou. Entre novamente." };
  try {
    const r = await createAfterSalesRequest(me.id, input);
    if (r.status === "created") {
      try { await recordServerEvent(await analyticsContext({ create: false }), { type: "after_sales_submitted", meta: { type: String(input.type), reason: String(input.reason) } }); } catch { /* não bloqueia */ }
    }
    revalidatePath(`/minha-conta/pedidos/${input.orderNumber}`);
    // R-103: desistência com o pedido a caminho → o texto definido; demais casos, a mensagem de sempre (no componente)
    if (r.beforeDelivery) {
      const next = afterSalesNextStep("return", { whatsappUrl: null, email: null, supportUrl: "" }, false, true).next;
      return { ok: true, existing: r.status === "existing", message: r.status === "existing" ? `Você já tinha uma desistência registrada — ela continua valendo. ${next}` : `${next} A confirmação vai para o e-mail da compra.` };
    }
    return { ok: true, existing: r.status === "existing" };
  } catch (e) {
    if (e instanceof ZodError) return { ok: false, error: "Confira as opções escolhidas." };
    if (e instanceof DomainError) return { ok: false, error: e.message };
    console.error("[pós-venda] solicitação", (e as Error)?.name ?? "erro");     // sem dados do pedido/cliente no log
    return { ok: false, error: "Não foi possível registrar agora. Nada foi alterado — tente de novo em instantes." };
  }
}
