import Link from "next/link";
import { AlertTriangle, ArrowRight, Info, MessageSquare, OctagonAlert } from "lucide-react";
import { cn } from "./ui/cn";
import type { ProactiveAlert } from "@/modules/ai/proactive/alerts";

/**
 * Infinity AI — AI-09: alertas PROATIVOS (calculados pelo servidor, sem IA). Componente de servidor: só exibe. Severidade
 * sempre por TEXTO e ícone (nunca só cor); cada alerta leva à tela que resolve e, quando há leitura correspondente, a uma
 * pergunta pronta para o assistente (a pessoa ainda clica em "Perguntar").
 */
const TONE = { importante: "border-ad-danger/40 bg-ad-danger-bg", atencao: "border-ad-warning/40 bg-ad-warning-bg", informacao: "border-ad-line bg-ad-raised" } as const;
const LABEL = { importante: "Importante", atencao: "Atenção", informacao: "Informação" } as const;
const Icon = ({ s }: { s: ProactiveAlert["severity"] }) => s === "importante" ? <OctagonAlert aria-hidden="true" className="mt-0.5 h-4 w-4 shrink-0 text-ad-danger" />
  : s === "atencao" ? <AlertTriangle aria-hidden="true" className="mt-0.5 h-4 w-4 shrink-0 text-ad-warning" /> : <Info aria-hidden="true" className="mt-0.5 h-4 w-4 shrink-0 text-ad-muted" />;
const safe = (h: string) => (/^\/admin(\/[\w\-/?=&.%]*)?$/.test(h) ? h : "/admin");

export function AiAlerts({ alerts, title = "O que merece atenção agora", askBase = "/admin/ia", compact = false }: { alerts: ProactiveAlert[]; title?: string; askBase?: string; compact?: boolean }) {
  return <section aria-labelledby="ai-alertas" className="mb-4 rounded-xl border border-ad-line bg-ad-raised p-3">
    <div className="mb-2 flex flex-wrap items-baseline justify-between gap-2">
      <h2 id="ai-alertas" className="text-sm font-semibold">{title}</h2>
      <p className="text-[11px] text-ad-muted">Avisos calculados pelo servidor a partir dos dados da loja (sem IA). Nada é alterado.</p>
    </div>
    {alerts.length === 0 ? <p className="text-sm text-ad-muted">Nenhum alerta agora.</p> : (
      <ul className="grid gap-2">{alerts.map((a) => <li key={a.code} className={cn("rounded-lg border px-3 py-2 text-sm", TONE[a.severity])}>
        <div className="flex min-w-0 items-start gap-2"><Icon s={a.severity} />
          <div className="min-w-0 flex-1">
            <p className="break-words font-medium"><span className="sr-only">{LABEL[a.severity]}: </span>{a.title} <span aria-hidden="true" className="text-xs font-normal text-ad-muted">· {LABEL[a.severity]}</span></p>
            {!compact && <p className="mt-0.5 break-words text-xs text-ad-ink-2">{a.detail}</p>}
            <div className="mt-1 flex flex-wrap gap-x-4 gap-y-1 text-xs">
              <Link href={safe(a.href)} className="inline-flex min-h-11 items-center gap-1 underline underline-offset-2 sm:min-h-0">Abrir<ArrowRight aria-hidden="true" className="h-3 w-3" /></Link>
              {a.ask && <Link href={`${askBase}?q=${encodeURIComponent(a.ask)}`} className="inline-flex min-h-11 items-center gap-1 underline underline-offset-2 sm:min-h-0"><MessageSquare aria-hidden="true" className="h-3 w-3" />Perguntar ao Infinity AI</Link>}
            </div>
          </div></div>
      </li>)}</ul>)}
  </section>;
}
