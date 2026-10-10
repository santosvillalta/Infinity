"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import { ArrowRight } from "lucide-react";

/**
 * Barra fixa do celular (total + ação principal). Só aparece enquanto o bloco de resumo `targetId` está FORA da tela
 * — nunca duplica o botão visível nem cobre o resumo; a página reserva o espaço dela (`pb-24 lg:pb-0`). safe-area respeitada.
 */
export function StickyTotalBar({ targetId, label, valueText, href, cta }: { targetId: string; label: string; valueText: string; href: string; cta: string }) {
  const [show, setShow] = useState(false);
  useEffect(() => {
    const el = document.getElementById(targetId); if (!el || typeof IntersectionObserver === "undefined") return;
    const io = new IntersectionObserver(([e]) => setShow(!e.isIntersecting), { threshold: 0 });
    io.observe(el); return () => io.disconnect();
  }, [targetId]);
  if (!show) return null;
  // `st-buybar`: o WhatsApp flutuante sobe acima desta barra no celular (globals.css), como na página de produto
  return (<div className="st-buybar fixed inset-x-0 bottom-0 z-40 border-t border-st-line bg-st-surface/95 px-4 pb-[calc(0.75rem+env(safe-area-inset-bottom))] pt-3 backdrop-blur lg:hidden">
    <div className="mx-auto flex max-w-xl items-center gap-3">
      <div className="min-w-0 flex-1"><p className="truncate text-xs text-st-muted">{label}</p><p className="text-lg font-semibold leading-tight tabular-nums">{valueText}</p></div>
      <Link href={href} className="st-btn st-btn-primary min-h-12 shrink-0 px-5">{cta}<ArrowRight className="h-4 w-4" aria-hidden /></Link>
    </div>
  </div>);
}
