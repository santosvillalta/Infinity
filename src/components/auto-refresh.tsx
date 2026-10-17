"use client";
import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { BellRing } from "lucide-react";
import { autoRefreshAllowed } from "./auto-refresh-idle";

/**
 * ATUALIZAÇÃO AUTOMÁTICA LEVE (Etapa 26A.6) — conversa assíncrona, não tempo real (nada de WebSocket).
 *  - `router.refresh()` a cada `intervalMs` (padrão 30 s), SÓ com a aba visível; ao voltar para a aba, atualiza na hora.
 *  - Não apaga o que a pessoa está digitando: o refresh re-renderiza o servidor e PRESERVA o estado dos componentes
 *    cliente (formulários controlados).
 *  - `marker` = algo que muda quando chega novidade (ex.: hora da última mensagem do outro lado). Mudou → aviso
 *    discreto em aria-live + contador no título da aba até a pessoa voltar a interagir.
 *  - Mesmo servidor/permissões de sempre: o refresh só relê a página (nada é enviado).
 *  - Revisão do #69 (P-6): PARA depois de 25 min sem tecla/toque/clique (abaixo dos 30 min de sessão parada do painel) — uma aba
 *    esquecida não mantém a sessão viva; volta na próxima interação.
 */
export function AutoRefresh({ marker, message = "Nova mensagem", intervalMs = 30_000, className, stopWhenIdle = false }: { marker: string; message?: string; intervalMs?: number; className?: string;
  /** painel (2ª revisão do #69, N-13): para depois de um tempo sem interação; na conta do cliente a atualização continua */
  stopWhenIdle?: boolean }) {
  const router = useRouter();
  const first = useRef(marker); const baseTitle = useRef<string | null>(null);
  const [fresh, setFresh] = useState(0);
  useEffect(() => {
    let t: ReturnType<typeof setInterval> | null = null;
    let lastInteraction = Date.now();
    const active = () => !stopWhenIdle || autoRefreshAllowed(lastInteraction, Date.now());
    const tick = () => { if (document.visibilityState === "visible" && active()) router.refresh(); };
    const start = () => { if (!t) t = setInterval(tick, Math.max(10_000, intervalMs)); };
    const onVis = () => { if (document.visibilityState === "visible") { if (active()) router.refresh(); start(); } else if (t) { clearInterval(t); t = null; } };
    const touched = () => { const parado = !active(); lastInteraction = Date.now(); if (parado && document.visibilityState === "visible") router.refresh(); };
    start(); document.addEventListener("visibilitychange", onVis);
    for (const ev of ["pointerdown", "keydown"] as const) window.addEventListener(ev, touched, { passive: true });
    return () => { if (t) clearInterval(t); document.removeEventListener("visibilitychange", onVis); for (const ev of ["pointerdown", "keydown"] as const) window.removeEventListener(ev, touched); };
  }, [router, intervalMs, stopWhenIdle]);
  useEffect(() => {
    if (marker === first.current) return;
    first.current = marker; setFresh((n) => n + 1);
  }, [marker]);
  useEffect(() => {
    if (baseTitle.current === null) baseTitle.current = document.title;
    document.title = fresh > 0 ? `(${fresh}) ${baseTitle.current}` : baseTitle.current;
    if (!fresh) return;
    const clear = () => setFresh(0);
    window.addEventListener("pointerdown", clear, { once: true }); window.addEventListener("keydown", clear, { once: true });
    return () => { window.removeEventListener("pointerdown", clear); window.removeEventListener("keydown", clear); };
  }, [fresh]);
  return (<div aria-live="polite" className={className}>
    {fresh > 0 && <p className="inline-flex items-center gap-2 rounded-full border border-current/20 px-3 py-1 text-xs font-medium"><BellRing aria-hidden="true" className="h-3.5 w-3.5" />{message}{fresh > 1 ? ` (${fresh})` : ""}</p>}
  </div>);
}
