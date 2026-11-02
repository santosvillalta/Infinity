import { CheckCircle2, MessageCircle, Zap } from "lucide-react";
import type { PickupPanel } from "@/modules/pickup-express";
import type { StepUpView } from "@/modules/auth/step-up";
import { pickupExpressConfig as cfg, pickupWhenLabel } from "@config/pickup-express";
import { ImpactPanel } from "./impact-panel";
import { StepUpField } from "./step-up-field";
import { ConfirmButton } from "./confirm-button";
import { Alert, btn, btnGhost, input } from "./ui";

type Actions = { collect: (fd: FormData) => Promise<void>; reset: (fd: FormData) => Promise<void>; ready: (fd: FormData) => Promise<void> };

/**
 * Bloco "Entrega ao motorista" (plano §4.2, desenhos 4b/4c). O dono NUNCA vê o código do cliente: digita o que o motorista falou e o servidor confere. A regra toda está em
 * `collectPickup`; a tela só explica e esconde o botão quando o servidor recusaria.
 */
export function PickupHandoffPanel({ orderId, panel: p, canWrite, stepUp, customerWhatsapp, actions }: { orderId: string; panel: PickupPanel; canWrite: boolean; stepUp: StepUpView; customerWhatsapp: string | null; actions: Actions }) {
  const H = () => <input type="hidden" name="orderId" value={orderId} />;
  const open = p.orderStatus === "paid" || p.orderStatus === "preparing";
  return (<section aria-label="Entrega ao motorista" data-pickup-handoff className="mb-4 rounded-lg border border-amber-300 bg-amber-50/60 p-4 text-sm dark:border-amber-700 dark:bg-amber-950/30">
    <h2 className="flex items-center gap-2 text-base font-semibold"><Zap className="h-4 w-4 text-amber-600" aria-hidden />Entrega ao motorista</h2>
    {p.collected
      ? <p className="mt-2 flex items-start gap-2 font-medium text-green-800 dark:text-green-300" data-pickup-done><CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" aria-hidden /><span>Retirado em {pickupWhenLabel(p.collected.at)}, confirmado com o código{p.collected.by ? ` por ${p.collected.by}` : ""}. O cliente recebeu o comprovante por e-mail.</span></p>
      : !open ? <p className="mt-2 text-slate-600 dark:text-slate-300">Esta retirada só libera com o pagamento aprovado.</p>
      : p.blockedReason ? <div className="mt-2"><Alert kind="error">{p.blockedReason}</Alert></div>
      : <>
        <p className="mt-1 text-slate-600 dark:text-slate-300">{p.paidAt ? `Pago em ${pickupWhenLabel(p.paidAt)}. ` : ""}Pronto em até {cfg.prepMinutes} min, dentro do horário.{p.note ? ` Quem vai retirar: ${p.note} (só para conferir; diferença não bloqueia).` : ""}</p>
        {canWrite && p.orderStatus === "paid" && <form action={actions.ready} className="mt-3 grid gap-2 md:grid-cols-2"><H /><ImpactPanel action="order.prepare" compact /><div><button className={btnGhost}>✔ Separei os itens</button></div></form>}
        {p.locked
          ? <div className="mt-3"><Alert kind="error">Bloqueado por {cfg.maxCodeAttempts} tentativas erradas. Pode ser alguém tentando adivinhar. Fale com o cliente pelo WhatsApp do pedido e, se ele confirmar, gere um código novo.</Alert></div>
          : canWrite && <form action={actions.collect} className="mt-3 grid gap-3 md:grid-cols-2" autoComplete="off"><H />
            <div className="grid content-start gap-2">
              <label className="font-medium" htmlFor="codigo-motorista">O motorista falou o código? Digite aqui:</label>
              <input id="codigo-motorista" name="code" required inputMode="numeric" autoComplete="off" pattern="[0-9 ]{6,7}" maxLength={7} placeholder="000000" className={`${input} max-w-56 text-center font-mono text-2xl tracking-[0.2em]`} data-pickup-code />
              {p.attempts > 0 && <p className="font-medium text-ad-danger">Tentativa {p.attempts} de {cfg.maxCodeAttempts}: restam {p.attemptsLeft}.</p>}
              {p.highValue && <label className="flex min-h-10 items-start gap-2"><input type="checkbox" name="highValueConfirmed" required className="mt-0.5 h-5 w-5 shrink-0" /><span>Pedido de valor alto: <b>confirmei com o cliente pelo WhatsApp</b> que este motorista é dele.</span></label>}
              <div><ConfirmButton variant="primary" size="md" message="Entregar a peça a este motorista? Se o código estiver certo, o pedido vira entregue, em seu nome, e não dá para desfazer.">Conferir código e entregar</ConfirmButton></div>
            </div>
            <ImpactPanel action="order.pickup_collect" compact />
          </form>}
        {canWrite && <div className="mt-4 border-t border-amber-300 pt-3 dark:border-amber-700">
          <p className="font-semibold">Sem o código? Não entregue.</p>
          <p className="mt-1 text-slate-600 dark:text-slate-300">Fale com o cliente. A loja nunca dita nem pede código por mensagem: o cliente vê o código na página do pedido.</p>
          {customerWhatsapp && <a href={customerWhatsapp} target="_blank" rel="noopener noreferrer" className={`${btnGhost} mt-2 inline-flex items-center gap-1.5`}><MessageCircle className="h-4 w-4" aria-hidden />Chamar o cliente no WhatsApp</a>}
          <form action={actions.reset} className="mt-3 grid gap-2 md:grid-cols-2"><H />
            <ImpactPanel action="order.pickup_code_reset" compact />
            <div className="grid content-start gap-2"><StepUpField stepUp={stepUp} id="su-retirada" /><div><button className={btn}>Gerar código novo</button></div></div>
          </form>
        </div>}
      </>}
  </section>);
}
