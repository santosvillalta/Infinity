"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { ArrowRight, ChevronDown, Lock, LogOut, Menu, ShoppingBag, UserRound, X } from "lucide-react";
import { WhatsAppIcon } from "@/components/store/whatsapp-icon";
import { BrandLogo } from "./brand";
import { SearchCombobox } from "./search-combobox";
import { navItemActive, NAV_ITEMS } from "./nav-match";
import { getNavSectionHint, subscribeNavSection } from "./nav-section";
import { logoutAction } from "@/app/(storefront)/entrar/actions";

type Props = { name: string; cartCount: number; whatsappUrl: string | null; categories: { name: string; slug: string }[]; account: { firstName: string } | null };

const ACCOUNT_LINKS = [{ href: "/minha-conta", label: "Minha conta" }, { href: "/minha-conta/pedidos", label: "Meus pedidos" }, { href: "/minha-conta/dados", label: "Meus dados" }];

/** Menu curto da conta (desktop): botão + lista; Esc e clique fora fecham; "Sair" é POST. */
function AccountMenu({ firstName, active }: { firstName: string; active: boolean }) {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const btn = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") { setOpen(false); btn.current?.focus(); } };
    const onClick = (e: MouseEvent) => { if (!box.current?.contains(e.target as Node)) setOpen(false); };
    document.addEventListener("keydown", onKey); document.addEventListener("mousedown", onClick);
    return () => { document.removeEventListener("keydown", onKey); document.removeEventListener("mousedown", onClick); };
  }, [open]);
  return (<div ref={box} className="relative hidden lg:block">
    <button ref={btn} type="button" aria-expanded={open} aria-controls="menu-conta" onClick={() => setOpen((v) => !v)}
      className={`inline-flex min-h-11 items-center gap-2 rounded-full px-3 text-[0.95rem] font-medium hover:text-st-ink ${active ? "text-st-ink" : "text-st-muted"}`}>
      <UserRound className="h-4 w-4" aria-hidden /><span className="max-w-[9rem] truncate">Minha conta</span><span className="sr-only"> de {firstName}</span>
      <ChevronDown className={`h-4 w-4 transition-transform ${open ? "rotate-180" : ""}`} aria-hidden /></button>
    {open && <div id="menu-conta" className="absolute right-0 top-full z-50 mt-2 w-56 rounded-2xl border border-st-line bg-st-surface p-1.5 shadow-[var(--st-shadow)]">
      <p className="truncate px-3 pb-1.5 pt-2 text-xs text-st-muted">Olá, {firstName}</p>
      <ul>{[{ href: "/minha-conta", label: "Visão geral" }, ...ACCOUNT_LINKS.slice(1)].map((l) => (<li key={l.href}>
        <Link href={l.href} onClick={() => setOpen(false)} className="flex min-h-11 items-center rounded-xl px-3 text-sm hover:bg-st-soft">{l.label}</Link></li>))}
        <li className="mt-1 border-t border-st-line pt-1"><form action={logoutAction}><button className="flex min-h-11 w-full items-center gap-2 rounded-xl px-3 text-sm text-st-muted hover:bg-st-soft hover:text-st-ink"><LogOut className="h-4 w-4" aria-hidden />Sair</button></form></li>
      </ul>
    </div>}
  </div>);
}

/** Destinos da navegação principal (`nav-match.ts`: a regra de qual está ativo; a página de um trabalho manda a dica da seção, r262 B-1). */
const NAV = NAV_ITEMS;

