import { formatBRL } from "@/lib/money";
import { publicAvailabilityLabels } from "@config/labels";

export const AVAILABILITY_LABEL = publicAvailabilityLabels;

/** Preço já resolvido no servidor. Sem preço: "Sob consulta" (nunca zero). O card de listagem é o `ProductTile`. */
export function Price({ cents, regular, onSale, size = "md" }: { cents: number | null; regular?: number | null; onSale?: boolean; size?: "md" | "lg" }) {
  if (cents == null) return <span className="text-sm opacity-70">Sob consulta</span>;
  return (<span className={size === "lg" ? "text-2xl font-semibold" : "font-semibold"}>
    {onSale && regular != null && <span className="mr-2 text-sm font-normal line-through opacity-50">{formatBRL(regular)}</span>}{formatBRL(cents)}</span>);
}
