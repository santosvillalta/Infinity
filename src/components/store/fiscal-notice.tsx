import Link from "next/link";
import { FileText } from "lucide-react";
import { SUPPORT_PAGE_PATH, fiscalNotice } from "@/lib/fiscal-notice";

/**
 * Aviso "nota fiscal sob pedido" (texto único em `@/lib/fiscal-notice`). WhatsApp só quando configurado; a página de
 * Atendimento sempre. Sem estado: serve em página do servidor e dentro do checkout (cliente).
 * `newTab`: no checkout, Atendimento abre em outra aba para não tirar o cliente do pedido em andamento (revisão do PR #35).
 */
export function FiscalNotice({ whatsappUrl, newTab = false, className = "" }: { whatsappUrl: string | null | undefined; newTab?: boolean; className?: string }) {
  const away = <span className="sr-only"> (abre em nova aba)</span>;
  return (<p className={`flex items-start gap-2 text-sm text-st-muted ${className}`} data-testid="aviso-nota-fiscal">
    <FileText className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
    <span><span className="font-medium text-st-ink">{fiscalNotice.lead}</span> {fiscalNotice.body} {fiscalNotice.ask}{" "}
      {whatsappUrl && <><a href={whatsappUrl} target="_blank" rel="noopener noreferrer" className="underline underline-offset-4 hover:text-st-ink">pelo WhatsApp{away}</a>{" "}ou{" "}</>}
      <Link href={SUPPORT_PAGE_PATH} {...(newTab ? { target: "_blank", rel: "noopener" } : {})} className="underline underline-offset-4 hover:text-st-ink">na página de Atendimento{newTab && away}</Link>, {fiscalNotice.tail}</span>
  </p>);
}
