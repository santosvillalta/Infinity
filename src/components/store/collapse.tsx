import { Minus, Plus } from "lucide-react";

/**
 * Bloco que no CELULAR é um `<details>` fechado (resumo de 56 px, toque inteiro) e no COMPUTADOR (768 px em diante) aparece aberto,
 * como cartão comum (R-228, docs/03-funcionalidades/MANUTENCAO_CELULAR.md). Todo o texto está no HTML dos dois jeitos (Google, leitor de tela).
 * Quem decide é o CSS (`.st-collapse` em globals.css) e, em navegador sem `::details-content`, o `CollapseController`.
 * `className` vai no `<details>` (no computador ponha aqui o padding do cartão, ex.: `md:p-5`); no celular o resumo e o corpo têm o próprio recuo.
 * `anchorOpen`: abre junto quando o visitante chega pela âncora da seção (ex.: `#pacotes` abre os pacotes).
 */
export function Collapse({ summary, children, className = "", summaryClassName = "", bodyClassName = "", anchorOpen = false }: {
  summary: React.ReactNode; children: React.ReactNode; className?: string; summaryClassName?: string; bodyClassName?: string; anchorOpen?: boolean;
}) {
  return (<details className={`group st-collapse ${className}`} {...(anchorOpen ? { "data-anchor-open": "" } : {})}>
    <summary className={`flex min-h-14 cursor-pointer list-none items-center justify-between gap-3 px-4 py-2.5 md:min-h-0 md:cursor-default md:px-0 md:py-0 [&::-webkit-details-marker]:hidden ${summaryClassName}`}>
      <span className="block min-w-0 flex-1">{summary}</span>
      <Plus className="h-5 w-5 shrink-0 text-st-muted group-open:hidden md:hidden" aria-hidden />
      <Minus className="hidden h-5 w-5 shrink-0 text-st-muted group-open:block md:!hidden" aria-hidden />
    </summary>
    <div className={`px-4 pb-4 md:px-0 md:pb-0 ${bodyClassName}`}>{children}</div>
  </details>);
}
