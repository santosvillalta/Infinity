"use client";
import { useActionState, useState } from "react";
import { Check, Clock, Loader2, Lock, QrCode, Receipt, RefreshCw } from "lucide-react";
import { WhatsAppIcon } from "@/components/store/whatsapp-icon";
import { payOrderAction, verifyPaymentAction, type PayState } from "@/app/(storefront)/pedido/[id]/actions";
import { formatBRL } from "@/lib/money";
import { isPayableInstrument } from "@/modules/payments/payment-identity";
import { useKeepForm } from "../use-keep-form";

type Payment = { method: string; status: string; installments: number; pixQrCode: string | null; pixQrBase64: string | null; pixExpiresAt: Date | null; boletoUrl: string | null; boletoBarcode: string | null; cardBrand: string | null; cardLast4: string | null; creationStatus?: string; attention?: "stock_review" | "paid_on_cancelled" | null } | null;

const STATUS_LABEL: Record<string, string> = { pending: "Aguardando pagamento", in_analysis: "Pagamento em análise", approved: "Pagamento aprovado", rejected: "Pagamento recusado", cancelled: "Pagamento cancelado", refunded: "Pagamento estornado", partially_refunded: "Estorno parcial", chargeback: "Contestado" };
const METHODS = [{ code: "pix", label: "PIX", Icon: QrCode }, { code: "boleto", label: "Boleto", Icon: Receipt }] as const;

/**
 * Pagamento do pedido: escolher a forma e acompanhar. O valor é SEMPRE `orders.totalCents` (servidor); o navegador manda
 * só o método. Cobrança é idempotente por pedido+método (Etapa 14): repetir o clique ou recarregar não cobra duas vezes.
 * Cartão exige o SDK do gateway (token no navegador) — por isso só PIX e boleto por enquanto.
 */
