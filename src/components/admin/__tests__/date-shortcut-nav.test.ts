/**
 * Item 2 da prévia de UI/UX — faixa de atalhos de período (renderização real, react-dom/server). Um componente só para o
 * Financeiro (#41) e a lista de pedidos: atalho em uso marcado sem depender de hover (`aria-current`), "Todo o período" só
 * onde a tela não tem período inicial, outros filtros mantidos, alvo de toque de 40 px no celular.
 */
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import * as React from "react";
import { renderToStaticMarkup } from "react-dom/server";
const { createElement } = React;
(globalThis as unknown as { React: typeof React }).React = React;

type Mod = typeof import("../date-shortcut-nav");
let DateShortcutNav: Mod["DateShortcutNav"];
beforeAll(async () => {
  vi.useFakeTimers(); vi.setSystemTime(new Date("2026-10-11T15:00:00Z"));                // 11/10/2026, 12h em Brasília
  ({ DateShortcutNav } = await import("../date-shortcut-nav"));
});
afterAll(() => { vi.useRealTimers(); });
const html = (p: Parameters<Mod["DateShortcutNav"]>[0]) => renderToStaticMarkup(createElement(DateShortcutNav, p));
/** [rótulo, href, marcado] de cada atalho, na ordem. */
const links = (out: string) => [...out.matchAll(/<a ([^>]*)>([^<]*)<\/a>/g)].map(([, attrs, label]) =>
  [label, /href="([^"]*)"/.exec(attrs)![1].replace(/&amp;/g, "&"), /aria-current="page"/.test(attrs)] as const);

describe("DateShortcutNav", () => {
  it("lista de pedidos: 'Todo o período' primeiro e marcado quando não há período; os filtros da tela vão junto", () => {
    const out = html({ path: "/admin/pedidos", keep: { q: "ana", status: "paid" }, allLabel: "Todo o período" });
    expect(out).toContain('aria-label="Período"');
    expect(links(out)).toEqual([
      ["Todo o período", "/admin/pedidos?q=ana&status=paid", true],
      ["Hoje", "/admin/pedidos?from=2026-10-11&to=2026-10-11&q=ana&status=paid", false],
      ["7 dias", "/admin/pedidos?from=2026-10-05&to=2026-10-11&q=ana&status=paid", false],
      ["30 dias", "/admin/pedidos?from=2026-09-12&to=2026-10-11&q=ana&status=paid", false],
      ["Este mês", "/admin/pedidos?from=2026-10-01&to=2026-10-11&q=ana&status=paid", false],
      ["Mês passado", "/admin/pedidos?from=2026-09-01&to=2026-09-30&q=ana&status=paid", false],
    ]);
  });
  it("o atalho do período da tela fica marcado (e só ele)", () => {
    const out = links(html({ path: "/admin/pedidos", keep: {}, from: "2026-10-01", to: "2026-10-11", allLabel: "Todo o período" }));
    expect(out.filter(([, , on]) => on).map(([l]) => l)).toEqual(["Este mês"]);
  });
  it("intervalo digitado que não é atalho (ou só 'De'): nenhum marcado", () => {
    expect(links(html({ path: "/admin/pedidos", keep: {}, from: "2026-10-02", to: "2026-10-03", allLabel: "Todo o período" })).some(([, , on]) => on)).toBe(false);
    expect(links(html({ path: "/admin/pedidos", keep: {}, from: "2026-10-02", allLabel: "Todo o período" })).some(([, , on]) => on)).toBe(false);
  });
  it("Financeiro: sem 'Todo o período' e com os MESMOS links de antes (from, to, channel, g)", () => {
    const out = links(html({ path: "/admin/financeiro", keep: { channel: "all", g: "day" }, from: "2026-10-05", to: "2026-10-11" }));
    expect(out.map(([l]) => l)).toEqual(["Hoje", "7 dias", "30 dias", "Este mês", "Mês passado"]);
    expect(out[1]).toEqual(["7 dias", "/admin/financeiro?from=2026-10-05&to=2026-10-11&channel=all&g=day", true]);
  });
  it("celular: alvo de toque de 40 px; o marcado não depende de hover", () => {
    const out = html({ path: "/admin/pedidos", keep: {}, allLabel: "Todo o período" });
    expect(out.match(/min-h-10/g)).toHaveLength(6);
    const marked = [...out.matchAll(/<a ([^>]*)>/g)].map(([, a]) => a).filter((a) => a.includes('aria-current="page"'));
    expect(marked).toHaveLength(1);
    expect(marked[0]).toMatch(/class="[^"]*bg-ad-accent/);
  });
});
