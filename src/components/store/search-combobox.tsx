"use client";
import { photoVariantUrl } from "./photo-srcset";
import { useEffect, useId, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { FolderOpen, Search, Tag } from "lucide-react";
import { sendAnalytics } from "./track-event";

/**
 * Busca do cabeçalho com sugestões (24B.2.5) — padrão ARIA 1.2 "combobox + listbox" com aria-activedescendant.
 * Teclado: ↓/↑ percorrem, Enter abre a sugestão ativa (ou busca o texto), Esc fecha, Tab sai. Toque: toque na sugestão.
 * Rede: debounce, AbortController e número de sequência — resposta antiga nunca sobrescreve a nova.
 * Sem JavaScript continua sendo um formulário GET para /buscar.
 */
type Sug = { products: { id: string; name: string; slug: string; category: string | null; imageUrl: string | null }[]; categories: { name: string; slug: string }[]; terms: { label: string; q: string }[] };
type Opt = { id: string; label: string; hint?: string; href: string; kind: "product" | "category" | "term"; productId?: string; slug?: string; imageUrl?: string | null };

const DEBOUNCE_MS = 200;
const MIN = 2;

export function SearchCombobox({ inputId, className }: { inputId: string; className?: string }) {
  const [value, setValue] = useState("");
  const [sug, setSug] = useState<Sug | null>(null);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const [loading, setLoading] = useState(false);
  const listId = useId(); const liveId = useId();
  const seq = useRef(0); const ctrl = useRef<AbortController | null>(null);
  const box = useRef<HTMLDivElement>(null);
  const router = useRouter();

  const options = useMemo<Opt[]>(() => !sug ? [] : [
    ...sug.products.map((p) => ({ id: `${listId}-p-${p.id}`, label: p.name, hint: p.category ?? undefined, href: `/p/${p.slug}`, kind: "product" as const, productId: p.id, imageUrl: p.imageUrl })),
    ...sug.categories.map((c) => ({ id: `${listId}-c-${c.slug}`, label: c.name, hint: "Categoria", href: `/c/${c.slug}`, kind: "category" as const, slug: c.slug })),
    ...sug.terms.map((t) => ({ id: `${listId}-t-${t.q}`, label: t.label, hint: "Buscar", href: `/buscar?q=${encodeURIComponent(t.q)}`, kind: "term" as const })),
  ], [sug, listId]);

  useEffect(() => {
    const q = value.trim();
    if (q.length < MIN) { ctrl.current?.abort(); setSug(null); setLoading(false); return; }
    const mine = ++seq.current;
    const t = setTimeout(async () => {
      ctrl.current?.abort();
      const c = new AbortController(); ctrl.current = c;
      setLoading(true);
      try {
        const r = await fetch(`/api/busca/sugestoes?q=${encodeURIComponent(q)}`, { signal: c.signal, headers: { Accept: "application/json" } });
        const data = (await r.json()) as Sug;
        if (mine !== seq.current) return;                       // chegou fora de ordem: descarta
        setSug(data); setActive(-1); setOpen(true);
      } catch { /* abortada ou falha de rede: a busca normal continua funcionando */ }
      finally { if (mine === seq.current) setLoading(false); }
    }, DEBOUNCE_MS);
    return () => clearTimeout(t);
  }, [value]);

  useEffect(() => {
    const onDown = (e: PointerEvent) => { if (!box.current?.contains(e.target as Node)) setOpen(false); };
    document.addEventListener("pointerdown", onDown);
    return () => document.removeEventListener("pointerdown", onDown);
  }, []);

  const go = (o: Opt) => {
    sendAnalytics({ type: "search_suggestion_clicked", suggestionKind: o.kind, ...(o.productId ? { productId: o.productId } : {}), ...(o.slug ? { categorySlug: o.slug } : {}) });
    setOpen(false); setActive(-1);
    router.push(o.href);
  };
  const expanded = open && options.length > 0 && value.trim().length >= MIN;
  const onKey = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "ArrowDown") { e.preventDefault(); if (!expanded) { setOpen(true); return; } setActive((i) => (i + 1) % options.length); }
    else if (e.key === "ArrowUp") { e.preventDefault(); if (expanded) setActive((i) => (i <= 0 ? options.length - 1 : i - 1)); }
    else if (e.key === "Escape") { if (expanded) { e.preventDefault(); setOpen(false); setActive(-1); } }
    else if (e.key === "Enter" && expanded && active >= 0) { e.preventDefault(); go(options[active]); }
    else if (e.key === "Tab") setOpen(false);
  };
  const groups: { title: string; kind: Opt["kind"] }[] = [{ title: "Produtos", kind: "product" }, { title: "Categorias", kind: "category" }, { title: "Buscas sugeridas", kind: "term" }];

  return (<form action="/buscar" role="search" className={className} onSubmit={() => setOpen(false)}>
    <div ref={box} className="group relative">
      <label htmlFor={inputId} className="sr-only">Buscar produtos</label>
      <Search aria-hidden className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-st-muted transition-colors group-focus-within:text-st-ink" />
      <input id={inputId} name="q" type="search" placeholder="Busque por produto ou código" autoComplete="off" maxLength={80} enterKeyHint="search"
        role="combobox" aria-autocomplete="list" aria-expanded={expanded} aria-controls={listId} aria-activedescendant={expanded && active >= 0 ? options[active]?.id : undefined}
        aria-describedby={liveId}
        value={value} onChange={(e) => { setValue(e.target.value); setOpen(true); }} onKeyDown={onKey} onFocus={() => setOpen(true)}
        className="h-11 w-full rounded-full border border-st-line bg-st-soft pl-10 pr-4 text-[0.95rem] text-st-ink outline-none transition-[border-color,background-color,box-shadow] duration-200 placeholder:text-st-muted hover:border-st-line-strong focus:border-st-ink focus:bg-st-surface focus:shadow-[0_0_0_4px_color-mix(in_srgb,var(--st-b)_14%,transparent)]" />
      <p id={liveId} aria-live="polite" className="sr-only">{expanded ? `${options.length} sugest${options.length === 1 ? "ão" : "ões"}. Use as setas para escolher.` : loading ? "Buscando sugestões" : ""}</p>
      <div id={listId} role="listbox" aria-label="Sugestões de busca" hidden={!expanded}
        className="absolute inset-x-0 top-full z-50 mt-2 max-h-[min(60vh,26rem)] overflow-y-auto overscroll-contain rounded-2xl border border-st-line bg-st-surface p-1.5 shadow-[var(--st-shadow)]">
        {groups.map((g) => { const items = options.map((o, i) => ({ o, i })).filter((x) => x.o.kind === g.kind); if (!items.length) return null;
          return (<div key={g.kind} role="group" aria-label={g.title}>
            <p aria-hidden className="px-3 pb-1 pt-2 text-[0.7rem] font-semibold uppercase tracking-[0.12em] text-st-muted">{g.title}</p>
            {items.map(({ o, i }) => (<div key={o.id} id={o.id} role="option" aria-selected={i === active}
              onPointerDown={(e) => e.preventDefault()} onClick={() => go(o)} onMouseEnter={() => setActive(i)}
              className={`flex min-h-11 cursor-pointer items-center gap-3 rounded-xl px-3 py-1.5 text-sm ${i === active ? "bg-st-soft outline outline-2 -outline-offset-2 outline-st-ink" : ""}`}>
              {/* eslint-disable-next-line @next/next/no-img-element -- mesma convenção dos cards da loja (imagens locais) */}
              {o.kind === "product" ? (o.imageUrl ? <img src={photoVariantUrl(o.imageUrl, 320) ?? o.imageUrl} alt="" loading="lazy" className="h-8 w-8 shrink-0 rounded-lg object-cover" /> : <span aria-hidden className="h-8 w-8 shrink-0 rounded-lg bg-st-soft" />)
                : o.kind === "category" ? <FolderOpen className="h-4 w-4 shrink-0 text-st-muted" aria-hidden /> : <Tag className="h-4 w-4 shrink-0 text-st-muted" aria-hidden />}
              <span className="min-w-0 flex-1"><span className="block truncate text-st-ink">{o.label}</span>{o.hint && <span className="block truncate text-xs text-st-muted">{o.hint}</span>}</span>
            </div>))}
          </div>); })}
      </div>
    </div>
  </form>);
}
