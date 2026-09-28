/** Máquina de estados do pedido. O enum vem do Prisma (fonte única — R3); aqui só as transições. */
import { OrderStatus } from "@/generated/prisma/enums";

export const orderTransitions: Record<OrderStatus, readonly OrderStatus[]> = {
  awaiting_payment: ["paid", "cancelled"],
  paid: ["preparing", "cancelled", "refunded"],
  preparing: ["shipped", "cancelled", "refunded"],
  shipped: ["delivered", "refunded"],
  delivered: ["refunded"],
  cancelled: [],
  refunded: [],
};

export function canTransition(from: OrderStatus, to: OrderStatus): boolean {
  return orderTransitions[from].includes(to);
}

/** Status em que o estoque já foi baixado (venda consumada); cancelar/estornar a partir daqui devolve estoque. */
export const stockConsumedStatuses: readonly OrderStatus[] = ["paid", "preparing", "shipped", "delivered"];
