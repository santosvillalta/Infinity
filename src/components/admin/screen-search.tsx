"use client";
import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Search } from "lucide-react";
import type { AdminMenuGroup } from "@config/admin-menu";
import { searchScreens } from "./screen-search-model";

/**
 * "Ir para uma tela…" no alto do menu (PAINEL_MENU.md). Sem <form>: não é um envio (nada vai ao servidor). Enter abre o primeiro
 * resultado; Esc apaga o que foi digitado (e, na gaveta do celular, só então um segundo Esc a fecha). Os resultados são links comuns.
 */
export function ScreenSearch({ nav, autoFocus = false, onPick }: { nav: AdminMenuGroup[]; autoFocus?: boolean; onPick?: () => void }) {
  const [query, setQuery] = useState("");
  const router = useRouter();
  const asked = query.trim() !== "";
  const hits = searchScreens(nav, query);
  const clear = () => setQuery("");
  const pick = () => { clear(); onPick?.(); };   // a gaveta fecha mesmo quando a tela escolhida é a atual
  return (
    <div role="search" className="px-2 pt-3">
      <label className="flex min-h-11 items-center gap-2 rounded-lg border border-ad-line-strong bg-ad-raised px-3 md:min-h-9">
        <Search aria-hidden="true" className="h-4 w-4 shrink-0 text-ad-muted" />
        <input type="search" value={query} autoFocus={autoFocus} aria-label="Ir para uma tela" placeholder="Ir para uma tela…" autoComplete="off" enterKeyHint="go"
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && hits[0]) { e.preventDefault(); pick(); router.push(hits[0].href); }
            if (e.key === "Escape" && query) { e.preventDefault(); e.stopPropagation(); clear(); }
          }}
          className="min-w-0 flex-1 bg-transparent text-base text-ad-ink placeholder:text-ad-muted md:text-sm" />
      </label>
      {asked && hits.length > 0 && (
        <ul aria-label="Telas encontradas" className="mt-1 max-h-[45vh] overflow-y-auto rounded-lg border border-ad-line-strong bg-ad-raised text-sm shadow-lg">
          {hits.map((h) => (
            <li key={h.href}>
              <Link href={h.href} onClick={pick} className="flex min-h-11 flex-wrap items-center gap-x-1 px-3 py-1.5 hover:bg-ad-subtle md:min-h-9">
                {h.group !== h.label && <span className="text-ad-muted">{h.group} ›</span>}
                <span className="font-medium text-ad-ink">{h.label}</span>
              </Link>
            </li>
          ))}
        </ul>
      )}
      {asked && hits.length === 0 && <p className="px-3 pt-1.5 text-sm text-ad-muted">Nenhuma tela com esse nome.</p>}
      <p role="status" className="sr-only">{!asked ? "" : hits.length === 0 ? "Nenhuma tela com esse nome." : hits.length === 1 ? "1 tela encontrada. Enter abre." : `${hits.length} telas encontradas. Enter abre a primeira.`}</p>
    </div>
  );
}