export function SiteHeader({ name, cartCount, whatsappUrl, categories, account }: Props) {
  const pathname = usePathname() ?? "/";
  const navHint = useSyncExternalStore(subscribeNavSection, getNavSectionHint, () => null);
  const [open, setOpen] = useState(false);
  const menuButton = useRef<HTMLButtonElement>(null);
  const categoryRow = useRef<HTMLElement>(null);
  const cartLabel = cartCount > 0 ? `Carrinho, ${cartCount} ${cartCount === 1 ? "item" : "itens"}` : "Carrinho, vazio";

  useEffect(() => { setOpen(false); }, [pathname]);
  // A linha de categorias não mostra barra de rolagem: a roda do mouse a anda para o lado; na ponta, a página volta a rolar.
  useEffect(() => {
    const row = categoryRow.current;
    if (!row) return;
    const onWheel = (e: WheelEvent) => {
      if (e.ctrlKey || Math.abs(e.deltaY) <= Math.abs(e.deltaX)) return;   // zoom e gesto para o lado: o navegador já faz
      const max = row.scrollWidth - row.clientWidth;
      const next = Math.min(max, Math.max(0, row.scrollLeft + e.deltaY * (e.deltaMode === 1 ? 16 : 1)));
      if (Math.abs(next - row.scrollLeft) < 1) return;
      e.preventDefault();
      row.scrollLeft = next;
    };
    row.addEventListener("wheel", onWheel, { passive: false });
    return () => row.removeEventListener("wheel", onWheel);
  }, [pathname, categories.length]);
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") { setOpen(false); menuButton.current?.focus(); } };
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    document.addEventListener("keydown", onKey);
    return () => { document.body.style.overflow = previous; document.removeEventListener("keydown", onKey); };
  }, [open]);

  // Prévia UI/UX — checkout em "modo foco": só a marca e a garantia de compra segura. Sem menu, busca, categorias
  // nem rodapé completo (menos saídas no momento de pagar). "Voltar ao carrinho" continua dentro do próprio checkout.
  if (pathname.startsWith("/checkout")) return (<header className="sticky top-0 z-40 border-b border-st-line">
    <div aria-hidden className="absolute inset-0 -z-10 bg-st-surface" />
    <a href="#conteudo" className="sr-only focus:not-sr-only focus:absolute focus:left-4 focus:top-3 focus:z-50 focus:rounded-full focus:bg-st-ink focus:px-4 focus:py-2 focus:text-st-bg">Ir para o conteúdo</a>
    <div className="mx-auto flex h-16 w-full max-w-[72rem] items-center justify-between gap-3 px-4">
      <Link href="/" className="flex min-h-11 shrink-0 items-center rounded-lg" aria-label={`${name} — início`}><BrandLogo variant="compacta" className="h-7 w-auto md:h-8" /></Link>
      <span className="inline-flex items-center gap-1.5 text-sm text-st-muted"><Lock className="h-4 w-4" aria-hidden />Compra segura</span>
    </div>
    <div className="st-rgb-line opacity-70" aria-hidden />
  </header>);

  // Fundo OPACO numa camada própria (R-212: o translúcido deixava o texto da página aparecer por trás ao rolar). Se voltar a ter
  // desfoque, fica nesta camada: `backdrop-filter` no próprio header prenderia o véu `fixed` do menu ao header.
  return (<header className="sticky top-0 z-40 border-b border-st-line">
    {open && <button type="button" aria-label="Fechar menu" tabIndex={-1} className="fixed inset-0 -z-10 cursor-default bg-black/30 lg:hidden" onClick={() => setOpen(false)} />}
    <div aria-hidden className="absolute inset-0 -z-10 bg-st-surface" />
    <a href="#conteudo" className="sr-only focus:not-sr-only focus:absolute focus:left-4 focus:top-3 focus:z-50 focus:rounded-full focus:bg-st-ink focus:px-4 focus:py-2 focus:text-st-bg">Ir para o conteúdo</a>

    <div className="mx-auto flex h-16 max-w-7xl items-center gap-2 px-3 md:px-6 lg:gap-6 lg:px-8">
      <button ref={menuButton} type="button" className="st-icon-btn -ml-1 lg:hidden" aria-expanded={open} aria-controls="menu-loja"
        aria-label={open ? "Fechar menu" : "Abrir menu"} onClick={() => setOpen((v) => !v)}>
        {open ? <X className="h-5 w-5" aria-hidden /> : <Menu className="h-5 w-5" aria-hidden />}
      </button>

      <Link href="/" className="flex min-h-11 shrink-0 items-center rounded-lg" aria-label={`${name} — início`}>
        <BrandLogo variant="compacta" className="h-7 w-auto md:h-8" />
      </Link>

      <nav aria-label="Navegação principal" className="ml-4 hidden items-center gap-7 lg:flex">
        {NAV.map((n) => (<Link key={n.href} href={n.href} aria-current={navItemActive(n.href, pathname, navHint) ? "page" : undefined}
          className="st-link py-1.5 text-[0.95rem] font-medium text-st-muted hover:text-st-ink aria-[current=page]:text-st-ink">{n.label}</Link>))}
      </nav>

      <SearchCombobox inputId="busca-topo" className="ml-auto hidden w-full max-w-sm lg:block" />

      <div className="ml-auto flex items-center gap-1 lg:ml-0">
        {account ? <AccountMenu firstName={account.firstName} active={pathname.startsWith("/minha-conta")} />
          : <Link href="/entrar" aria-current={pathname.startsWith("/entrar") ? "page" : undefined}
            className="st-link hidden items-center gap-2 py-1.5 text-[0.95rem] font-medium text-st-muted hover:text-st-ink aria-[current=page]:text-st-ink lg:inline-flex">
            <UserRound className="h-4 w-4" aria-hidden />Entrar</Link>}
        {/* abaixo de 360 px não cabe ao lado do carrinho (a barra aprovada estouraria): lá a conta fica no menu ☰ */}
        <Link href={account ? "/minha-conta" : "/entrar"} aria-label={account ? "Minha conta" : "Entrar ou criar conta"} className="st-icon-btn hidden min-[360px]:inline-flex lg:hidden">
          <UserRound className="h-5 w-5" aria-hidden /></Link>
        <Link href="/carrinho" aria-label={cartLabel} className="st-icon-btn lg:ml-3">
          <ShoppingBag className="h-5 w-5" aria-hidden />
          {cartCount > 0 && <span aria-hidden className="absolute right-0.5 top-0.5 min-w-[1.15rem] rounded-full bg-st-ink px-1 text-center text-[0.68rem] font-semibold leading-[1.15rem] text-st-bg">{cartCount > 99 ? "99+" : cartCount}</span>}
        </Link>
      </div>
    </div>

    {/* Celular e tablet: busca sempre visível, sem precisar abrir nada. */}
    <div className="mx-auto max-w-7xl px-3 pb-3 md:px-6 lg:hidden"><SearchCombobox inputId="busca-celular" /></div>

    {categories.length > 0 && <nav ref={categoryRow} aria-label="Categorias" className="mx-auto hidden max-w-7xl gap-6 overflow-x-auto px-8 pb-2.5 text-sm [scrollbar-width:none] lg:flex [&::-webkit-scrollbar]:hidden">
      {categories.map((c) => <Link key={c.slug} href={`/c/${c.slug}`} aria-current={pathname === `/c/${c.slug}` ? "page" : undefined}
        className="st-link whitespace-nowrap py-1 text-st-muted hover:text-st-ink aria-[current=page]:text-st-ink">{c.name}</Link>)}
    </nav>}
    <div className="st-rgb-line opacity-70" aria-hidden />

    {open && (<>
      <nav id="menu-loja" aria-label="Menu" className="absolute inset-x-0 top-full max-h-[calc(100dvh-8rem)] overflow-y-auto border-b border-st-line bg-st-surface shadow-lg lg:hidden">
        <ul className="mx-auto max-w-7xl px-3 py-2 md:px-6">
          {[...NAV, ...(account ? ACCOUNT_LINKS : [{ href: "/entrar", label: "Entrar ou criar conta" }, { href: "/meus-pedidos", label: "Meus pedidos" }]), { href: "/institucional/contato", label: "Contato" }].map((n) => (
            <li key={n.href}><Link href={n.href} onClick={() => setOpen(false)}
              className="flex min-h-12 items-center justify-between rounded-xl px-3 text-base font-medium active:bg-st-soft">
              <span>{n.label}</span>
              <ArrowRight className="h-4 w-4 text-st-muted" aria-hidden /></Link></li>))}
          {whatsappUrl && <li><a href={whatsappUrl} target="_blank" rel="noopener noreferrer" className="flex min-h-12 items-center gap-3 rounded-xl px-3 text-base font-medium active:bg-st-soft">
            <WhatsAppIcon className="h-4 w-4 text-st-muted" />WhatsApp</a></li>}
          {account && <li><form action={logoutAction}><button className="flex min-h-12 w-full items-center gap-3 rounded-xl px-3 text-base font-medium text-st-muted active:bg-st-soft">
            <LogOut className="h-4 w-4" aria-hidden />Sair</button></form></li>}
        </ul>
        {categories.length > 0 && <div className="mx-auto max-w-7xl border-t border-st-line px-6 py-3">
          <p className="mb-2 text-xs font-medium uppercase tracking-wider text-st-muted">Categorias</p>
          <ul className="flex flex-wrap gap-2">{categories.map((c) => <li key={c.slug}><Link href={`/c/${c.slug}`} onClick={() => setOpen(false)}
            className="inline-flex min-h-10 items-center rounded-full border border-st-line px-3.5 text-sm active:bg-st-soft">{c.name}</Link></li>)}</ul>
        </div>}
      </nav>
    </>)}
  </header>);
}
