import Link from "next/link";
import { Undo2 } from "lucide-react";

/** Direito de arrependimento (compra online): devolução em até 7 dias após o recebimento.
 *  Não trata garantia/defeito — isso é outro item. `policyHref` nulo = política completa ainda sem página:
 *  mostra só o aviso, sem link quebrado. `compact`: sem moldura própria (dentro da caixa de compra da página do produto). */
export function ReturnNotice({ policyHref, compact = false }: { policyHref: string | null; compact?: boolean }) {
  return (<div className={`flex items-start gap-3 ${compact ? "" : "rounded-2xl border border-st-line bg-st-surface px-4 py-3"}`}>
    <Undo2 className="mt-0.5 h-4 w-4 shrink-0 text-st-muted" aria-hidden />
    <p className="text-sm leading-snug">
      <span className="font-medium">Devolução em até 7 dias após o recebimento</span>
      {policyHref && <><br /><Link href={policyHref} className="inline-flex min-h-10 items-center text-st-muted hover:text-st-ink"><span className="st-link py-0.5">Consulte nossa política de trocas e devoluções.</span></Link></>}
    </p>
  </div>);
}
