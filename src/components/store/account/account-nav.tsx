"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef } from "react";
import { FileLock2, Headset, LayoutGrid, LogOut, MessageSquareText, Package, ShieldCheck, Star, UserRound } from "lucide-react";
import { logoutAction } from "@/app/(storefront)/entrar/actions";

const ITEMS = [
  { href: "/minha-conta", label: "Visão geral", Icon: LayoutGrid, match: (p: string) => p === "/minha-conta" },
  { href: "/minha-conta/pedidos", label: "Meus pedidos", Icon: Package, match: (p: string) => p.startsWith("/minha-conta/pedidos") },
  { href: "/minha-conta/suporte", label: "Atendimento", Icon: Headset, match: (p: string) => p.startsWith("/minha-conta/suporte") },
  // PR 2: as perguntas públicas que a pessoa fez nos produtos (ver a resposta e apagar)
  // PR 3: avaliar os produtos recebidos e editar/apagar as próprias avaliações
  { href: "/minha-conta/avaliacoes", label: "Avaliações", Icon: Star, match: (p: string) => p.startsWith("/minha-conta/avaliacoes") },
  { href: "/minha-conta/perguntas", label: "Perguntas", Icon: MessageSquareText, match: (p: string) => p.startsWith("/minha-conta/perguntas") },
  { href: "/minha-conta/dados", label: "Meus dados", Icon: UserRound, match: (p: string) => p.startsWith("/minha-conta/dados") },
  { href: "/minha-conta/seguranca", label: "Segurança", Icon: ShieldCheck, match: (p: string) => p.startsWith("/minha-conta/seguranca") },
  // LGPD, PR-L3 (R-08 §15): baixar os dados, trocar o e-mail, excluir a conta
  { href: "/minha-conta/privacidade", label: "Privacidade", Icon: FileLock2, match: (p: string) => p.startsWith("/minha-conta/privacidade") },
];

/**
 * Navegação curta da conta: abas roláveis no celular, coluna no desktop. "Sair" é POST (server action).
 * Etapa 26: "Atendimento" mostra um ponto + texto para leitor de tela quando há resposta nova (sem piscar).
 * 26A: o ponto é o indicador GLOBAL — some ao abrir a lista (persistido no servidor); cada conversa segue "Nova resposta".
 * Lote L6 (docs/03-funcionalidades/UIUX_L6_CONTA_NO_CELULAR.md): no celular a fileira rola sozinha até a aba ativa (só na horizontal:
 * a página não pula) e as bordas ganham um degradê que mostra que dá para rolar.
 */
export function AccountNav({ supportUnread = 0 }: { supportUnread?: number }) {
  const pathname = usePathname() ?? "";
  const faixa = useRef<HTMLElement>(null);
  useEffect(() => {
    const el = faixa.current; const ativo = el?.querySelector<HTMLElement>('[aria-current="page"]');
    if (!el || !ativo || el.scrollWidth <= el.clientWidth) return;                    // computador: coluna, nada a rolar
    el.scrollTo({ left: Math.max(0, ativo.offsetLeft - (el.clientWidth - ativo.offsetWidth) / 2) });
  }, [pathname]);
  return (<nav ref={faixa} aria-label="Minha conta" className="relative -mx-4 overflow-x-auto px-4 [mask-image:linear-gradient(to_right,transparent,#000_1rem,#000_calc(100%-2rem),transparent)] lg:mx-0 lg:overflow-visible lg:px-0 lg:[mask-image:none]">
    <ul className="flex gap-2 lg:flex-col lg:gap-1">
      {ITEMS.map(({ href, label, Icon, match }) => {
        // na própria LISTA o global já está "visto" (o servidor grava nesta visita; o layout pode ter contado antes)
        const onInbox = pathname === "/minha-conta/suporte";
        const dot = href === "/minha-conta/suporte" && supportUnread > 0 && !onInbox; const on = match(pathname);
        return (<li key={href} className="shrink-0"><Link href={href} aria-current={on ? "page" : undefined} prefetch={href === "/minha-conta/suporte" ? false : undefined}
          // `relative`: o texto sr-only (absoluto) fica DENTRO da faixa rolável — sem isso ele esticava a página em 320 px
          className={`relative flex min-h-11 items-center gap-2.5 whitespace-nowrap rounded-full px-4 text-sm font-medium transition-colors lg:rounded-xl ${on ? "bg-st-ink text-st-bg" : "bg-st-soft text-st-ink hover:bg-st-line lg:bg-transparent"}`}>
          <Icon className="h-4 w-4" aria-hidden />{label}
          {dot && <><span aria-hidden className="h-2 w-2 rounded-full" style={{ background: "var(--st-rgb)" }} data-testid="suporte-nova-resposta" />
            <span className="sr-only">{supportUnread === 1 ? "(1 resposta nova)" : `(${supportUnread} respostas novas)`}</span></>}
        </Link></li>); })}
      <li className="shrink-0 lg:mt-3 lg:border-t lg:border-st-line lg:pt-3"><form action={logoutAction}>
        <button className="flex min-h-11 items-center gap-2.5 whitespace-nowrap rounded-full px-4 text-sm font-medium text-st-muted hover:text-st-ink lg:rounded-xl"><LogOut className="h-4 w-4" aria-hidden />Sair</button></form></li>
    </ul>
  </nav>);
}
