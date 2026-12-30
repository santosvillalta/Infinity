"use client";
import { useEffect, useReducer, type ReactNode } from "react";
import Link from "next/link";
import { LogOut, ShieldCheck } from "lucide-react";

/**
 * Rodapé do menu RECOLHIDO (coluna de 64 px): "Segurança" e "Sair" só com ícone (UIUX_MENU_E_LINKS.md §9). O nome vem do `aria-label`; o rótulo visual
 * aparece no foco por teclado e no hover e cumpre a WCAG 1.4.13 (conteúdo que aparece no foco ou no hover):
 *  - sobrevoável: o rótulo mora DENTRO do invólucro que escuta o ponteiro e encosta no ícone (`pl-2`, sem vão), então dá para levar o ponteiro até ele
 *    (só mouse de verdade: o toque em tablet não abre o rótulo nem o deixa preso, e lá o gesto já é o de navegar);
 *  - dispensável: Esc o fecha sem mover o foco nem o ponteiro (ouvido na janela só enquanto aberto);
 *  - persistente: fica enquanto o foco ou o mouse ficam.
 * O estado é uma função pura (`rotuloReducer`), testada à parte. Cliente por causa do estado; a ação do servidor chega por prop.
 */
export type EstadoRotulo = { hover: boolean; foco: boolean; esc: boolean };
export type EventoRotulo = "entrou" | "saiu" | "focou" | "desfocou" | "esc";
export const rotuloInicial: EstadoRotulo = { hover: false, foco: false, esc: false };
export const rotuloAberto = (s: EstadoRotulo) => (s.hover || s.foco) && !s.esc;
/** `esc` (dispensado) vale até o foco E o mouse saírem; um novo foco ou uma nova entrada do mouse abrem de novo. */
export function rotuloReducer(s: EstadoRotulo, e: EventoRotulo): EstadoRotulo {
  switch (e) {
    case "entrou": return { ...s, hover: true };
    case "saiu": return { hover: false, foco: s.foco, esc: s.foco ? s.esc : false };
    case "focou": return { ...s, foco: true };
    case "desfocou": return { hover: s.hover, foco: false, esc: s.hover ? s.esc : false };
    case "esc": return { ...s, esc: true };
  }
}

/** Foco de teclado (`:focus-visible`); navegador antigo (Safari < 15.4, Firefox < 85) não entende o seletor: aí qualquer foco abre. */
function focoDeTeclado(el: HTMLElement) { try { return el.matches(":focus-visible"); } catch { return true; } }

function Rotulado({ rotulo, children }: { rotulo: string; children: ReactNode }) {
  const [estado, enviar] = useReducer(rotuloReducer, rotuloInicial);
  const aberto = rotuloAberto(estado);
  useEffect(() => {
    if (!aberto) return;
    const aoTecla = (e: KeyboardEvent) => { if (e.key === "Escape") enviar("esc"); };
    window.addEventListener("keydown", aoTecla);
    return () => window.removeEventListener("keydown", aoTecla);
  }, [aberto]);
  return (
    <div className="relative" onPointerEnter={(e) => { if (e.pointerType === "mouse") enviar("entrou"); }} onPointerLeave={() => enviar("saiu")}
      onFocus={(e) => { if (focoDeTeclado(e.target as HTMLElement)) enviar("focou"); }} onBlur={() => enviar("desfocou")}>
      {children}
      {aberto && (
        <span aria-hidden="true" className="absolute left-full top-1/2 z-50 -translate-y-1/2 pl-2">
          <span className="block whitespace-nowrap rounded-md border border-ad-line bg-ad-raised px-2 py-1 text-xs font-medium text-ad-ink shadow-md">{rotulo}</span>
        </span>
      )}
    </div>
  );
}

const alvo = "grid h-10 w-10 place-items-center rounded-lg text-ad-ink-2 transition-colors hover:bg-ad-raised hover:text-ad-ink";

export function AccountActionsCompact({ signOutAction }: { signOutAction: (formData: FormData) => void | Promise<void> }) {
  return (
    <div className="flex flex-col items-center gap-2">
      <Rotulado rotulo="Segurança">
        <Link href="/admin/seguranca" aria-label="Segurança" className={alvo}><ShieldCheck aria-hidden="true" className="h-4 w-4" /></Link>
      </Rotulado>
      <Rotulado rotulo="Sair">
        <form action={signOutAction} data-sign-out>
          <button type="submit" aria-label="Sair" className={alvo}><LogOut aria-hidden="true" className="h-4 w-4" /></button>
        </form>
      </Rotulado>
    </div>
  );
}
