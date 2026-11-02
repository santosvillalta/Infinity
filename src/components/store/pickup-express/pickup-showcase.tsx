import Link from "next/link";
import { Zap } from "lucide-react";
import { FocusAware } from "@/components/store/focus-aware";

const HOW = "/#retirada-expressa";

/** Faixa acima do cabeçalho (plano §2.2, desenho 1a): só aparece com a retirada expressa ligada, e nunca no checkout (modo foco). Sem logos: a loja não contrata nem recomenda um app. */
export function PickupStrip() {
  return (<FocusAware focus={null}><p className="flex min-h-10 items-center justify-center gap-2 border-b border-amber-300 bg-amber-100 px-4 py-1.5 text-center text-sm text-amber-950 dark:border-amber-800 dark:bg-amber-950 dark:text-amber-100" data-testid="faixa-retirada">
    <Zap className="h-4 w-4 shrink-0" aria-hidden />
    <span><b>Precisa hoje?</b> Retire em minutos em São Paulo.</span>
    <Link href={HOW} className="ui-link inline-flex min-h-8 items-center whitespace-nowrap">Como funciona</Link>
  </p></FocusAware>);
}

/** Bloco da home (desenho 1a). O comparativo com marketplace fica de fora até o dono confirmar os fatos (decisão 7 do plano). */
export function PickupHomeBlock({ containerClass }: { containerClass: string }) {
  return (<section id="retirada-expressa" aria-labelledby="retirada-expressa-t" className={`${containerClass} scroll-mt-40 pt-10 md:pt-14`} data-testid="bloco-retirada">
    <div className="rounded-3xl bg-st-ink p-6 text-st-bg md:p-10">
      <p className="text-xs font-semibold uppercase tracking-[0.12em] opacity-80">Para quem tem pressa</p>
      <h2 id="retirada-expressa-t" className="mt-2 text-balance text-2xl font-semibold tracking-tight sm:text-3xl">Painel parado? Retire hoje, em minutos.</h2>
      <p className="mt-2 max-w-2xl opacity-90">Pagou, recebeu o código e chamou o Uber, o 99 ou um motoboy: a gente entrega a peça na mão do seu motorista. Só em São Paulo (capital), dentro do horário da loja.</p>
      <Link href="/c" className="st-btn mt-5 min-h-11 bg-st-bg text-st-ink">Ver peças</Link>
    </div>
    <ol className="mt-4 grid list-decimal gap-3 rounded-2xl border border-st-line bg-st-surface p-5 pl-10 text-sm md:grid-cols-3 md:gap-8">
      <li>Escolha a peça e, na entrega, marque <b>Retirada expressa</b>.</li>
      <li>Pague com Pix ou cartão. O endereço e o <b>código</b> aparecem na hora, na página do pedido.</li>
      <li>Chame o app, por sua conta. O motorista fala o código e leva a peça.</li>
    </ol>
  </section>);
}
