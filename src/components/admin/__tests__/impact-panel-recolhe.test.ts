/**
 * Lote L7 (docs/03-funcionalidades/UIUX_L7_AVISOS_DE_IMPACTO.md), refeito na revisão do #124 (6384804506): o painel de impacto só vem
 * FECHADO para as ações de uma LISTA DE PERMITIDOS, por nome — sem dinheiro, e-mail, estoque, prazo legal, acesso nem código do
 * autenticador, e que se desfazem por completo. Qualquer outra ação (ou campo que mude no catálogo) → ABERTO (falha fechado).
 * Renderização real (react-dom/server); o texto continua na página nos dois casos.
 */
import { readFileSync } from "node:fs";
import { beforeAll, describe, expect, it } from "vitest";
import * as React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { ADMIN_ACTIONS, type AdminActionKey } from "@config/admin-actions";
const { createElement } = React;
(globalThis as unknown as { React: typeof React }).React = React;

type Panel = typeof import("../impact-panel");
let ImpactPanel: Panel["ImpactPanel"]; let collapsible: readonly string[] = [];
beforeAll(async () => { const m = await import("../impact-panel"); ImpactPanel = m.ImpactPanel; collapsible = [...((m as { IMPACT_COLLAPSIBLE?: Iterable<string> }).IMPACT_COLLAPSIBLE ?? [])]; });
const html = (action: string, props: Record<string, unknown> = {}) => renderToStaticMarkup(createElement(ImpactPanel, { action: action as AdminActionKey, ...props }));
const fechado = (h: string) => /<details/.test(h);

/** A lista, POR NOME (snapshot): mudar exige mudar este teste e justificar no PR. Re-revisão do #124 (6385194301): saíram
 *  support.status (reabrir soma reabertura, grava mensagem de sistema e zera o "aguardando desde") e calendar.event/promotion.unschedule
 *  (a tela usa OpsAction, que é sempre aberto). */
const PERMITIDOS = [
  "brand.change", "guide.draft", "offer.add", "offer.order", "offer.toggle", "product.archive", "product.unpublish", "promotion.draft",
  "quote.edit_accepted", "quote.start", "search.alias", "support.deescalate", "support.escalate",
];

describe("painel de impacto: lista de permitidos a recolher", () => {
  it("a lista é exatamente esta (por nome)", () => {
    expect([...collapsible].sort()).toEqual(PERMITIDOS);
  });
  it("cada permitida é reversível por completo, não financeira, sem risco, sem código do autenticador e sem efeito em dinheiro", () => {
    for (const k of PERMITIDOS) {
      const a = ADMIN_ACTIONS[k as AdminActionKey] as { cls: string; reversibility: string; money: string; risk?: string; stepUp?: boolean };
      expect(a.reversibility, k).toBe("reversible");
      expect(a.cls, k).not.toBe("financial");
      expect(a.risk, k).toBeUndefined();
      expect(a.stepUp, k).toBeUndefined();
      expect(a.money, k).toMatch(/^Nenhum/);
    }
  });
  it("só as permitidas vêm fechadas; TODO o resto do catálogo vem aberto", () => {
    for (const k of Object.keys(ADMIN_ACTIONS)) expect(fechado(html(k)), k).toBe(PERMITIDOS.includes(k));
  });
  it("as ações que a revisão apontou continuam ABERTAS (dinheiro no catálogo, e-mail, prazo, estoque, sem nada a desfazer)", () => {
    for (const k of ["quote.edit", "quote.edit_sent", "shipping.origin", "promotion.pause", "product.category", "category.change", "bundle.change",
      "order.shipment_save", "payment.verify", "refund.verify", "exception.verify", "tracking.refresh", "privacy.request_create", "product.publish", "store.company",
      "support.status", "calendar.event", "promotion.unschedule"])
      expect(fechado(html(k)), k).toBe(false);
  });
  it("falha fechado: se o catálogo mudar uma permitida (dinheiro, risco, código, reversibilidade), ela volta a vir aberta", () => {
    const a = ADMIN_ACTIONS["product.unpublish" as AdminActionKey] as Record<string, unknown>;
    const original = { ...a };
    try {
      expect(fechado(html("product.unpublish"))).toBe(true);
      for (const [campo, valor] of [["money", "O frete muda nos próximos pedidos."], ["risk", "cuidado"], ["stepUp", true], ["reversibility", "reversible_until"], ["cls", "financial"]] as const) {
        Object.assign(a, original, { [campo]: valor });
        expect(fechado(html("product.unpublish")), campo).toBe(false);
      }
    } finally { for (const k of Object.keys(a)) if (!(k in original)) delete a[k]; Object.assign(a, original); }
    expect(fechado(html("product.unpublish"))).toBe(true);
  });
  it("fechada: uma linha com os selos e 'Ver o que muda e como desfazer' (alvo de 44 px); o texto continua na página", () => {
    const h = html("product.unpublish");
    expect(h).toMatch(/<summary[^>]*\bmin-h-11\b[^>]*>[\s\S]*Ver o que muda e como desfazer[\s\S]*<\/summary>/);
    expect(h).toMatch(/Como desfazer:/);
    expect(h).toMatch(/data-testid="impacto-product.unpublish"/);
    expect(h).toMatch(/role="group" aria-label="O que acontece: /);
  });
  it("'sempreAberto' (usado pelo OpsAction, onde 'Entendi' vem logo depois) nunca recolhe", () => {
    expect(fechado(html("product.unpublish", { sempreAberto: true }))).toBe(false);
    expect(readFileSync("src/components/admin/ops-action.tsx", "utf8")).toMatch(/<ImpactPanel action=\{actionKey\} sempreAberto \/>/);
  });
  it("a 'Confirmação' (código do autenticador) e o risco ficam SEMPRE fora do que recolhe; o conteúdo extra também", () => {
    const src = readFileSync("src/components/admin/impact-panel.tsx", "utf8");
    expect(src.indexOf("</details>")).toBeGreaterThan(0);
    expect(src.indexOf("Confirmação:")).toBeGreaterThan(src.indexOf("</details>"));
    expect(src.indexOf('{"risk" in a && a.risk && ')).toBeGreaterThan(src.indexOf("</details>"));
    const h = html("product.unpublish", { extra: createElement("p", { "data-x": "extra" }, "aviso da tela") });
    expect(h).toMatch(/<\/details>/);
    expect(h.indexOf('data-x="extra"')).toBeGreaterThan(h.indexOf("</details>"));
  });
});
