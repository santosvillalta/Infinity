import Link from "next/link";
import { FileText } from "lucide-react";
import { SUPPORT_PAGE_PATH, fiscalNotice } from "@/lib/fiscal-notice";

/**
 * Aviso "nota fiscal sob pedido" (texto único em `@/lib/fiscal-notice`). WhatsApp só quando configurado; a página de
 * Atendimento sempre. Sem estado: serve em página do servidor e dentro do checkout (cliente).
 */
export function FiscalNotice({ whatsappUrl, className = "" }: { whatsappUrl: string | null | undefined; className?: string }) {
  return (<p className={`flex items-start gap-2 text-sm text-st-muted ${className}`} data-testid="aviso-nota-fiscal">
    <FileText className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
    <span><span className="font-medium text-st-ink">{fiscalNotice.lead}</span> {fiscalNotice.body} {fiscalNotice.ask}{" "}
      {whatsappUrl && <><a href={whatsappUrl} target="_blank" rel="noopener noreferrer" className="underline underline-offset-4 hover:text-st-ink">pelo WhatsApp</a>{" "}ou{" "}</>}
      <Link href={SUPPORT_PAGE_PATH} className="underline underline-offset-4 hover:text-st-ink">na página de Atendimento</Link>, {fiscalNotice.tail}</span>
  </p>);
}
