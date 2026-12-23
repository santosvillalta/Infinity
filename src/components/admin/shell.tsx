"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  Menu, X, PanelLeftClose, PanelLeftOpen, LogOut, LayoutDashboard, ReceiptText, FileText, MessagesSquare, Package, Boxes, TicketPercent,
  Users, BarChart3, Globe, Settings, Search, Circle, type LucideIcon,
} from "lucide-react";
import { cn } from "./ui/cn";
import { KeepScroll } from "./keep-scroll";
import { ScreenSearch } from "./screen-search";
import { BrandLogo } from "@/components/store/brand";
import type { AdminMenuGroup } from "@config/admin-menu";

/** Ícone por entrada do menu e por atalho do celular (só apresentação; a autorização é do servidor). */
const GROUP_ICONS: Record<string, LucideIcon> = {
  "Início": LayoutDashboard, "Pedidos": ReceiptText, "Orçamentos": FileText, "Mensagens": MessagesSquare, "Produtos": Package, "Estoque": Boxes,
  "Promoções": TicketPercent, "Clientes": Users, "Relatórios": BarChart3, "Páginas do site": Globe, "Configurações": Settings,
};
const QUICK_ICONS: Record<string, LucideIcon> = { "/admin": LayoutDashboard, "/admin/pedidos": ReceiptText, "/admin/atendimento": MessagesSquare, "/admin/produtos": Package, "/admin/estoque": Boxes };
const ROLE_LABEL: Record<string, string> = { admin: "Administrador", financeiro: "Financeiro", estoque: "Estoque", atendimento: "Atendimento" };

export type NavBadge = { count: number; severity: "ok" | "atencao" | "acao"; hint?: string };

/**
 * Casca do painel (Etapa 23A; redesenho 26A.1; menu curto em PAINEL_MENU.md: uma linha por entrada e as telas dela em abas no alto): sidebar recolhível no desktop (ícones), drawer no celular,
 * navegação por teclado (Esc fecha, foco visível) e `aria-current` no item ativo. Contador = algo que EXIGE atenção,
 * com a explicação em `title` (mouse) e em texto para leitor de tela (nada essencial depende de hover).
 * A preferência de recolher fica em localStorage — conveniência de exibição, nada sensível.
 */
