/**
 * Quando o pedido ainda aceita preparar o envio — a condição dos quadros "Preço do envio" e "Dados para a etiqueta" (R-237), num lugar só.
 * PURA: quem chama lê os fatos (a página e a consulta de preço usam a mesma).
 */
export const SHIPMENT_STATUSES: readonly string[] = ["paid", "preparing", "shipped"];

export function canPrepareShipment(f: { status: string; pickup: boolean; cancelRequested: boolean; stockBlocked: boolean }): boolean {
  const hold = f.cancelRequested && !["shipped", "delivered"].includes(f.status);
  return SHIPMENT_STATUSES.includes(f.status) && !f.pickup && !hold && !f.stockBlocked;
}
