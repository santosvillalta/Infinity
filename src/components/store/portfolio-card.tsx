import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { LedPanelArt } from "./led-panel-art";
import type { PortfolioCase } from "./home-content";

/** Card de caso de manutenção: antes/depois + tipo de painel, problema e solução.
 *  Sem foto real, mostra ILUSTRAÇÃO (marcada como tal) — nunca uma imagem apresentada como trabalho realizado.
 *  Sem página de detalhe (`href` nulo), o "Ver trabalho" aparece desabilitado e diz por quê. */
export function PortfolioCard({ item }: { item: PortfolioCase }) {
  const body = (<>
    <div className="relative grid grid-cols-2 gap-px overflow-hidden rounded-t-[inherit] bg-st-line">
      {[{ k: "antes", t: "Antes", diag: true }, { k: "depois", t: "Depois", diag: false }].map((s) => (
        <div key={s.k} className="relative bg-st-soft dark:bg-[#2c2f36]">
          <LedPanelArt id={`${item.key}-${s.k}`} compact diagnostic={s.diag} label={false} className="st-zoom w-full" />
          <span className="absolute bottom-2 left-2 rounded-full bg-st-surface/90 px-2 py-0.5 text-[0.7rem] font-medium">{s.t}</span>
        </div>))}
      {item.demo && <span className="absolute left-2 top-2 rounded-full border border-dashed border-st-line-strong bg-st-surface/90 px-2 py-0.5 text-[0.7rem] font-medium text-st-muted">Ilustração · exemplo</span>}
    </div>
    <div className="flex flex-1 flex-col p-5">
      <p className="text-xs font-semibold uppercase tracking-[0.12em] text-st-muted">{item.panelType}</p>
      <dl className="mt-3 grid gap-2 text-[0.93rem]">
        <div><dt className="inline font-medium">Problema: </dt><dd className="inline text-st-muted">{item.problem}</dd></div>
        <div><dt className="inline font-medium">Solução: </dt><dd className="inline text-st-muted">{item.solution}</dd></div>
      </dl>
      <span className="mt-auto inline-flex items-center gap-1.5 pt-4 text-sm font-semibold">
        {item.href ? <>Ver trabalho<ArrowRight className="st-shift h-4 w-4" aria-hidden /></> : <span className="text-st-muted">Detalhes em breve</span>}
      </span>
    </div>
  </>);
  return item.href
    ? <Link href={item.href} className="st-product">{body}</Link>
    : <article className="flex h-full flex-col rounded-2xl border border-st-line bg-st-surface">{body}</article>;
}
