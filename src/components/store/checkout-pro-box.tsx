"use client";
import { useActionState, useEffect } from "react";
import { Clock, ExternalLink, Loader2, Lock, RefreshCw } from "lucide-react";
import { WhatsAppIcon } from "@/components/store/whatsapp-icon";
import { openCheckoutProAction, verifyCheckoutProAction, type CheckoutProState } from "@/app/(storefront)/pedido/[id]/actions";
import { formatBRL } from "@/lib/money";
import { CHARGE_IN_PROGRESS_TEXT, type ChargeInProgress } from "@config/checkout-pro";

export type CheckoutProSession = { state: string; checkoutUrl: string | null; termEndsAt: Date } | null;

/**
 * Checkout Pro — pagamento na página do Mercado Pago (cartão de crédito à vista/parcelado, cartão de débito, saldo do Mercado Pago e Pix; boleto fora). O valor é SEMPRE o do
 * pedido (servidor) e nenhum dado de cartão passa pela loja. Regras de exibição:
 *  - sem sessão → "Pagar com Mercado Pago" (abre a sessão no servidor e NAVEGA para o link devolvido);
 *  - cobrança EM ANDAMENTO (R-89) → nenhum link nem "Pagar" (vem antes de tudo — mesmo que chegasse um link): viva (Pix gerado,
 *    cartão em análise) → "se já pagou, não pague de novo" + "Verificar agora" + contato; retida pela conferência → "a equipe
 *    precisa conferir; não pague de novo" + contato (verificar não muda nada: só a equipe resolve);
 *  - sessão aberta com link válido → "Continuar no Mercado Pago" (mesmo link; nunca outra sessão);
 *  - qualquer outra sessão (criação não confirmada, prazo vencido, conferência pendente) → "estamos confirmando", sem botão de
 *    pagar de novo: substituição automática de sessão incerta não existe (a equipe atende — docs/04-pagamentos/CHECKOUT_PRO.md §8);
 *  - voltar do Mercado Pago (`?retorno=mp`) nunca confirma nada: só a consulta do servidor muda a situação.
 */
export function CheckoutProBox({ orderId, session, enabled, whatsappUrl, totalCents, returned, lastAttemptFailed, chargeInProgress = null }: { orderId: string; session: CheckoutProSession; enabled: boolean; whatsappUrl: string | null; totalCents: number; returned: boolean; lastAttemptFailed: boolean; chargeInProgress?: ChargeInProgress | null }) {
  const [state, open, opening] = useActionState<CheckoutProState, FormData>(openCheckoutProAction, {});
  const [vState, verify, verifying] = useActionState<CheckoutProState, FormData>(verifyCheckoutProAction, {});
  // link devolvido pelo servidor (já validado: https + host do Mercado Pago) → navegação, não envio de formulário
  useEffect(() => { if (state.url) window.location.assign(state.url); }, [state.url]);
  const contact = whatsappUrl ? <a className="ui-link inline-flex min-h-10 items-center gap-1" href={whatsappUrl} target="_blank" rel="noopener noreferrer"><WhatsAppIcon className="h-4 w-4" />fale conosco</a> : null;
  const verifyForm = (<form action={verify} className="mt-3"><input type="hidden" name="orderId" value={orderId} />
    <button disabled={verifying} className="st-btn st-btn-secondary min-h-11">{verifying ? <><Loader2 className="h-4 w-4 animate-spin" aria-hidden />Verificando…</> : <><RefreshCw className="h-4 w-4" aria-hidden />Verificar agora</>}</button>
  </form>);
  const until = session ? new Date(session.termEndsAt).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo", dateStyle: "short", timeStyle: "short" }) : "";

  return (<section aria-labelledby="pagamento-t" className="mt-6 rounded-2xl border border-st-line bg-st-surface p-5 text-sm" data-payment-state={session ? `checkout-pro-${session.state}` : "checkout-pro-new"}>
    <h2 id="pagamento-t" className="mb-2 text-lg font-semibold">Pagamento</h2>
    {returned && chargeInProgress !== "held" && <p role="status" className="mb-3 rounded-xl bg-st-soft px-3.5 py-2.5">Você voltou do Mercado Pago. A confirmação do pagamento é feita direto com o Mercado Pago e aparece aqui assim que chegar — não é preciso pagar de novo.</p>}
    {(state.error || vState.error) && <p role="alert" className="mb-3 rounded-xl bg-amber-50 px-3.5 py-2.5 text-amber-900 dark:bg-amber-950 dark:text-amber-200">{state.error ?? vState.error}</p>}

    {chargeInProgress ? (<div data-payment-state={`charge-in-progress-${chargeInProgress}`}>
        <p role="status" className="flex items-start gap-2 font-medium"><Clock className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />{CHARGE_IN_PROGRESS_TEXT[chargeInProgress].title}</p>
        <p className="mt-1 text-st-muted">{CHARGE_IN_PROGRESS_TEXT[chargeInProgress].body}{contact ? <> {contact}.</> : " fale conosco pelos contatos da loja."}</p>
        {chargeInProgress === "live" && verifyForm}
      </div>)
    : session?.checkoutUrl ? (<div>
        <p className="mb-3">Seu pagamento está aberto no Mercado Pago (cartão de crédito ou débito, saldo do Mercado Pago ou Pix, conforme disponível). Continue de onde parou — é o mesmo pagamento, não gera outro.</p>
        <a href={session.checkoutUrl} rel="noopener noreferrer" className="st-btn st-btn-primary min-h-12 w-full sm:w-auto"><ExternalLink className="h-4 w-4" aria-hidden />Continuar no Mercado Pago</a>
        <p className="mt-2 text-xs text-st-muted">Itens separados até {until}.</p>
        {verifyForm}
      </div>)
    : session ? (<div data-payment-state="confirming">
        <p role="status" className="flex items-start gap-2 font-medium"><Clock className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />Estamos confirmando o pagamento deste pedido com o Mercado Pago.</p>
        <p className="mt-1 text-st-muted">Não é preciso pagar de novo. Se você já pagou, a confirmação aparece aqui automaticamente. Se ainda não pagou ou tiver dúvida,{contact ? <> {contact}</> : " fale conosco pelos contatos da loja"} — vamos resolver com você sem risco de cobrança em dobro.</p>
        {verifyForm}
      </div>)
    : enabled ? (<form action={open} className="grid gap-3">
        <input type="hidden" name="orderId" value={orderId} />
        {lastAttemptFailed && <p>Não foi possível abrir o pagamento antes e nada foi cobrado. Tente novamente.</p>}
        <p>Você será levado à página segura do Mercado Pago para pagar com cartão de crédito (à vista ou parcelado), cartão de débito, saldo do Mercado Pago ou Pix, conforme disponível. Os dados do cartão são digitados lá, não nesta loja.</p>
        <button disabled={opening || !!state.url} className="st-btn st-btn-primary min-h-12 w-full disabled:opacity-60 sm:w-auto">
          {opening || state.url ? <><Loader2 className="h-4 w-4 animate-spin" aria-hidden />Abrindo o Mercado Pago…</> : <><Lock className="h-4 w-4" aria-hidden />Pagar {formatBRL(totalCents)} com Mercado Pago</>}</button>
        {state.state && !state.url && <p role="status" className="text-st-muted">Estamos confirmando a abertura do pagamento. Não é preciso clicar de novo.</p>}
      </form>)
    : <p>O pagamento online ainda não está ativo nesta loja. Seus itens estão separados e combinamos o pagamento com você pelos contatos informados.{contact && <> {contact}</>}</p>}
  </section>);
}
