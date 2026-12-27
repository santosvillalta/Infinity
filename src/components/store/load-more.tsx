"use client";
import { useEffect } from "react";
import Link from "next/link";

/**
 * "Ver mais projetos" com foco (revisão r262 B-2): o link continua um `<Link>` comum (`?pagina=N`, funciona sem JavaScript);
 * ao clicar marca-se QUAL item deve receber o foco e, quando a lista nova chega, o foco vai ao link do 1º cartão novo.
 * Sem isso, na última página o botão some e o foco cai no <body> (teclado e leitor de tela perdem o lugar).
 * A marca vale poucos segundos: navegação que falhou não rouba o foco numa visita futura.
 */
let pending: { id: string; at: number } | null = null;
export function setPendingFocus(id: string) { pending = { id, at: Date.now() }; }
export function takePendingFocus(): string | null {
  const p = pending; pending = null;
  return p && Date.now() - p.at < 10_000 ? p.id : null;
}

export function LoadMoreLink({ href, targetId, className, children }: { href: string; targetId: string; className?: string; children: React.ReactNode }) {
  return <Link href={href} scroll={false} className={className} onClick={() => setPendingFocus(targetId)}>{children}</Link>;
}

/** Montado na lista: a cada mudança de quantidade mostrada, se houve clique em "Ver mais", foca o 1º cartão novo. */
export function FocusAfterLoadMore({ shown }: { shown: number }) {
  useEffect(() => {
    const id = takePendingFocus();
    if (!id) return;
    const item = document.getElementById(id);
    if (!item) return;
    const target = document.querySelector<HTMLElement>(`#${id} a`) ?? item;
    if (target === item) item.tabIndex = -1;
    target.focus({ preventScroll: true });
    target.scrollIntoView({ block: "nearest" });
  }, [shown]);
  return null;
}
