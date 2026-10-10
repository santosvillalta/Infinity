"use client";
import { useEffect, useState } from "react";
import { CheckCircle2, X } from "lucide-react";

/**
 * Aviso de SUCESSO flutuante (26A.6): fixo no canto (não empurra o layout), anunciado por aria-live, fecha no botão.
 * Tira `msg`/`ok` da URL (replaceState) para recarregar/atualizar não repetir a mensagem. O texto vem do SERVIDOR
 * (backWith) e é renderizado como texto (React escapa). Erros NÃO vêm aqui: ficam no lugar, em destaque (Feedback).
 */
export function SuccessToast({ text }: { text: string }) {
  const [open, setOpen] = useState(true);
  useEffect(() => {
    try {
      const u = new URL(window.location.href);
      if (u.searchParams.has("msg") || u.searchParams.has("ok")) { u.searchParams.delete("msg"); u.searchParams.delete("ok"); window.history.replaceState(window.history.state, "", `${u.pathname}${u.search}${u.hash}`); }
    } catch { /* sem history: segue */ }
  }, []);
  if (!open) return null;
  // no celular fica ACIMA da barra de atalhos do painel (shell.tsx, < md): o aviso só fecha no botão
  return (<div role="status" aria-live="polite" className="fixed inset-x-3 bottom-[calc(4.25rem+env(safe-area-inset-bottom))] z-50 mx-auto md:bottom-3 flex max-w-md items-start gap-2 rounded-xl border border-ad-success/30 bg-ad-raised p-3 text-sm shadow-xl sm:left-auto sm:right-4 sm:mx-0">
    <CheckCircle2 aria-hidden="true" className="mt-0.5 h-4 w-4 shrink-0 text-ad-success" />
    <p className="min-w-0 flex-1 break-words">{text}</p>
    <button type="button" onClick={() => setOpen(false)} aria-label="Fechar aviso" className="grid h-8 w-8 shrink-0 place-items-center rounded-lg hover:bg-ad-subtle"><X aria-hidden="true" className="h-4 w-4" /></button>
  </div>);
}