export function AdminShell({ nav, user, storeName, signOut, signOutCompact, children, badges = {} }: {
  nav: AdminMenuGroup[]; user: { name: string; roles: string[] }; storeName: string;
  badges?: Record<string, NavBadge>;
  signOut: React.ReactNode; signOutCompact?: React.ReactNode; children: React.ReactNode;
}) {
  const pathname = usePathname();
  const [drawer, setDrawer] = useState(false);
  const [collapsed, setCollapsed] = useState(false);
  const [focusSearch, setFocusSearch] = useState(false);

  useEffect(() => { try { setCollapsed(localStorage.getItem("admin.sidebar") === "collapsed"); } catch { /* sem storage: expandido */ } }, []);
  useEffect(() => { setDrawer(false); }, [pathname]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") setDrawer(false); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
  const toggleCollapsed = () => setCollapsed((v) => { try { localStorage.setItem("admin.sidebar", v ? "expanded" : "collapsed"); } catch { /* ignora */ } return !v; });

  // item ativo = prefixo MAIS LONGO (ex.: /admin/analytics/produtos não acende também /admin/analytics)
  const hrefs = nav.flatMap((g) => g.items.map((i) => i.href));
  const activeHref = hrefs.filter((h) => (h === "/admin" ? pathname === "/admin" : pathname === h || pathname.startsWith(`${h}/`))).sort((a, b) => b.length - a.length)[0];
  const activeGroup = nav.find((g) => g.items.some((i) => i.href === activeHref));
  // abas só na tela principal de cada uma: dentro de um pedido ou produto há o "voltar" (e as abas do próprio produto)
  const tabs = activeGroup && activeGroup.items.length > 1 && pathname === activeHref ? activeGroup : null;
  const roles = user.roles.map((r) => ROLE_LABEL[r] ?? r).join(", ") || "sem papel";
  // atalhos do celular: até 4 destinos frequentes que o usuário PODE ver (o servidor continua autorizando cada rota)
  const QUICK: { href: string; label: string }[] = [
    { href: "/admin", label: "Início" },
    { href: "/admin/pedidos", label: "Pedidos" },
    { href: "/admin/atendimento", label: "Conversas" },
    { href: "/admin/produtos", label: "Produtos" },
    { href: "/admin/estoque", label: "Estoque" },
  ];
  const quick = QUICK.filter((q) => hrefs.includes(q.href)).slice(0, 4);
  // atalho com o nome da entrada conta a entrada inteira; o de uma tela (Conversas) conta a tela, como a aba
  const quickScreens = (q: { href: string; label: string }) => nav.find((g) => g.group === q.label)?.items.map((i) => i.href) ?? [q.href];

  const hint = (b: NavBadge) => `${b.count} ${b.hint ?? (b.count === 1 ? "pendente" : "pendentes")}`;
  const badgeTone = (urgent: boolean) => (urgent ? "bg-ad-danger-bg text-ad-danger" : "bg-ad-warning-bg text-ad-warning");

  /** Número de uma entrada: soma das telas dela, vermelho se qualquer uma for urgente. A linha do menu e a barra do celular usam ESTA. */
  const entryBadge = (screens: string[]) => {
    const pending = screens.flatMap((h) => (badges[h]?.count ? [badges[h]!] : []));
    return { total: pending.reduce((n, b) => n + b.count, 0), urgent: pending.some((b) => b.severity === "acao"), hints: pending.map(hint).join(", ") };
  };

  const navList = (compact: boolean) => (
    <nav aria-label="Seções do painel" className="flex-1 overflow-y-auto px-2 py-3">
      <ul className="space-y-0.5">
        {nav.map((g) => {
          const first = g.items[0]!;   // `visibleNav` já tirou o que a pessoa não pode ver: a entrada abre a primeira aba permitida
          const active = g === activeGroup; const Icon = GROUP_ICONS[g.group] ?? Circle;
          const { total, urgent, hints } = entryBadge(g.items.map((i) => i.href));
          const name = g.items.length === 1 && first.href !== "/admin" ? first.label : g.group;   // uma só tela permitida: a linha diz qual é (r260 B-1); "Início" fica (B-4)
          const tip = [compact ? name : g.items.length > 1 ? g.items.map((i) => i.label).join(" · ") : first.description, hints].filter(Boolean).join(" · ");
          return (
            <li key={g.group}>
              <Link href={first.href} aria-current={active ? (pathname === first.href ? "page" : "true") : undefined} title={tip || undefined}
                className={cn("relative flex min-h-11 items-center gap-2.5 rounded-lg px-3 text-sm transition-colors md:min-h-9",
                  compact && "justify-center px-0",
                  active ? "bg-ad-raised font-medium text-ad-ink shadow-sm ring-1 ring-ad-line" : "text-ad-ink-2 hover:bg-ad-raised/70 hover:text-ad-ink")}>
                {active && <span aria-hidden="true" className="absolute inset-y-2 left-0 w-[3px] rounded-full" style={{ background: "var(--ad-rgb)" }} />}
                <Icon aria-hidden="true" className={cn("h-4 w-4 shrink-0", active ? "text-ad-ink" : "text-ad-muted")} />
                <span className={cn("min-w-0 flex-1 truncate", compact && "sr-only")}>{name}</span>
                {total > 0 && <>
                  <span aria-hidden="true" className={cn("rounded-full px-1.5 text-[11px] font-semibold tabular-nums", badgeTone(urgent), compact && "absolute right-1 top-0.5 px-1 text-[10px]")}>{total}</span>
                  <span className="sr-only"> {hints}</span>
                </>}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );

  const abas = tabs && (
    <nav aria-label={`Telas de ${tabs.group}`} className="mb-5 flex flex-wrap gap-1.5 border-b border-ad-line pb-3 print:hidden">
      {tabs.items.map((i) => {
        const active = i.href === activeHref; const b = badges[i.href];
        return (
          <Link key={i.href} href={i.href} aria-current={active ? "page" : undefined} title={i.description}
            className={cn("inline-flex min-h-11 items-center gap-2 rounded-lg px-3 text-sm sm:min-h-9",
              active ? "bg-ad-accent font-medium text-ad-on-accent" : "border border-ad-line-strong bg-ad-raised text-ad-ink hover:bg-ad-subtle")}>
            {i.label}
            {b && b.count > 0 ? <>
              <span aria-hidden="true" className={cn("rounded-full px-1.5 text-[11px] font-semibold tabular-nums", badgeTone(b.severity === "acao"))}>{b.count}</span>
              <span className="sr-only"> {hint(b)}</span>
            </> : null}
          </Link>
        );
      })}
    </nav>
  );

  const rodape = (compact: boolean) => (
    <div className="border-t border-ad-line p-3 text-xs">
      <div className={cn("mb-2 min-w-0", compact && "sr-only")}>
        <span className="block truncate font-medium text-ad-ink">{user.name}</span>
        <span className="block truncate text-ad-muted">{roles}</span>
      </div>
      {compact && signOutCompact
        ? signOutCompact   // recolhido (64 px): só ícones, com nome acessível e rótulo no foco (account-actions.tsx; o texto não cabia e saía cortado)
        : <div className={cn("flex items-center gap-2 text-ad-muted", compact && "justify-center")}>{signOut}<LogOut aria-hidden="true" className="h-3.5 w-3.5" /></div>}
    </div>
  );

  const marca = (compact: boolean) => (
    <Link href="/admin" className={cn("flex min-w-0 items-center gap-2", compact && "sr-only")}>
      {/* prévia UI/UX: mesma marca da loja (∞ com traço RGB) em vez do "∞" em texto */}
      <span className="grid h-8 w-11 shrink-0 place-items-center rounded-lg bg-ad-raised ring-1 ring-ad-line"><BrandLogo variant="simbolo" className="h-auto w-9" label="Logotipo" /></span>
      <span className="min-w-0 leading-tight"><span className="block truncate text-sm font-semibold">{storeName}</span><span className="block text-[11px] text-ad-muted">Painel</span></span>
    </Link>
  );

  return (
    <div className="adm min-h-screen bg-ad-base text-ad-ink">
      <KeepScroll />{/* a página não sobe sozinha depois de salvar (PAINEL_ROLAGEM.md) */}
      <a href="#conteudo" className="sr-only focus:not-sr-only focus:absolute focus:left-2 focus:top-2 focus:z-50 focus:rounded focus:bg-ad-raised focus:px-3 focus:py-2 focus:text-sm focus:shadow">Ir para o conteúdo</a>

      {/* barra superior no celular */}
      <div className="sticky top-0 z-30 border-b border-ad-line bg-ad-raised/95 backdrop-blur md:hidden">
        <div className="flex items-center gap-2 px-2 py-1.5">
          <button type="button" onClick={() => setDrawer(true)} aria-label="Abrir menu" aria-expanded={drawer} aria-controls="menu-lateral"
            className="grid h-11 w-11 place-items-center rounded-lg hover:bg-ad-subtle">
            <Menu aria-hidden="true" className="h-5 w-5" />
          </button>
          {marca(false)}
        </div>
        <div aria-hidden="true" className="adm-linha-rgb opacity-70" />
      </div>

      <div className="flex">
        {/* sidebar desktop */}
        <aside id="menu-lateral" className={cn("sticky top-0 hidden h-screen shrink-0 flex-col border-r border-ad-line bg-ad-subtle md:flex", collapsed ? "z-20 w-16" : "w-64")}>
          <div className={cn("flex min-h-14 items-center justify-between gap-2 border-b border-ad-line px-3", collapsed && "justify-center")}>
            {marca(collapsed)}
            <button type="button" onClick={toggleCollapsed} aria-label={collapsed ? "Expandir menu" : "Recolher menu"} title={collapsed ? "Expandir menu" : "Recolher menu"}
              className="grid h-8 w-8 shrink-0 place-items-center rounded-lg text-ad-muted hover:bg-ad-raised hover:text-ad-ink">
              {collapsed ? <PanelLeftOpen aria-hidden="true" className="h-4 w-4" /> : <PanelLeftClose aria-hidden="true" className="h-4 w-4" />}
            </button>
          </div>
          {collapsed
            ? <button type="button" onClick={() => { setFocusSearch(true); toggleCollapsed(); }} aria-label="Ir para uma tela" title="Ir para uma tela"
                className="mx-auto mt-2 grid h-10 w-10 place-items-center rounded-lg text-ad-muted hover:bg-ad-raised hover:text-ad-ink"><Search aria-hidden="true" className="h-4 w-4" /></button>
            : <ScreenSearch nav={nav} autoFocus={focusSearch} />}
          {navList(collapsed)}
          {rodape(collapsed)}
        </aside>

        {/* drawer no celular */}
        {drawer && (
          <div className="fixed inset-0 z-40 md:hidden">
            <div className="absolute inset-0 bg-black/40" onClick={() => setDrawer(false)} aria-hidden="true" />
            <div role="dialog" aria-modal="true" aria-label="Menu do painel" className="absolute inset-y-0 left-0 flex w-[min(20rem,88vw)] flex-col bg-ad-subtle shadow-xl">
              <div className="flex min-h-14 items-center justify-between gap-2 border-b border-ad-line px-3">
                {marca(false)}
                <button type="button" onClick={() => setDrawer(false)} aria-label="Fechar menu" autoFocus
                  className="grid h-11 w-11 place-items-center rounded-lg hover:bg-ad-raised">
                  <X aria-hidden="true" className="h-5 w-5" />
                </button>
              </div>
              <ScreenSearch nav={nav} onPick={() => setDrawer(false)} />
              {navList(false)}
              {rodape(false)}
            </div>
          </div>
        )}

        <main id="conteudo" className="min-w-0 flex-1 px-4 pb-24 pt-5 md:px-8 md:py-8">
          <div className="mx-auto max-w-7xl">{abas}{children}</div>
        </main>
      </div>

      {/* prévia UI/UX: atalhos fixos no celular para as tarefas do dia (o menu completo continua no ☰ / "Mais") */}
      <nav aria-label="Atalhos do painel" className="fixed inset-x-0 bottom-0 z-30 border-t border-ad-line bg-ad-raised/95 pb-[env(safe-area-inset-bottom)] backdrop-blur md:hidden">
        <ul className="mx-auto grid max-w-lg grid-cols-5">
          {quick.map((q) => {
            const Icon = QUICK_ICONS[q.href] ?? Circle; const active = q.href === activeHref; const b = entryBadge(quickScreens(q));
            return (<li key={q.href}>
              <Link href={q.href} aria-current={active ? "page" : undefined}
                className={cn("relative flex min-h-14 flex-col items-center justify-center gap-0.5 text-[11px]", active ? "font-semibold text-ad-ink" : "text-ad-muted")}>
                {active && <span aria-hidden="true" className="absolute inset-x-5 top-0 h-[3px] rounded-b-full" style={{ background: "var(--ad-rgb)" }} />}
                <Icon aria-hidden="true" className="h-5 w-5" />{q.label}
                {b.total > 0 && <span className={cn("absolute left-1/2 top-1.5 ml-2 rounded-full px-1 text-[10px] font-semibold tabular-nums", badgeTone(b.urgent))}>{b.total}<span className="sr-only"> {b.hints}</span></span>}
              </Link></li>);
          })}
          <li><button type="button" onClick={() => setDrawer(true)} aria-expanded={drawer} aria-controls="menu-lateral"
            className="flex min-h-14 w-full flex-col items-center justify-center gap-0.5 text-[11px] text-ad-muted"><Menu aria-hidden="true" className="h-5 w-5" />Mais</button></li>
        </ul>
      </nav>
    </div>
  );
}