export function PaymentBox({ orderId, email, status, payment, gatewayReady, whatsappUrl, totalCents, preferred }: { orderId: string; email: string | null; status: string; payment: Payment; gatewayReady: boolean; whatsappUrl: string | null; totalCents: number; preferred: string | null }) {
  const [state, action, pending] = useActionState<PayState, FormData>(payOrderAction, {});
  const form = useKeepForm(true);
  const [vState, verify, verifying] = useActionState<PayState, FormData>(verifyPaymentAction, {});
  const [method, setMethod] = useState<string>(preferred === "boleto" ? "boleto" : "pix");
  // R-37: pagamento recebido DEPOIS do cancelamento — o dinheiro não some nem é "reaproveitado" sem decisão da equipe
  if (status === "cancelled") return <section className="mt-6 rounded-2xl border border-st-line bg-st-surface p-5 text-sm" data-payment-state={payment?.attention === "paid_on_cancelled" ? "paid-on-cancelled" : undefined}>
    Este pedido foi cancelado.{payment?.attention === "paid_on_cancelled" && <span className="mt-1 block">Recebemos um pagamento para este pedido. Nossa equipe vai entrar em contato para resolver — não é preciso fazer nada agora.</span>}</section>;
  // R-37: a cobrança pode ter sido criada e a resposta se perdeu — nem "recusado" nem "aprovado", e NUNCA "pague de novo"
  if (payment && (payment.creationStatus === "requesting" || payment.creationStatus === "unknown")) return (
    <section aria-labelledby="pagamento-t" className="mt-6 rounded-2xl border border-st-line bg-st-surface p-5 text-sm" data-payment-state="confirming">
      <h2 id="pagamento-t" className="mb-2 text-lg font-semibold">Pagamento</h2>
      <p role="status" className="flex items-start gap-2 font-medium"><Clock className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />Estamos confirmando seu pagamento.</p>
      <p className="mt-1 text-st-muted">Não é preciso pagar de novo. Assim que o Mercado Pago confirmar, as instruções de pagamento aparecem aqui.</p>
      {vState.error && <p role="alert" className="mt-3 rounded-xl bg-amber-50 px-3.5 py-2.5 text-amber-900 dark:bg-amber-950 dark:text-amber-200">{vState.error}</p>}
      <form action={verify} className="mt-3"><input type="hidden" name="orderId" value={orderId} />
        <button disabled={verifying} className="st-btn st-btn-secondary min-h-11">{verifying ? <><Loader2 className="h-4 w-4 animate-spin" aria-hidden />Verificando…</> : <><RefreshCw className="h-4 w-4" aria-hidden />Verificar agora</>}</button>
      </form>
    </section>);
  // R-38 (3ª revisão): pagar (formulário, QR do Pix, boleto) SÓ com o pedido aguardando pagamento. Pedido pago/em diante ou
  // estornado nunca oferece cobrança — nem quando a projeção não identifica o pagamento (legado ambíguo → `payment = null`),
  // nem quando o pagamento mostrado foi estornado e ainda tem QR/boleto antigos.
  if (status !== "awaiting_payment") return <SettledPayment status={status} payment={payment} whatsappUrl={whatsappUrl} />;
  const retry = payment && (payment.status === "rejected" || payment.status === "cancelled" || payment.creationStatus === "failed");
  // R-38 (4ª revisão): QR/boleto SÓ com a cobrança pagável (pendente/em análise). Estornada/contestada antes de o pedido ser
  // liquidado (evento fora de ordem) = instrumento ENCERRADO: nunca o antigo; nova tentativa só pelo servidor (que a permite)
  const payable = !!payment && isPayableInstrument(payment);
  const closed = !!payment && (payment.status === "refunded" || payment.status === "chargeback");

  return (<section aria-labelledby="pagamento-t" className="mt-6 rounded-2xl border border-st-line bg-st-surface p-5 text-sm">
    <h2 id="pagamento-t" className="mb-2 text-lg font-semibold">Pagamento</h2>
    {payment && payment.creationStatus !== "failed" && <p className="mb-3 font-medium">{STATUS_LABEL[payment.status] ?? "Situação do pagamento em atualização"}{payment.cardLast4 ? ` · cartão final ${payment.cardLast4}` : ""}</p>}
    {state.error && <p role="alert" className="mb-3 rounded-xl bg-amber-50 px-3.5 py-2.5 text-amber-900 dark:bg-amber-950 dark:text-amber-200">{state.error}</p>}

    {payment?.status === "approved" ? (payment.attention === "stock_review"
        // R-37: pago, mas o estoque do pedido não pôde ser garantido — nunca prometer envio
        ? <p data-payment-state="stock-review">Recebemos seu pagamento. Estamos verificando a disponibilidade de um item e vamos falar com você antes do envio.</p>
        : <p>Recebemos seu pagamento. Já vamos preparar o envio.</p>)
      : payment?.status === "partially_refunded"
        // dinheiro parcialmente devolvido com o pedido ainda aguardando: situação em conferência — nem cobrança nova, nem promessa
        ? <p data-payment-state="reviewing">Estamos conferindo o pagamento deste pedido. Não é preciso pagar nada agora.{whatsappUrl && <> Se tiver dúvida, <a className="ui-link inline-flex min-h-10 items-center gap-1" href={whatsappUrl} target="_blank" rel="noopener noreferrer"><WhatsAppIcon className="h-4 w-4" />fale conosco</a>.</>}</p>
      : payable && payment?.pixQrCode && !retry ? (<div>
          <p className="mb-2">Pague pelo PIX para confirmar o pedido. A confirmação é automática.</p>
          {payment.pixQrBase64 && (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={`data:image/png;base64,${payment.pixQrBase64}`} alt="QR Code do PIX" className="h-48 w-48" />)}
          <p className="mt-2 break-all rounded-xl bg-st-soft p-2.5 font-mono text-xs">{payment.pixQrCode}</p>
          {payment.pixExpiresAt && <p className="mt-1 text-xs text-st-muted">Válido até {new Date(payment.pixExpiresAt).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo", dateStyle: "short", timeStyle: "short" })}.</p>}
        </div>)
      : payable && payment?.boletoUrl && !retry ? <p><a className="ui-link" href={payment.boletoUrl} target="_blank" rel="noopener noreferrer">Abrir boleto</a>{payment.boletoBarcode && <span className="mt-1 block break-all font-mono text-xs">{payment.boletoBarcode}</span>}</p>
      : closed && !gatewayReady ? <div data-payment-state="instrument-closed"><p>{payment?.status === "chargeback" ? "O pagamento anterior deste pedido foi contestado" : "O pagamento anterior deste pedido foi estornado"} e não vale mais — não use o PIX ou o boleto gerados antes.</p>
          <p className="mt-1 text-st-muted">Para continuar com este pedido,{whatsappUrl ? <> <a className="ui-link inline-flex min-h-10 items-center gap-1" href={whatsappUrl} target="_blank" rel="noopener noreferrer"><WhatsAppIcon className="h-4 w-4" />fale conosco</a>.</> : " fale conosco pelos contatos da loja."}</p></div>
      : gatewayReady ? (<form ref={form} action={action} className="grid gap-3" data-payment-state={closed ? "instrument-closed" : undefined}>
          <input type="hidden" name="orderId" value={orderId} />
          {email && <input type="hidden" name="email" value={email} />}
          <input type="hidden" name="method" value={method} />
          {closed && <p>{payment?.status === "chargeback" ? "O pagamento anterior deste pedido foi contestado" : "O pagamento anterior deste pedido foi estornado"} e não vale mais — não use o PIX ou o boleto gerados antes. Se ainda quiser este pedido, gere um novo pagamento.</p>}
          {retry && <p>{payment?.creationStatus === "failed" ? "Não foi possível gerar o pagamento e nada foi cobrado. Tente novamente ou escolha outra forma." : "Não foi possível concluir o pagamento. Tente novamente ou escolha outra forma."}</p>}
          <fieldset><legend className="mb-2 font-medium">Forma de pagamento</legend>
            <div role="radiogroup" aria-label="Forma de pagamento" className="flex flex-wrap gap-2">
              {METHODS.map(({ code, label, Icon }) => { const on = method === code;
                return (<label key={code} className={`relative inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-full border px-4 has-[:focus-visible]:outline has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-st-ink ${on ? "border-st-ink bg-st-ink text-st-bg" : "border-st-line hover:border-st-line-strong"}`}>
                  <input type="radio" name="metodo" value={code} checked={on} onChange={() => setMethod(code)} className="absolute inset-0 m-0 cursor-pointer appearance-none rounded-full opacity-0" />
                  {on ? <Check className="h-4 w-4" aria-hidden /> : <Icon className="h-4 w-4" aria-hidden />}{label}</label>); })}
            </div></fieldset>
          <button disabled={pending} className="st-btn st-btn-primary min-h-12 w-full disabled:opacity-60 sm:w-auto">
            {pending ? <><Loader2 className="h-4 w-4 animate-spin" aria-hidden />Gerando pagamento…</> : <><Lock className="h-4 w-4" aria-hidden />Pagar {formatBRL(totalCents)} com {method === "pix" ? "PIX" : "boleto"}</>}</button>
        </form>)
      : <p>O pagamento online ainda não está ativo nesta loja. Seus itens estão separados e combinamos o pagamento com você pelos contatos informados.{whatsappUrl && <> <a className="ui-link inline-flex min-h-10 items-center gap-1" href={whatsappUrl} target="_blank" rel="noopener noreferrer"><WhatsAppIcon className="h-4 w-4" />Fale conosco</a></>}</p>}
  </section>);
}

const SETTLED_MESSAGE: Record<string, string> = {
  paid: "Recebemos seu pagamento. Já vamos preparar o envio.",
  preparing: "Recebemos seu pagamento. Seu pedido está em preparação.",
  shipped: "Pagamento recebido. Seu pedido já foi enviado.",
  delivered: "Pagamento recebido. Pedido entregue.",
  refunded: "Este pedido foi estornado. O valor é devolvido pelo mesmo meio de pagamento — o prazo para aparecer no extrato depende do seu banco ou operadora.",
};
/** Pedido que já passou do pagamento: situação NEUTRA e verdadeira, sem nenhuma oferta de nova cobrança. */
function SettledPayment({ status, payment, whatsappUrl }: { status: string; payment: Payment; whatsappUrl: string | null }) {
  const stockReview = payment?.attention === "stock_review" && status === "paid";
  return (<section aria-labelledby="pagamento-t" className="mt-6 rounded-2xl border border-st-line bg-st-surface p-5 text-sm"
    data-payment-state={status === "refunded" ? "refunded" : payment ? "settled" : "settled-unidentified"}>
    <h2 id="pagamento-t" className="mb-2 text-lg font-semibold">Pagamento</h2>
    {payment && status !== "refunded" && <p className="mb-1 font-medium">{STATUS_LABEL[payment.status] ?? "Situação do pagamento em atualização"}{payment.cardLast4 ? ` · cartão final ${payment.cardLast4}` : ""}</p>}
    {stockReview
      ? <p data-payment-state="stock-review">Recebemos seu pagamento. Estamos verificando a disponibilidade de um item e vamos falar com você antes do envio.</p>
      : <p>{SETTLED_MESSAGE[status] ?? "Situação do pagamento em atualização."}</p>}
    {!payment && status !== "refunded" && <p className="mt-1 text-st-muted">Não é preciso pagar nada agora. Se tiver dúvida sobre o pagamento deste pedido,{whatsappUrl
      ? <> <a className="ui-link inline-flex min-h-10 items-center gap-1" href={whatsappUrl} target="_blank" rel="noopener noreferrer"><WhatsAppIcon className="h-4 w-4" />fale conosco</a>.</>
      : " fale conosco pelos contatos da loja."}</p>}
  </section>);
}
