"use client";
import { useEffect, useRef, useState } from "react";
import { Check, Copy, X } from "lucide-react";

/** Copiar um texto (código ou endereço). Sem suporte à área de transferência, o texto continua na tela. */
export function CopyButton({ text, label, className = "st-btn st-btn-secondary min-h-11 text-sm" }: { text: string; label: string; className?: string }) {
  const [done, setDone] = useState(false);
  const copy = async () => { try { await navigator.clipboard.writeText(text); setDone(true); setTimeout(() => setDone(false), 2000); } catch { /* o texto está visível */ } };
  return <button type="button" onClick={copy} className={className}>{done ? <Check className="h-4 w-4" aria-hidden /> : <Copy className="h-4 w-4" aria-hidden />}<span aria-live="polite">{done ? "Copiado" : label}</span></button>;
}

/** "Mostrar em tela cheia": o código grande para mostrar ao motorista, sem depender de hover. Esc ou o botão fecham. */
export function FullscreenCode({ code, orderNumber }: { code: string; orderNumber: string }) {
  const [open, setOpen] = useState(false);
  const closeRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!open) return;
    closeRef.current?.focus();
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open]);
  return (<>
    <button type="button" onClick={() => setOpen(true)} className="st-btn st-btn-secondary min-h-11 text-sm">Mostrar em tela cheia</button>
    {open && <div role="dialog" aria-modal="true" aria-label="Código de retirada em tela cheia" className="fixed inset-0 z-50 flex flex-col items-center justify-center gap-6 bg-st-ink px-4 text-st-bg">
      <p className="text-lg">Pedido nº {orderNumber}</p>
      <p className="font-mono text-6xl font-bold tracking-[0.15em] tabular-nums sm:text-8xl">{code.slice(0, 3)} {code.slice(3)}</p>
      <button ref={closeRef} type="button" onClick={() => setOpen(false)} className="st-btn min-h-12 border border-current px-6"><X className="h-4 w-4" aria-hidden />Fechar</button>
    </div>}
  </>);
}
