import Link from "next/link";
import { AccountActionsCompact } from "./account-actions-compact";

/**
 * "Segurança" e "Sair" do rodapé da barra lateral do painel (docs/03-funcionalidades/UIUX_MENU_E_LINKS.md §8 e §9). Componente de SERVIDOR:
 * a ação do servidor chega por prop (`signOutAction`) e o formulário de saída mora aqui (expandido) ou no componente de cliente do recolhido, um só em cada modo.
 *  - Expandido (e na gaveta do celular): dois links de texto no estilo único (`ui-link`); "Sair" é o botão do formulário, só com a aparência de link.
 *  - Recolhido (coluna de 64 px, ~40 px úteis): o texto não cabia e saía cortado; vira dois botões-ícone de 40 × 40 px com `aria-label` e um rótulo visual
 *    no foco por teclado e no hover que cumpre a WCAG 1.4.13 (`account-actions-compact.tsx`).
 */
export function AccountActions({ signOutAction, compact = false }: { signOutAction: (formData: FormData) => void | Promise<void>; compact?: boolean }) {
  if (compact) return <AccountActionsCompact signOutAction={signOutAction} />;
  return (
    <div className="flex items-center gap-3">
      {/* B1: a própria segurança (2 etapas, códigos, sessões) — para qualquer papel */}
      <Link href="/admin/seguranca" className="ui-link">Segurança</Link>
      <form action={signOutAction} data-sign-out><button type="submit" className="ui-link">Sair</button></form>
    </div>
  );
}
