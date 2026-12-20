import { Badge } from "./ui";

/** Selo "veio do parceiro X" no painel (Arq 51). Com outro cupom no lugar, avisa que o desconto do pedido não foi o do parceiro. */
export function PartnerOrderBadge({ name, discount }: { name: string; discount: boolean }) {
  return <Badge tone="info" title={discount ? `Veio do link ${name}, com o desconto do parceiro` : `Veio do link ${name} (sem o desconto do parceiro: outro cupom no lugar)`}>
    Parceiro {name}{discount ? "" : " · sem desconto dele"}</Badge>;
}
