"use client";
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { ChevronLeft, ChevronRight, X, ZoomIn, ZoomOut } from "lucide-react";
import { SafeImg } from "../safe-img";
import { photoSrcSet } from "../photo-srcset";
import { DOUBLE_TAP_MS, counterLabel, isDoubleTap, pointFraction, stepIndex, swipeDelta } from "./photo-viewer-model";

type Photo = { url: string; alt: string | null };

// Botões redondos sobre fundo escuro. O `.store :focus-visible` global desenha contorno escuro e raio de 6 px: aqui precisa
// ser claro e continuar redondo (`!` vence a regra global, que não está em camada).
const ROUND = "inline-flex h-11 w-11 items-center justify-center rounded-full bg-white/15 text-white transition-colors hover:bg-white/25 focus-visible:rounded-full! focus-visible:outline-2! focus-visible:outline-offset-2! focus-visible:outline-white!";

/**
 * Foto ampliada em tela cheia (pedido do dono, 17/11/2026). Sem biblioteca: janela nativa `<dialog>` aberta com `showModal()`,
 * que já dá foco preso, fundo inerte e tecla Esc. Só existe no DOM depois de aberta — a foto grande não pesa na página
 * (a loja guarda uma versão por foto: é a mesma URL da galeria, já em cache).
 *
 * - fechar: X, Esc, toque fora da foto e botão Voltar do celular (uma entrada de histórico é criada ao abrir e desfeita ao
 *   fechar por qualquer outro caminho, para o Voltar não "prender" nem sair da página);
 * - navegar: setas na tela, ← →, deslizar o dedo; "2 de 5";
 * - zoom: botão de lupa, duplo clique/toque (2× no computador, 2,5× no celular, com rolagem para ver as bordas) e a pinça nativa do celular.
 */
