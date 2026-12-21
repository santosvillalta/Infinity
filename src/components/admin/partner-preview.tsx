"use client";
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Eye, Maximize2, X } from "lucide-react";
import { PartnerPriceTag } from "@/components/store/partner/partner-price-tag";
import { CartTotalRows, PartnerNote, ProductPartnerNote, SavingsBadge, partnerForPrice } from "@/components/store/partner/partner-ui";
import { PartnerWelcome } from "@/components/store/partner/partner-welcome";
import { ProductArt, TileGrid } from "@/components/store/product-tile";
import { formatBRL } from "@/lib/money";
import { PREVIEW_PRODUCTS, partnerPreview, typedPercent, type PartnerPreviewModel, type PreviewInput } from "@/modules/partners/partner-preview";
import { partnerPrice } from "@/modules/partners/partner-price";
import { usePartnerPreviewArea } from "./partner-preview-area";
import { PreviewFrame, type PreviewTheme } from "./partner-preview-frame";
import { Button } from "./ui";

/**
 * Prévia ao vivo do editor do parceiro (Arq 49, pedido do dono de 21/12 — LINK_PARCEIRO.md §19): a faixa, os cartões, o produto e o carrinho com o que
 * está na tela AGORA, inclusive a logo escolhida e ainda não enviada. São os componentes da loja, com a conta da loja (`partner-price.ts`) e produtos
 * de exemplo. Nada é gravado. Computador: fica ao lado e acompanha a rolagem. Celular: abre por cima, com o formulário intacto embaixo.
 */
const SCREENS = [["inicio", "Início"], ["produto", "Produto"], ["carrinho", "Carrinho"]] as const;
type Screen = (typeof SCREENS)[number][0];
const DEVICES = [["celular", "Celular"], ["computador", "Computador"]] as const;
const WIDTH = { celular: 390, computador: 1100 } as const;
const THEMES = [["claro", "Claro"], ["escuro", "Escuro"]] as const;

function Choice<T extends string>({ label, options, value, onChange }: { label: string; options: readonly (readonly [T, string])[]; value: T; onChange: (v: T) => void }) {
  return (<div role="group" aria-label={label} className="flex overflow-hidden rounded-lg border border-ad-line-strong">
    {options.map(([id, text]) => (<button key={id} type="button" aria-pressed={value === id} onClick={() => onChange(id)}
      className={`min-h-11 flex-1 whitespace-nowrap px-2.5 text-sm lg:min-h-9 ${value === id ? "bg-ad-ink font-semibold text-ad-base" : "bg-ad-raised text-ad-ink-2"}`}>{text}</button>))}
  </div>);
}

