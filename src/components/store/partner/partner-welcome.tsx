"use client";
import { useEffect, useId, useState } from "react";
import { ChevronDown, Handshake, X } from "lucide-react";
import type { PartnerLook } from "@/modules/partners/partner-look";
import { TemplateText } from "./partner-bits";
import { PartnershipSeal } from "./partner-price-tag";

/**
 * Faixa de boas-vindas do link de parceiro (Arq 51 — docs/03-funcionalidades/LINK_PARCEIRO.md §4 e §14). Só aparece com o cookie do clique válido e
 * o parceiro ATIVO (o servidor decide e manda só nome, %, a validade, a aparência e o cupom que vale no lugar). Fica NO FLUXO da página, acima do
 * cabeçalho: não é fixa, então não cobre o cabeçalho, botões nem a caixa de compra (#245/#247). Recolher guarda a escolha neste aparelho (por clique).
 * Larguras por CONTÊINER (`@container`, PR 2): na loja a faixa ocupa a tela toda (dá no mesmo que as da janela); na prévia do painel, a caixa de
 * "celular" e a de "computador" mostram cada uma o seu leiaute, na mesma tela. Sem JavaScript, fica aberta (o botão só recolhe com JS). r250 B-9: aberta e recolhida usam o MESMO botão e o MESMO texto (`id` sempre
 * existe) — o foco do teclado fica no botão e o `aria-controls` nunca aponta para o vazio.
 *
 * PR 2: o texto de boas-vindas, a cor e a logo vêm do painel (`look`). Sem nada salvo, fica igual ao aprovado no PR 1. A cor salva já passou no
 * contraste AA no servidor; sem cor, a faixa acompanha o tema (escura no claro, clara no escuro). A logo fica numa plaquinha de altura fixa, no
 * lugar do aperto de mão. Os avisos do cupom que vale no lugar NÃO são editáveis (dizem a regra). `preview`: a prévia do painel (sem guardar nada).
 */
export function PartnerWelcome({ name, percent, look, overriddenBy, dependsOnShipping = false, storageKey, preview = false }: { name: string; percent: number; look: PartnerLook; overriddenBy: string | null; dependsOnShipping?: boolean; storageKey: string; preview?: boolean }) {
  const [collapsed, setCollapsed] = useState(false);
  const id = useId();
  useEffect(() => { if (preview) return; try { setCollapsed(localStorage.getItem(storageKey) === "1"); } catch { /* sem armazenamento: fica aberta */ } }, [storageKey, preview]);
  const toggle = (v: boolean) => { setCollapsed(v); if (preview) return; try { if (v) localStorage.setItem(storageKey, "1"); else localStorage.removeItem(storageKey); } catch { /* ok */ } };
  const short = !overriddenBy ? `Desconto ${name} de ${percent}% ativo` : dependsOnShipping ? `Cupom ${overriddenBy} ou desconto ${name}: o checkout define` : `Cupom ${overriddenBy} valendo no lugar do desconto ${name}`;
  const seal = look.seal.topo;
  const style = look.color ? { backgroundColor: look.color.bg, color: look.color.fg } : undefined;

  return (<section aria-label={`Desconto ${name}`} className={`st-partner-band @container relative ${look.color ? "" : "bg-st-ink text-st-bg"}`} style={style} data-testid="faixa-parceiro">
    <div className={collapsed ? "mx-auto flex min-h-9 max-w-7xl items-center justify-center gap-2 px-4 text-xs @min-[40rem]:text-sm" : "mx-auto flex max-w-7xl items-start gap-3 px-4 py-2.5 text-sm @min-[40rem]:items-center @min-[48rem]:px-6 @min-[64rem]:px-8"}>
      {/* celular: o selo em cima do texto; a partir de 40rem, ao lado. Recolhida: só o ícone e o texto, para caber numa linha */}
      <div className={collapsed ? "flex min-w-0 items-center gap-2" : `flex min-w-0 flex-1 gap-x-3 gap-y-1.5 @min-[40rem]:flex-row @min-[40rem]:items-center ${seal ? "flex-col" : ""}`}>
      {seal && !collapsed ? <PartnershipSeal name={name} logo={look.logo} banner className="shrink-0" />
        : <Handshake className={collapsed ? "h-4 w-4 shrink-0" : "mt-0.5 h-5 w-5 shrink-0 @min-[40rem]:mt-0"} aria-hidden />}
      <p id={id} className={collapsed ? undefined : "min-w-0 flex-1 text-pretty"}>{collapsed ? short : <>
        {/* com um cupom no lugar (ou à espera do frete), os preços voltam ao cheio: o texto do painel ("os preços já aparecem…") não valeria */}
        {overriddenBy ? <b>{`Bem-vindo, cliente ${name}!`}</b> : <TemplateText template={look.texts.topo} values={{ parceiro: name, desconto: `${percent}%`, validade: look.untilLabel }} />}
        {overriddenBy && <span className="mt-1 block font-medium" data-testid="faixa-parceiro-cupom">{dependsOnShipping
          ? `Seu cupom ${overriddenBy} é de frete grátis: o checkout mostra se vale ele ou o desconto ${name} (vale um desconto por pedido).`
          : `Seu cupom ${overriddenBy} está valendo no lugar do desconto ${name}, porque você economiza mais com ele (vale um desconto por pedido).`}</span>}
      </>}</p>
      </div>
      <button type="button" onClick={() => toggle(!collapsed)} aria-expanded={!collapsed} aria-controls={id}
        className={collapsed ? "inline-flex min-h-9 items-center gap-1 underline underline-offset-2" : "-my-1 inline-flex min-h-10 min-w-10 shrink-0 items-center justify-center gap-1 rounded-full px-2 text-xs hover:underline"}>
        {collapsed ? <>Mostrar<span className="sr-only"> o aviso do desconto {name}</span><ChevronDown className="h-3.5 w-3.5" aria-hidden /></>
          : <><X className="h-4 w-4" aria-hidden /><span className="sr-only @min-[40rem]:not-sr-only">Recolher</span><span className="sr-only"> o aviso do desconto {name}</span></>}</button>
    </div>
    <div className="st-rgb-line" aria-hidden />
  </section>);
}