export function PhotoViewer({ images, index, name, onIndexChange, onClose }: {
  images: Photo[]; index: number; name: string; onIndexChange: (i: number) => void; onClose: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const closeBtn = useRef<HTMLButtonElement>(null);
  const scroller = useRef<HTMLDivElement>(null);
  const [zoomed, setZoomed] = useState(false);
  const zoomAt = useRef({ fx: 0.5, fy: 0.5 });
  const pushed = useRef(false), popped = useRef(false), closing = useRef(false), finished = useRef(false);
  const down = useRef<{ x: number; y: number; type: string } | null>(null);
  const lastTap = useRef<{ t: number; x: number; y: number } | null>(null);
  const lastType = useRef("mouse");
  const closeTimer = useRef<number | undefined>(undefined);
  const backTimer = useRef<number | undefined>(undefined);   // prazo de 400 ms do Voltar: guardado para ser limpo ao desmontar   // toque na área vazia: espera o possível 2º toque antes de fechar

  const total = images.length, many = total > 1;
  const photo = images[index];

  const finish = useCallback(() => { if (finished.current) return; finished.current = true; onClose(); }, [onClose]);
  // Fecha por qualquer caminho. Se abrimos uma entrada de histórico, é ela que sai (history.back → popstate → finish).
  const requestClose = useCallback(() => {
    if (closing.current) return;
    closing.current = true;
    if (pushed.current && !popped.current) { window.history.back(); backTimer.current = window.setTimeout(finish, 400); }   // 400 ms: garante o fechamento se o popstate não vier
    else finish();
  }, [finish]);

  // abre como modal, trava a rolagem do fundo e liga o botão Voltar
  useEffect(() => {
    const d = ref.current; if (!d) return;
    if (!d.open) d.showModal();
    closeBtn.current?.focus();
    const html = document.documentElement, body = document.body;
    const prev = { h: html.style.overflow, b: body.style.overflow };
    html.style.overflow = "hidden"; body.style.overflow = "hidden";
    if (!pushed.current) { window.history.pushState({ infPhotoViewer: true }, ""); pushed.current = true; }   // sem URL nova: só uma marca para o Voltar
    const onPop = () => { popped.current = true; closing.current = true; finish(); };
    window.addEventListener("popstate", onPop);
    return () => { window.clearTimeout(closeTimer.current); window.clearTimeout(backTimer.current); window.removeEventListener("popstate", onPop); html.style.overflow = prev.h; body.style.overflow = prev.b; };
  }, [finish]);

  const go = useCallback((delta: number) => { setZoomed(false); onIndexChange(stepIndex(index, delta, total)); }, [index, total, onIndexChange]);

  // aquece as vizinhas só depois de aberto (nunca na carga da página)
  useEffect(() => {
    if (!many) return;
    for (const d of [-1, 1]) { const n = images[stepIndex(index, d, total)]; if (n) new Image().src = n.url; }
  }, [index, many, images, total]);

  // ao ampliar, centraliza o zoom no ponto tocado; ao reduzir volta ao topo
  useLayoutEffect(() => {
    const s = scroller.current; if (!s) return;
    if (zoomed) { s.scrollLeft = zoomAt.current.fx * s.scrollWidth - s.clientWidth / 2; s.scrollTop = zoomAt.current.fy * s.scrollHeight - s.clientHeight / 2; }
    else { s.scrollLeft = 0; s.scrollTop = 0; }
  }, [zoomed]);

  const toggleZoom = (e?: { clientX: number; clientY: number }) => {
    const s = scroller.current;
    window.clearTimeout(closeTimer.current);
    if (!zoomed && s) {
      const r = s.getBoundingClientRect();
      zoomAt.current = e ? { fx: pointFraction(e.clientX - r.left, r.width), fy: pointFraction(e.clientY - r.top, r.height) } : { fx: 0.5, fy: 0.5 };
    }
    setZoomed((z) => !z);
  };

  return (<dialog ref={ref} aria-label={`Foto ampliada: ${photo?.alt ?? name}`}
    onCancel={(e) => { e.preventDefault(); requestClose(); }}
    onClose={() => requestClose()}
    onKeyDown={(e) => {
      if (!many || zoomed) return;      // aproximada: as setas rolam a foto (palco focável); trocar de foto é pelos botões
      if (e.key === "ArrowRight") { e.preventDefault(); go(1); }
      if (e.key === "ArrowLeft") { e.preventDefault(); go(-1); }
    }}
    className="fixed inset-0 m-0 h-dvh max-h-none w-screen max-w-none overflow-hidden border-0 bg-black p-0 text-white backdrop:bg-black">
    <div className="flex h-full flex-col">
      <div className="flex items-center justify-between gap-3 px-3 pb-2 pt-[max(0.75rem,env(safe-area-inset-top))] sm:px-4">
        <p role="status" aria-live="polite" className="min-w-0 truncate text-sm font-medium text-white/90">{many ? counterLabel(index, total) : ""}</p>
        <div className="flex shrink-0 gap-2">
          <button type="button" onClick={() => toggleZoom()} aria-label={zoomed ? "Afastar foto" : "Aproximar foto"} className={ROUND}>
            {zoomed ? <ZoomOut className="h-5 w-5" aria-hidden /> : <ZoomIn className="h-5 w-5" aria-hidden />}</button>
          <button ref={closeBtn} type="button" onClick={requestClose} aria-label="Fechar foto ampliada" className={ROUND}><X className="h-5 w-5" aria-hidden /></button>
        </div>
      </div>

      <div className="relative min-h-0 flex-1">
        <div ref={scroller} data-testid="photo-viewer-stage" tabIndex={zoomed ? 0 : -1} {...(zoomed ? { role: "region", "aria-label": "Foto aproximada: use as setas para ver as bordas" } : {})}
          className={`absolute inset-0 overscroll-contain ${zoomed ? "overflow-auto touch-pan-x touch-pan-y touch-pinch-zoom" : "overflow-hidden touch-pan-y touch-pinch-zoom"}`}
          onPointerDown={(e) => { lastType.current = e.pointerType; down.current = { x: e.clientX, y: e.clientY, type: e.pointerType }; }}
          onPointerUp={(e) => {
            const d = down.current; down.current = null;
            if (!d || d.type === "mouse") return;                         // mouse: só duplo clique (abaixo)
            // com a página aproximada pela pinça, arrastar é rolar a foto, não trocar de foto
            if (!zoomed && many && !((window.visualViewport?.scale ?? 1) > 1.02)) { const s = swipeDelta(e.clientX - d.x, e.clientY - d.y); if (s !== 0) { lastTap.current = null; go(-s); return; } }
            const now = { t: Date.now(), x: e.clientX, y: e.clientY };
            if (isDoubleTap(lastTap.current, now)) { lastTap.current = null; toggleZoom(e); }
            else lastTap.current = now;
          }}
          onPointerCancel={() => { down.current = null; }}
          onDoubleClick={(e) => { if (lastType.current === "mouse") toggleZoom(e); }}>
          {/* a área vazia em volta da foto fecha ao tocar; a foto em si, não */}
          <div className={`flex items-center justify-center ${zoomed ? "h-[250%] w-[250%] sm:h-[200%] sm:w-[200%]" : "h-full w-full"}`}
            onClick={(e) => {
              if (e.target !== e.currentTarget || zoomed) return;
              // mouse fecha na hora; toque espera o duplo toque (que aproxima) antes de fechar
              if (lastType.current === "mouse") requestClose();
              else { window.clearTimeout(closeTimer.current); closeTimer.current = window.setTimeout(requestClose, DOUBLE_TAP_MS + 40); }
            }}>
            {photo && <SafeImg key={photo.url} src={photo.url} srcSet={zoomed ? undefined : photoSrcSet(photo.url, 1280, 1280)} sizes={zoomed ? undefined : "100vw"} alt={photo.alt ?? name} draggable={false}
              className={`select-none ${zoomed ? "h-full w-full cursor-zoom-out object-contain" : "max-h-full max-w-full cursor-zoom-in object-contain"}`}
              fallback={<p className="max-w-xs px-6 text-center text-sm text-white/80">Não foi possível carregar esta foto. Feche e tente de novo.</p>} />}
          </div>
        </div>
        {many && <>
          <button type="button" onClick={() => go(-1)} aria-label="Foto anterior" className={`${ROUND} absolute left-2 top-1/2 -translate-y-1/2 sm:left-4`}><ChevronLeft className="h-6 w-6" aria-hidden /></button>
          <button type="button" onClick={() => go(1)} aria-label="Próxima foto" className={`${ROUND} absolute right-2 top-1/2 -translate-y-1/2 sm:right-4`}><ChevronRight className="h-6 w-6" aria-hidden /></button>
        </>}
      </div>
      <p className="px-4 pb-[max(0.75rem,env(safe-area-inset-bottom))] pt-2 text-center text-xs text-white/70">
        <span className="[@media(pointer:coarse)]:hidden">Duplo clique na foto para aproximar{many ? " · setas ← → para trocar" : ""} · Esc para fechar</span>
        <span className="hidden [@media(pointer:coarse)]:inline">Toque duas vezes ou use a pinça para aproximar{many ? " · deslize para trocar" : ""}</span>
      </p>
    </div>
  </dialog>);
}