export function PartnerPreview(input: PreviewInput) {
  const area = usePartnerPreviewArea();
  const [screen, setScreen] = useState<Screen>("inicio");
  const [device, setDevice] = useState<"celular" | "computador">("celular");
  const [theme, setTheme] = useState<PreviewTheme>("claro");
  const [open, setOpen] = useState(false);
  const panel = useRef<HTMLElement>(null);
  const back = useRef<HTMLElement | null>(null);
  const typed = typedPercent(input.percent);
  const [last, setLast] = useState(typed ?? 10);
  if (typed != null && typed !== last) setLast(typed);                                 // o último % que valia, para a prévia não sumir enquanto ele digita
  useEffect(() => { if (window.matchMedia("(prefers-color-scheme: dark)").matches) setTheme("escuro"); }, []);

  // aberta por cima: foco dentro, Esc fecha, a página de trás não rola; ao fechar, o foco volta ao botão
  useEffect(() => {
    if (!open) return;
    const root = document.documentElement; const before = root.style.overflow; root.style.overflow = "hidden";
    const box = panel.current;                                                          // a mesma seção, aberta ou ao lado
    box?.querySelector<HTMLElement>("[data-fechar]")?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") { setOpen(false); return; }
      if (e.key !== "Tab") return;
      const all = Array.from(box?.querySelectorAll<HTMLElement>("button") ?? []); const first = all[0]; const end = all[all.length - 1];
      const inside = box?.contains(document.activeElement);
      if (e.shiftKey ? !inside || document.activeElement === first : !inside || document.activeElement === end) { e.preventDefault(); (e.shiftKey ? end : first)?.focus(); }
    };
    document.addEventListener("keydown", onKey);
    return () => { document.removeEventListener("keydown", onKey); root.style.overflow = before;
      (back.current?.isConnected ? back.current : box?.querySelector<HTMLElement>("[data-ampliar]"))?.focus(); };
  }, [open]);

  if (!area?.slot) return null;
  const m = partnerPreview({ ...input, logo: area.draftLogo ? { url: area.draftLogo } : input.logo }, last, new Date());
  const show = (e: React.MouseEvent<HTMLButtonElement>) => { back.current = e.currentTarget; setOpen(true); };
  const off = [!m.positions.topo && "a faixa do topo", screen === "inicio" && !m.positions.cartoes && "o preço nos cartões", screen === "produto" && !m.positions.produto && "o preço na página do produto", screen === "carrinho" && !m.positions.carrinho && "o preço cortado no carrinho"].filter(Boolean);

  return createPortal(<>
    <section ref={panel} aria-label="Prévia da loja" role={open ? "dialog" : undefined} aria-modal={open || undefined} data-testid="previa-parceiro"
      className={open ? "fixed inset-0 z-[60] overflow-y-auto bg-ad-base p-3 md:p-6" : "hidden rounded-xl border border-ad-line-strong bg-ad-raised p-3 lg:block"}>
      <div className={open ? "mx-auto grid max-w-6xl grid-cols-1 gap-3" : "grid grid-cols-1 gap-3"}>
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-sm font-semibold">Prévia ao vivo</h2>
          {open ? <Button type="button" variant="secondary" size="sm" data-fechar onClick={() => setOpen(false)}><X className="h-4 w-4" aria-hidden />Fechar prévia</Button>
            : <Button type="button" variant="secondary" size="sm" data-ampliar onClick={show}><Maximize2 className="h-4 w-4" aria-hidden />Ampliar</Button>}
        </div>
        <p className="text-xs text-ad-muted"><strong className="text-ad-ink">Só prévia, nada foi salvo.</strong> Textos, cor e desconto só valem depois de salvar o parceiro; a logo, depois de “Enviar logo”. Os produtos são de exemplo.</p>
        <div className={open ? "grid gap-2 sm:grid-cols-3" : "grid gap-2"}>
          <Choice label="Tela da loja" options={SCREENS} value={screen} onChange={setScreen} />
          <Choice label="Tamanho da tela" options={DEVICES} value={device} onChange={setDevice} />
          <Choice label="Tema" options={THEMES} value={theme} onChange={setTheme} />
        </div>
        <div aria-live="polite" className="grid gap-1 text-xs">
          <p data-testid="previa-conta" className="[overflow-wrap:anywhere]">{m.name}: {formatBRL(PREVIEW_PRODUCTS[0].priceCents)} com {m.percent}% fica <strong>{formatBRL(partnerPrice(PREVIEW_PRODUCTS[0].priceCents, m.percent)?.finalCents ?? PREVIEW_PRODUCTS[0].priceCents)}</strong>.</p>
          {m.percentInvalid && <p className="text-ad-warning">O desconto digitado não vale. A prévia usa {m.percent}%, o último que valia.</p>}
          {area.draftLogo && <p className="text-ad-warning" data-testid="previa-logo-pendente">Com a logo escolhida, que ainda não foi enviada.</p>}
          {off.length > 0 && <p className="text-ad-muted">Desligado no formulário: {off.join(" e ")}.</p>}
        </div>
        <div className={`overflow-y-auto rounded-lg border border-ad-line ${open ? "" : "max-h-[calc(100dvh-23rem)] min-h-64"}`} tabIndex={0} role="region" aria-label="Tela da prévia (role para ver o resto)">
          <PreviewFrame width={WIDTH[device]} theme={theme} title="Prévia da loja com a parceria"><PreviewScreen m={m} screen={screen} /></PreviewFrame>
        </div>
      </div>
    </section>
    <button type="button" onClick={show} className="fixed bottom-20 right-4 z-30 inline-flex min-h-12 items-center gap-2 rounded-full bg-ad-ink px-5 text-sm font-semibold text-ad-base shadow-lg md:bottom-6 lg:hidden"><Eye className="h-5 w-5" aria-hidden />Ver prévia</button>
  </>, area.slot);
}

