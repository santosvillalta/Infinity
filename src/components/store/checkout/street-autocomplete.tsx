"use client";
import { useEffect, useId, useRef, useState } from "react";
import { Loader2, MapPin } from "lucide-react";
import { addressLookup } from "@config/address";
import { searchAddressAction } from "@/app/(storefront)/checkout/address-actions";
import type { AddressCandidate } from "@/modules/address/ports/address-lookup-provider";
import { candidateLabel, createLatest, streetSearchReadiness } from "./address-model";

type Status = "idle" | "loading" | "found" | "none" | "context" | "unavailable";
type Props = {
  value: string; onChange: (v: string) => void; onPick: (c: AddressCandidate) => void;
  city: string; state: string; zipPrefix: string; className?: string;
  /** vindos do `Field` (cloneElement): rótulo, erro e dica continuam associados ao campo */
  id?: string; "aria-invalid"?: boolean; "aria-describedby"?: string;
};

/**
 * Logradouro com sugestões (padrão ARIA combobox + listbox). Nunca escolhe sozinho: só preenche ao clicar/Enter numa sugestão.
 * Debounce, mínimo de caracteres, contexto obrigatório (cidade + UF) e descarte de resposta antiga. Falha do provedor
 * vira aviso discreto — o campo continua sendo um texto livre normal.
 */
export function StreetAutocomplete({ value, onChange, onPick, city, state, zipPrefix, className, id, ...aria }: Props) {
  const [items, setItems] = useState<AddressCandidate[]>([]);
  const [status, setStatus] = useState<Status>("idle");
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const latest = useRef(createLatest());
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const listId = useId(); const liveId = useId();
  useEffect(() => () => { if (timer.current) clearTimeout(timer.current); }, []);

  const close = () => { setOpen(false); setActive(-1); };
  const schedule = (text: string) => {
    if (timer.current) clearTimeout(timer.current);
    const ready = streetSearchReadiness(text, city, state);
    if (ready !== "ok") { latest.current.cancel(); setItems([]); setStatus(ready === "context" ? "context" : "idle"); setOpen(false); return; }
    timer.current = setTimeout(async () => {
      const my = latest.current.next();
      setStatus("loading");
      let r: Awaited<ReturnType<typeof searchAddressAction>>;
      try { r = await searchAddressAction({ street: text, city, state, zipPrefix }); } catch { r = { status: "unavailable" }; }
      if (!latest.current.isLatest(my)) return;                    // o texto mudou: resposta antiga é descartada
      if (r.status === "found") { setItems(r.results); setStatus("found"); setOpen(true); setActive(-1); revealOnSmallScreens(); }
      else { setItems([]); setOpen(false); setStatus(r.status === "not_found" ? "none" : r.status === "invalid" ? "idle" : "unavailable"); }
    }, addressLookup.search.debounceMs);
  };
  const pick = (c: AddressCandidate) => { latest.current.cancel(); if (timer.current) clearTimeout(timer.current); close(); setItems([]); setStatus("idle"); onPick(c); };
  // teclado do celular pode cobrir a lista: leva o campo ao topo da área visível
  const revealOnSmallScreens = () => { if (typeof window !== "undefined" && window.innerWidth < 640) inputRef.current?.scrollIntoView({ block: "start", behavior: "smooth" }); };

  const onKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "ArrowDown" && items.length) { e.preventDefault(); setOpen(true); setActive((a) => (a + 1) % items.length); }
    else if (e.key === "ArrowUp" && items.length) { e.preventDefault(); setOpen(true); setActive((a) => (a <= 0 ? items.length - 1 : a - 1)); }
    else if (e.key === "Enter" && open && active >= 0) { e.preventDefault(); pick(items[active]); }
    else if (e.key === "Escape" && open) { e.preventDefault(); close(); }
  };

  const hint = status === "loading" ? "Buscando endereços…"
    : status === "found" ? `${items.length} ${items.length === 1 ? "endereço encontrado" : "endereços encontrados"}. Use as setas e Enter para escolher, ou continue digitando.`
    : status === "none" ? "Nenhum endereço encontrado nesta cidade. Confira a grafia ou preencha manualmente."
    : status === "context" ? "Para sugerir endereços, informe a cidade e a UF."
    : status === "unavailable" ? "Não conseguimos sugerir endereços agora. Você pode continuar preenchendo manualmente."
    : "";

  return (<div><div className="relative">
    <input ref={inputRef} id={id} {...aria} value={value} autoComplete="address-line1" maxLength={150}
      role="combobox" aria-autocomplete="list" aria-expanded={open} aria-controls={listId}
      aria-activedescendant={open && active >= 0 ? `${listId}-${active}` : undefined}
      onChange={(e) => { onChange(e.target.value); schedule(e.target.value); }}
      onKeyDown={onKeyDown} onBlur={close} onFocus={() => { if (items.length) setOpen(true); }}
      className={`${className ?? ""} scroll-mt-32 pr-10`} />
    {status === "loading" && <Loader2 className="pointer-events-none absolute right-3.5 top-[1.4rem] h-4 w-4 animate-spin text-st-muted" aria-hidden />}
    <ul id={listId} role="listbox" aria-label="Endereços sugeridos" hidden={!open || !items.length}
      className="absolute inset-x-0 top-full z-30 mt-1 max-h-72 overflow-y-auto overscroll-contain rounded-xl border border-st-line-strong bg-st-surface py-1 shadow-[var(--st-shadow)]">
      {items.map((c, n) => { const on = n === active;
        return (<li key={`${c.zip}-${n}`} id={`${listId}-${n}`} role="option" aria-selected={on} aria-label={candidateLabel(c)}
          // mousedown (não click): escolhe antes do blur fechar a lista; funciona no toque
          onMouseDown={(e) => { e.preventDefault(); pick(c); }} onMouseEnter={() => setActive(n)}
          className={`flex min-h-12 cursor-pointer items-start gap-2.5 px-3.5 py-2.5 text-sm ${on ? "bg-st-soft outline outline-2 -outline-offset-2 outline-st-ink" : ""}`}>
          <MapPin className="mt-0.5 h-4 w-4 shrink-0 text-st-muted" aria-hidden />
          <span className="min-w-0"><span className="block font-medium leading-snug">{c.street}</span>
            <span className="block text-st-muted">{[c.district, `${c.city}/${c.state}`].filter(Boolean).join(" · ")}</span>
            <span className="block text-xs text-st-muted tabular-nums">CEP {c.zip.slice(0, 5)}-{c.zip.slice(5)}{c.range ? ` · ${c.range}` : ""}</span></span>
        </li>); })}
    </ul></div>
    <p id={liveId} aria-live="polite" className={`mt-1 min-h-[1rem] text-xs ${status === "unavailable" || status === "none" ? "text-amber-700 dark:text-amber-300" : "text-st-muted"}`}>{hint}</p>
  </div>);
}
