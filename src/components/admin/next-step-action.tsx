import { ButtonLink } from "@/components/admin/ui";
import { nextStepLinkLabel, type NextStep } from "@/modules/orders/next-step";

/**
 * Topo do pedido no painel: a PRÓXIMA AÇÃO. Com permissão de mudar o pedido e uma seção de destino, um link que só LEVA à
 * seção (nada é executado; o nome acessível diz isso — revisão do PR #54, BAIXA-3); senão, só o texto. Pedido encerrado sem
 * pendência (`null`): nada.
 */
export function NextStepAction({ step, canWrite }: { step: NextStep | null; canWrite: boolean }) {
  if (!step) return null;
  if (step.target && canWrite) {
    return <ButtonLink href={`#${step.target}`} size="sm" data-next-step={step.target} aria-label={nextStepLinkLabel({ label: step.label, target: step.target })}>{step.label}</ButtonLink>;
  }
  return <p className="text-sm" data-next-step="info"><span className="text-ad-muted">Próxima ação:</span> <span className="font-medium">{step.label}</span></p>;
}
