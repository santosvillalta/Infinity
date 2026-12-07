import { CheckCircle2, Clock, MapPin, ShieldAlert, Zap } from "lucide-react";
import { WhatsAppIcon } from "@/components/store/whatsapp-icon";
import type { PickupCard } from "@/modules/pickup-express";
import { afterSalesConfig } from "@config/after-sales";
import { pickupWhenLabel } from "@config/pickup-express";
import { CopyButton, FullscreenCode } from "./pickup-code-actions";

const PROOF = "Este código é a prova de que a Infinity entregou o produto ao seu motorista. Sem ele, a peça não sai.";
const box = "mt-4 rounded-2xl border border-amber-300 bg-amber-50/60 p-4 text-sm sm:p-5 dark:border-amber-700 dark:bg-amber-950/40";
const badge = <p className="inline-flex items-center gap-1.5 rounded-full border border-amber-400 px-2.5 py-1 text-xs font-medium"><Zap className="h-3.5 w-3.5" aria-hidden />Retirada expressa</p>;

/** Cartão da retirada expressa (plano §2.4, desenhos 3a–3e). Só mostra o que o servidor já decidiu em `pickupCardForOrder`: aqui não há regra de revelar. */
export function PickupExpressCard({ card, whatsappUrl }: { card: PickupCard; whatsappUrl: string | null }) {
  if (card.state === "awaiting") return (<section aria-label="Retirada expressa" className={box} data-testid="retirada-aguardando">
    {badge}
    <p className="mt-3"><b>Falta só o pagamento.</b> Assim que for aprovado, o <b>endereço da loja</b> e o <b>código de retirada</b> aparecem aqui, e você recebe um e-mail avisando.</p>
    <p aria-hidden className="mt-3 rounded-xl bg-st-soft py-3 text-center font-mono text-2xl tracking-[0.2em] text-st-muted">••• •••</p>
  </section>);
  if (card.state === "review") return (<section aria-label="Retirada expressa" className={box} data-testid="retirada-conferencia">
    {badge}
    <p className="mt-3 flex items-start gap-2"><ShieldAlert className="mt-0.5 h-4 w-4 shrink-0" aria-hidden /><span><b>Estamos conferindo este pedido.</b> O endereço e o código aparecem aqui quando estiver tudo certo. A peça não sai antes disso. Se precisar, fale com a loja.</span></p>
  </section>);
  if (card.state === "collected") return (<section aria-label="Retirada expressa" className="mt-4 rounded-2xl border border-st-line bg-st-surface p-4 text-sm sm:p-5" data-testid="retirada-feita">
    <p className="flex items-center gap-2 font-semibold text-green-700 dark:text-green-400"><CheckCircle2 className="h-5 w-5" aria-hidden />Retirado em {pickupWhenLabel(card.collectedAt)}, confirmado com o código</p>
    <p className="mt-2">Entregue a quem apresentou o código. Se não foi você nem alguém que você chamou, fale com a loja agora.</p>
    {whatsappUrl && <a href={`${whatsappUrl}?text=${encodeURIComponent("Olá! Não reconheço a retirada do meu pedido.")}`} target="_blank" rel="noopener noreferrer" className="st-btn st-btn-secondary mt-3 min-h-11"><WhatsAppIcon className="h-4 w-4" />Não reconheço esta retirada</a>}
    <p className="mt-2 text-st-muted">Você pode desistir da compra em até {afterSalesConfig.withdrawalDays} dias a partir da retirada, sem justificar.</p>
  </section>);

  const s = card.schedule;
  const href = whatsappUrl ? `${whatsappUrl}?text=${encodeURIComponent(card.whatsappText)}` : null;
  const map = `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(card.address)}`;
  return (<div data-testid="retirada-pronta">
    <section aria-labelledby="retirada-t" className={box}>
      {badge}
      {card.staleDays != null && <p className="mt-3 rounded-xl border border-amber-400 bg-amber-100 px-3.5 py-2.5 text-amber-950 dark:bg-amber-900 dark:text-amber-100"><b>Sua peça está separada há {card.staleDays} dias.</b> Retire ou fale com a loja para combinar outra forma de receber ou cancelar.</p>}
      {!s.open && <p className="mt-3 rounded-xl border border-amber-400 bg-amber-100 px-3.5 py-2.5 text-amber-950 dark:bg-amber-900 dark:text-amber-100"><b>A loja está fechada agora.</b>{s.nextOpenLabel ? <> Pode retirar <b>{s.nextOpenLabel}</b>.</> : null} Ninguém atende antes disso.</p>}
      <h2 id="retirada-t" className="mt-3 font-semibold">Seu código de retirada <span className="font-normal text-st-muted">· mostre só ao motorista</span></h2>
      <p className="mt-2 rounded-xl bg-st-ink py-4 text-center font-mono text-4xl font-bold tracking-[0.15em] text-st-bg tabular-nums sm:text-5xl" data-testid="codigo-retirada">{card.code.slice(0, 3)} {card.code.slice(3)}</p>
      <div className="mt-3 flex flex-wrap gap-2"><CopyButton text={card.code} label="Copiar código" /><FullscreenCode code={card.code} orderNumber={card.orderNumber} /></div>
      <p className="mt-3 rounded-xl border border-dashed border-st-line-strong bg-st-surface px-3.5 py-2.5"><b>{PROOF.split(". ")[0]}.</b> {PROOF.split(". ")[1]}</p>

      {/* decisão 14 do dono: em destaque, colado ao código e antes do endereço */}
      <div className="mt-3 rounded-xl bg-blue-900 p-4 text-white">
        <p className="font-semibold">IMPORTANTE: depois de chamar o Uber, o 99 ou outro app, mande o LINK DE ACOMPANHAMENTO da corrida pelo WhatsApp da loja.</p>
        <p className="mt-1 text-blue-100">Assim a loja sabe quem está a caminho e confere na chegada.</p>
        {href && <a href={href} target="_blank" rel="noopener noreferrer" className="st-btn mt-3 min-h-11 bg-green-700 text-white hover:bg-green-800"><WhatsAppIcon className="h-4 w-4" />Mandar o link pelo WhatsApp</a>}
      </div>

      <dl className="mt-4 grid gap-2.5 border-t border-amber-300 pt-4 sm:grid-cols-[8rem_minmax(0,1fr)] dark:border-amber-700">
        <dt className="flex items-center gap-1.5 text-st-muted"><MapPin className="h-4 w-4" aria-hidden />Onde retirar</dt>
        <dd><p className="font-semibold">{card.address}</p>
          <p className="mt-1 flex flex-wrap items-center gap-x-3"><CopyButton text={card.address} label="Copiar endereço" className="inline-flex min-h-10 items-center gap-1.5 underline underline-offset-2" /><a href={map} target="_blank" rel="noopener noreferrer" className="ui-link inline-flex min-h-10 items-center">Abrir no mapa</a></p>
          {card.arrivalNote && <p className="mt-1 text-st-muted">{card.arrivalNote}</p>}</dd>
        <dt className="flex items-center gap-1.5 text-st-muted"><Clock className="h-4 w-4" aria-hidden />Quando</dt>
        <dd>{s.open ? <>Pode retirar <b>{s.closeLabel}</b>.{s.readyFromLabel ? <> Pronto a partir de <b>{s.readyFromLabel}</b>.</> : " Sua peça já está sendo separada."}</> : s.nextOpenLabel ? <>Pode retirar <b>{s.nextOpenLabel}</b>.</> : "Combine o horário com a loja."}</dd>
        <dt className="text-st-muted">Quem pode retirar</dt>
        <dd>Quem disser o <b>nº {card.orderNumber} e o código</b>. Entrega no portão, sem entrar na loja.</dd>
      </dl>
    </section>

    <section aria-labelledby="motorista-t" className="mt-4 rounded-2xl border border-st-line bg-st-surface p-4 text-sm sm:p-5">
      <h2 id="motorista-t" className="font-semibold">Como pedir o motorista</h2>
      <ol className="mt-2 list-decimal space-y-1 pl-5">
        <li>No app (Uber, 99 ou outro), peça uma corrida de <b>moto ou entrega</b> e coloque o endereço acima como <b>origem</b>.</li>
        <li>Passe para o motorista: <b>&quot;Pedido {card.orderNumber}&quot;</b> e o <b>código</b>.</li>
        <li>Ele diz o código na loja e leva a peça. Você acompanha a corrida pelo próprio app.</li>
      </ol>
      <p className="mt-2 text-st-muted">A corrida é por sua conta. A loja não contrata nem recomenda nenhum app, e nunca pede o código por mensagem.</p>
    </section>

    {href && <section aria-labelledby="whats-t" className="mt-4 rounded-2xl border border-st-line bg-st-surface p-4 text-sm sm:p-5">
      <h2 id="whats-t" className="font-semibold">Falar com a loja agora</h2>
      <p className="mt-1 text-st-muted">A mensagem já vai pronta: confira antes de enviar e cole o link no lugar marcado. O código nunca vai na mensagem.</p>
      <p className="mt-2 rounded-xl bg-st-soft px-3.5 py-2.5">&ldquo;{card.whatsappText}&rdquo;</p>
      <a href={href} target="_blank" rel="noopener noreferrer" className="st-btn mt-3 min-h-11 w-full bg-green-700 text-white hover:bg-green-800"><WhatsAppIcon className="h-4 w-4" />Avisar a loja pelo WhatsApp</a>
    </section>}
    <p className="mt-3 text-sm text-st-muted">Você pode desistir da compra em até {afterSalesConfig.withdrawalDays} dias a partir da retirada, sem justificar.</p>
  </div>);
}

/** "Retirar na loja" antigo (§10.11): o endereço, sem código, só depois do pagamento aprovado. */
export function PickupAddressCard({ address }: { address: string }) {
  const map = `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(address)}`;
  return (<section aria-labelledby="retirar-t" className="mt-4 rounded-2xl border border-st-line bg-st-surface p-5 text-sm" data-testid="retirar-endereco">
    <h2 id="retirar-t" className="mb-1 text-lg font-semibold">Onde retirar</h2>
    <p>{address}</p>
    <p className="mt-1 flex flex-wrap items-center gap-x-3"><CopyButton text={address} label="Copiar endereço" className="inline-flex min-h-10 items-center gap-1.5 underline underline-offset-2" /><a href={map} target="_blank" rel="noopener noreferrer" className="ui-link inline-flex min-h-10 items-center">Abrir no mapa</a></p>
  </section>);
}
