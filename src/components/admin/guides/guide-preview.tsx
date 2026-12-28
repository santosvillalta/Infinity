"use client";
import { useEffect, useRef, useState } from "react";
import { Maximize2, Menu, Search, ShoppingBag, User, X } from "lucide-react";
import { BrandLogo } from "@/components/store/brand";
import { GuideArticle } from "@/components/store/guides/guide-article";
import { GuideCard } from "@/components/store/guides/guide-card";
import { linkBlocks, type GuideDoc, type ResolvedLink } from "@/modules/guides/guides.model";
import type { GuideTargets } from "@/modules/guides/guides.service";
import type { GuideTexts } from "@config/guides";
import { PreviewFrame, type PreviewTheme } from "../partner-preview-frame";
import { Button, Card } from "../ui";
import { Segmented, targetHref } from "./shared";

/** Prévia ao vivo: o que está na tela agora (mesmo sem salvar), desenhado com os componentes da própria loja. Nada é publicado aqui. */
export function GuidePreview({ doc, targets, texts, others }: { doc: GuideDoc; targets: GuideTargets; texts: GuideTexts; others: ResolvedLink[] }) {
  const [view, setView] = useState<"pagina" | "cartao">("pagina");
  const [device, setDevice] = useState<"celular" | "computador">("celular");
  const [theme, setTheme] = useState<PreviewTheme>("claro");
  const [open, setOpen] = useState(false);
  const panel = useRef<HTMLDivElement>(null);
  useEffect(() => { if (window.matchMedia("(prefers-color-scheme: dark)").matches) setTheme("escuro"); }, []);
  // aberta por cima: Esc fecha e a página de trás não rola
  useEffect(() => {
    if (!open) return;
    const root = document.documentElement; const before = root.style.overflow; root.style.overflow = "hidden";
    panel.current?.querySelector<HTMLElement>("[data-fechar]")?.focus();
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    document.addEventListener("keydown", onKey);
    return () => { root.style.overflow = before; document.removeEventListener("keydown", onKey); };
  }, [open]);

  return (<Card className={open ? "fixed inset-0 z-[60] overflow-y-auto rounded-none bg-ad-base p-3 md:p-6" : "p-3 sm:p-4"}>
    <div ref={panel} className="mx-auto grid max-w-5xl grid-cols-1 gap-2" role="region" aria-label="Prévia ao vivo">
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-base font-semibold">Prévia ao vivo</h2>
        {open ? <Button type="button" variant="secondary" size="sm" data-fechar onClick={() => setOpen(false)}><X className="h-4 w-4" aria-hidden />Fechar</Button>
          : <Button type="button" variant="secondary" size="sm" onClick={() => setOpen(true)}><Maximize2 className="h-4 w-4" aria-hidden />Ampliar</Button>}
      </div>
      <p className="text-xs text-ad-muted"><strong className="text-ad-ink">Só prévia: nada foi publicado.</strong> Mostra o que está na tela agora, mesmo sem salvar.</p>
      <Segmented label="O que ver" value={view} onChange={setView} options={[["pagina", "Página"], ["cartao", "Cartão na lista"]]} />
      <Segmented label="Aparelho" value={device} onChange={setDevice} options={[["celular", "Celular"], ["computador", "Computador"]]} className="max-lg:hidden" />
      <Segmented label="Tema" value={theme} onChange={setTheme} options={[["claro", "Claro"], ["escuro", "Escuro"]]} />
      <div className={`overflow-x-hidden overflow-y-auto rounded-lg border border-ad-line ${open ? "" : "max-h-[65vh]"}`}>
        <PreviewFrame width={device === "celular" ? 390 : 1100} theme={theme} title="Prévia do guia">
          <div className="flex items-center justify-between gap-3 px-4 pt-3">
            <Menu className="h-5 w-5" aria-hidden /><BrandLogo className="h-8 w-auto" /><span className="flex gap-3"><User className="h-5 w-5" aria-hidden /><ShoppingBag className="h-5 w-5" aria-hidden /></span>
          </div>
          <div className="mx-4 mt-3 flex items-center gap-2 rounded-full bg-st-soft px-4 py-2.5 text-sm text-st-muted"><Search className="h-4 w-4" aria-hidden />Busque por produto ou código</div>
          <div className="st-rgb-line mt-3" />
          <div className="st-page">
            {view === "pagina"
              ? <article className="mx-auto w-full max-w-3xl py-4"><GuideArticle doc={doc} blocks={linkBlocks(doc.blocks, (t) => targetHref(targets, t))} answerLabel={texts.answerLabel} othersTitle={texts.othersTitle} others={others} /></article>
              : <div className="mx-auto w-full max-w-3xl py-4"><GuideCard href={`/guias/${doc.slug}`} kind={doc.kind} title={doc.cardTitle} summary={doc.cardSummary} readLabel={texts.readLabel} /></div>}
          </div>
        </PreviewFrame>
      </div>
    </div>
  </Card>);
}
