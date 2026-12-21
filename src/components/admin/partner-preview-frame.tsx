"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";

export type PreviewTheme = "claro" | "escuro";

const SCHEME = /\(\s*prefers-color-scheme\s*:\s*(dark|light)\s*\)/g;
type WithRules = { cssRules?: CSSRuleList; media?: MediaList };
/** Faz as regras de tema da CÓPIA dos estilos valerem para o tema escolhido (e não para o do aparelho). A página do painel não é tocada. */
function applyTheme(doc: Document, theme: PreviewTheme, original: Map<MediaList, string>) {
  const on = "(min-width: 0px)"; const off = "(max-width: 0px)";
  const walk = (rules: CSSRuleList) => { for (const r of Array.from(rules) as unknown as WithRules[]) {
    if (r.media && r.cssRules) {
      const text = original.get(r.media) ?? r.media.mediaText;
      if (text.includes("prefers-color-scheme")) { original.set(r.media, text); r.media.mediaText = text.replace(SCHEME, (_m, s: string) => ((s === "dark") === (theme === "escuro") ? on : off)); }
    }
    if (r.cssRules?.length) walk(r.cssRules);
  } };
  for (const sheet of Array.from(doc.styleSheets)) { try { walk(sheet.cssRules); } catch { /* folha ainda carregando */ } }
}

/**
 * Uma "tela" de verdade para a prévia do painel (Arq 49 — LINK_PARCEIRO.md §19): um quadro VAZIO da própria página (sem endereço, sem rede nova, sem
 * mudar a CSP), com cópia dos estilos já carregados. Assim os componentes da loja se arrumam pela largura do quadro (390 px = celular), e dá para ver
 * o tema claro e o escuro sem mexer no aparelho. O conteúdo é `inert`: link e botão da prévia não fazem nada, e ninguém perde o que digitou.
 */
export function PreviewFrame({ width, theme, title, children }: { width: number; theme: PreviewTheme; title: string; children: React.ReactNode }) {
  const box = useRef<HTMLDivElement>(null);
  const frame = useRef<HTMLIFrameElement>(null);
  const original = useRef(new Map<MediaList, string>());
  const themeNow = useRef(theme);
  const [root, setRoot] = useState<HTMLElement | null>(null);
  const [scale, setScale] = useState(1);
  const [height, setHeight] = useState(400);

  const prepare = useCallback(() => {
    const doc = frame.current?.contentDocument;
    if (!doc?.body || doc.getElementById("previa")) return;
    doc.documentElement.lang = "pt-BR"; doc.documentElement.className = document.documentElement.className;
    original.current.clear();
    const paint = () => applyTheme(doc, themeNow.current, original.current);
    document.querySelectorAll('link[rel="stylesheet"], style').forEach((el) => { const copy = el.cloneNode(true) as HTMLElement; copy.addEventListener("load", paint); doc.head.appendChild(copy); });
    doc.body.style.margin = "0"; doc.body.style.overflow = "hidden";
    const div = doc.createElement("div"); div.id = "previa"; doc.body.appendChild(div);
    paint(); setRoot(div);
  }, []);
  useEffect(() => { prepare(); }, [prepare]);
  useEffect(() => { themeNow.current = theme; const doc = frame.current?.contentDocument; if (doc) applyTheme(doc, theme, original.current); }, [theme, root]);
  useEffect(() => {
    if (!box.current || !root) return;
    const measure = () => { const w = box.current?.clientWidth ?? 0; if (w) setScale(Math.min(1, w / width)); if (root.offsetHeight) setHeight(root.offsetHeight); };
    const ro = new ResizeObserver(measure); ro.observe(box.current); ro.observe(root); measure();
    return () => ro.disconnect();
  }, [root, width]);

  return (<div ref={box} className="w-full overflow-hidden" style={{ height: Math.ceil(height * scale) }}>
    <div className="mx-auto" style={{ width: width * scale }}>
      <iframe ref={frame} onLoad={prepare} title={title} tabIndex={-1} className="pointer-events-none block origin-top-left border-0" style={{ width, height, transform: `scale(${scale})` }} data-testid="previa-quadro" />
    </div>
    {root && createPortal(<div className="store" inert>{children}</div>, root)}
  </div>);
}