function PreviewScreen({ m, screen }: { m: PartnerPreviewModel; screen: Screen }) {
  const tile = partnerForPrice("cartoes", m, null); const product = partnerForPrice("produto", m, null);
  const [a] = PREVIEW_PRODUCTS; const deal = product ? partnerPrice(a.priceCents, product.percent) : null;
  const coupon = { code: null, partner: { name: m.name, percent: m.percent } };
  const line = "rounded-2xl border border-st-line bg-st-surface p-4";
  return (<div className="min-h-[30rem] pb-6">
    {m.positions.topo && <PartnerWelcome name={m.name} percent={m.percent} look={m.look} overriddenBy={null} storageKey="previa" preview />}
    <div className="mx-auto max-w-6xl p-4">
      {screen === "inicio" && <TileGrid partner={tile} items={PREVIEW_PRODUCTS.map((p, i) => ({ key: p.name, href: "#", name: p.name, categoryName: "Exemplo", application: null, priceCents: p.priceCents, regularCents: null, onSale: false,
        availabilityLabel: "Disponível", purchasable: true, imageUrl: null, imageAlt: null, art: i ? "card" as const : "pixel" as const, summary: null }))} />}

      {screen === "produto" && <div className="grid gap-5 sm:grid-cols-2">
        <div className="aspect-[16/7] overflow-hidden rounded-2xl bg-st-soft sm:aspect-[4/3] dark:bg-[#2c2f36]"><ProductArt kind="pixel" className="h-full w-full" /></div>
        <div className={line}>
          <p className="text-xl font-semibold">{a.name}</p>
          <p className="mt-3 text-sm text-st-muted">Preço</p>
          <div className="mt-1">{deal ? <PartnerPriceTag price={deal} size="hero" /> : <span className="text-[2.4rem] font-semibold leading-none tracking-tight tabular-nums sm:text-[2.6rem]">{formatBRL(a.priceCents)}</span>}</div>
          <p className="mt-2 text-sm text-st-muted">1 unidade</p>
          {product && deal && <ProductPartnerNote partner={product} deal={deal} />}
          <span className="st-btn st-btn-primary mt-4 w-full">Comprar agora</span>
        </div></div>}

      {screen === "carrinho" && <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_22rem]">
        <ul className="grid content-start gap-3">{PREVIEW_PRODUCTS.map((p, i) => { const d = m.cart.deals[i]; return (<li key={p.name} className={`${line} flex items-start justify-between gap-3`}>
          <span className="min-w-0">{p.name}<span className="block text-sm text-st-muted">1 unidade</span></span>
          {d ? <PartnerPriceTag price={d} size="line" className="text-lg" /> : <span className="text-lg font-semibold tabular-nums">{formatBRL(p.priceCents)}</span>}</li>); })}</ul>
        <div className={line}>
          <p className="text-lg font-semibold">Resumo</p>
          <CartTotalRows items={`${PREVIEW_PRODUCTS.length} itens`} subtotalCents={m.cart.subtotalCents} discountCents={m.cart.discountCents} totalCents={m.cart.totalCents} coupon={coupon} />
          {m.positions.carrinho && <><SavingsBadge cents={m.cart.discountCents} className="mt-3" />
            <PartnerNote partner={{ name: m.name, percent: m.percent, applied: true, overriddenBy: null, look: m.look }} savingsCents={m.cart.discountCents} className="mt-3" /></>}
        </div></div>}
    </div>
  </div>);
}
