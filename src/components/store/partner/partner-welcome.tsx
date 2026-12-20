"use client";
import { useEffect, useId, useState } from "react";
import { ChevronDown, Handshake, X } from "lucide-react";

/**
 * Faixa de boas-vindas do link de parceiro (Arq 51 — docs/03-funcionalidades/LINK_PARCEIRO.md §4). Só aparece com o cookie do clique válido e
 * o parceiro ATIVO (o servidor decide e manda só nome, %, a data e o cupom que vale no lugar). Fica NO FLUXO da página, acima do cabeçalho:
 * não é fixa, então não cobre o cabeçalho, botões nem a caixa de compra (#245/#247). Recolher guarda a escolha neste aparelho (por clique).
 * Sem JavaScript, fica aberta (o botão só recolhe com JS). r250 B-9: aberta e recolhida usam o MESMO botão e o MESMO texto (`id` sempre
 * existe) — o foco do teclado fica no botão e o `aria-controls` nunca aponta para o vazio.
 */
export function PartnerWelcome({ name, percent, untilLabel, overriddenBy, dependsOnShipping = false, storageKey }: { name: string; percent: number; untilLabel: string; overriddenBy: string | null; dependsOnShipping?: boolean; storageKey: string }) {
  const [collapsed, setCollapsed] = useState(false);
  const id = useId();
  useEffect(() => { try { setCollapsed(localStorage.getItem(storageKey) === "1"); } catch { /* sem armazenamento: fica aberta */ } }, [storageKey]);
  const toggle = (v: boolean) => { setCollapsed(v); try { if (v) localStorage.setItem(storageKey, "1"); else localStorage.removeItem(storageKey); } catch { /* ok */ } };
  const short = !overriddenBy ? `Desconto ${name} de ${percent}% ativo` : dependsOnShipping ? `Cupom ${overriddenBy} ou desconto ${name}: o checkout define` : `Cupom ${overriddenBy} valendo no lugar do desconto ${name}`;

  return (<section aria-label={`Desconto ${name}`} className="relative bg-st-ink text-st-bg" data-testid="faixa-parceiro">
    <div className={collapsed ? "mx-auto flex min-h-9 max-w-7xl items-center justify-center gap-2 px-4 text-xs sm:text-sm" : "mx-auto flex max-w-7xl items-start gap-3 px-4 py-2.5 text-sm sm:items-center md:px-6 lg:px-8"}>
      <Handshake className={collapsed ? "h-4 w-4 shrink-0" : "mt-0.5 h-5 w-5 shrink-0 sm:mt-0"} aria-hidden />
      <p id={id} className={collapsed ? undefined : "min-w-0 flex-1 text-pretty"}>{collapsed ? short : <>
        <b>Bem-vindo, cliente {name}!</b> Você tem <b>{percent}% de desconto</b> em todos os produtos, aplicado automaticamente no carrinho. Válido até {untilLabel}.
        {overriddenBy && <span className="mt-1 block font-medium" data-testid="faixa-parceiro-cupom">{dependsOnShipping
          ? `Seu cupom ${overriddenBy} é de frete grátis: o checkout mostra se vale ele ou o desconto ${name} (vale um desconto por pedido).`
          : `Seu cupom ${overriddenBy} está valendo no lugar do desconto ${name}, porque você economiza mais com ele (vale um desconto por pedido).`}</span>}
      </>}</p>
      <button type="button" onClick={() => toggle(!collapsed)} aria-expanded={!collapsed} aria-controls={id}
        className={collapsed ? "inline-flex min-h-9 items-center gap-1 underline underline-offset-2" : "-my-1 inline-flex min-h-10 min-w-10 shrink-0 items-center justify-center gap-1 rounded-full px-2 text-xs opacity-90 hover:opacity-100"}>
        {collapsed ? <>Mostrar<span className="sr-only"> o aviso do desconto {name}</span><ChevronDown className="h-3.5 w-3.5" aria-hidden /></>
          : <><X className="h-4 w-4" aria-hidden /><span className="sr-only sm:not-sr-only">Recolher</span><span className="sr-only"> o aviso do desconto {name}</span></>}</button>
    </div>
    <div className="st-rgb-line" aria-hidden />
  </section>);
}
