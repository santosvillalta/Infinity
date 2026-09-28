"use client";
import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { BellRing } from "lucide-react";

/**
 * ATUALIZAÇÃO AUTOMÁTICA LEVE (Etapa 26A.6) — conversa assíncrona, não tempo real (nada de WebSocket).
 *  - `router.refresh()` a cada `intervalMs` (padrão 30 s), SÓ com a aba visível; ao voltar para a aba, atualiza na hora.
 *  - Não apaga o que a pessoa está digitando: o refresh re-renderiza o servidor e PRESERVA o estado dos componentes
 *    cliente (formulários controlados).
 *  - `marker` = algo que muda quando chega novidade (ex.: hora da última mensagem do outro lado). Mudou → aviso
 *    discreto em aria-live + contador no título da aba até a pessoa voltar a interagir.
 *  - Mesmo servidor/permissões de sempre: o refresh só relê a página (nada é enviado).
 */
export function AutoRefresh({ marker, message = "Nova mensagem", intervalMs = 30_000, className }: { marker: string; message?: string; intervalMs?: number; className?: string }) {
  const router = useRouter();
  const first = useRef(marker); const baseTitle = useRef<string | null>(null);
  const [fresh, setFresh] = useState(0);
  useEffect(() => {
    let t: ReturnType<typeof setInterval> | null = null;
    const tick = () => { if (document.visibilityState === "visible") router.refresh(); };
    const start = () => { if (!t) t = setInterval(tick, Math.max(10_000, intervalMs)); };
    const onVis = () => { if (document.visibilityState === "visible") { router.refresh(); start(); } else if (t) { clearInterval(t); t = null; } };
    start(); document.addEventListener("visibilitychange", onVis);
    return () => { if (t) clearInterval(t); document.removeEventListener("visibilitychange", onVis); };
  }, [router, intervalMs]);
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
