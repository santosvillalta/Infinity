import Link from "next/link";
import { ArrowRight, LinkIcon, MessageCircle } from "lucide-react";

/**
 * Lote L5 (docs/03-funcionalidades/UIUX_L5_INSTITUCIONAIS_E_ERROS.md): aviso de "link que não vale mais" (links dos e-mails da conta).
 * A frase é de cada página (vem em `children`, igual à de antes); aqui só entram o ícone e duas saídas — ninguém fica num beco.
 */
export function ExpiredLinkNotice({ children }: { children: React.ReactNode }) {
  return (<div>
    <span className="grid h-11 w-11 place-items-center rounded-xl bg-st-soft"><LinkIcon className="h-5 w-5 text-st-muted" aria-hidden /></span>
    <div className="mt-4 text-sm text-st-muted">{children}</div>
    <div className="mt-6 flex flex-wrap gap-2">
      <Link href="/" className="st-btn st-btn-primary">Ir para a loja<ArrowRight className="st-shift h-4 w-4" aria-hidden /></Link>
      <Link href="/institucional/contato" className="st-btn st-btn-secondary"><MessageCircle className="h-4 w-4" aria-hidden />Falar com o atendimento</Link>
    </div>
  </div>);
}
