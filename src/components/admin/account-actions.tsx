import Link from "next/link";
import { LogOut, ShieldCheck } from "lucide-react";

/**
 * "Segurança" e "Sair" do rodapé da barra lateral do painel (docs/03-funcionalidades/UIUX_MENU_E_LINKS.md §8 e §9). Componente de SERVIDOR:
 * a ação do servidor chega por prop (`signOutAction`) e o formulário de saída mora aqui, num lugar só.
 *  - Expandido (e na gaveta do celular): dois links de texto no estilo único (`ui-link`); "Sair" é o botão do formulário, só com a aparência de link.
 *  - Recolhido (coluna de 64 px, 40 px úteis): o texto não cabia e saía cortado; vira dois botões-ícone de 40 × 40 px com `aria-label`, e o rótulo
 *    visual aparece no FOCO por teclado e ao passar o mouse (`aria-hidden`: o nome já vem do `aria-label`, sem leitura dupla).
 */
const alvo = "group relative grid h-10 w-10 place-items-center rounded-lg text-ad-ink-2 transition-colors hover:bg-ad-raised hover:text-ad-ink";
const rotulo = "pointer-events-none absolute left-full top-1/2 z-50 ml-2 hidden -translate-y-1/2 whitespace-nowrap rounded-md border border-ad-line bg-ad-raised px-2 py-1 text-xs font-medium text-ad-ink shadow-md group-hover:block group-focus-visible:block";

export function AccountActions({ signOutAction, compact = false }: { signOutAction: (formData: FormData) => void | Promise<void>; compact?: boolean }) {
  if (!compact) {
    return (
      <div className="flex items-center gap-3">
        {/* B1: a própria segurança (2 etapas, códigos, sessões) — para qualquer papel */}
        <Link href="/admin/seguranca" className="ui-link">Segurança</Link>
        <form action={signOutAction}><button type="submit" className="ui-link">Sair</button></form>
      </div>
    );
  }
  return (
    <div className="flex flex-col items-center gap-1">
      <Link href="/admin/seguranca" aria-label="Segurança" className={alvo}>
        <ShieldCheck aria-hidden="true" className="h-4 w-4" />
        <span aria-hidden="true" className={rotulo}>Segurança</span>
      </Link>
      <form action={signOutAction}>
        <button type="submit" aria-label="Sair" className={alvo}>
          <LogOut aria-hidden="true" className="h-4 w-4" />
          <span aria-hidden="true" className={rotulo}>Sair</span>
        </button>
      </form>
    </div>
  );
}
