/**
 * Lote L7 (docs/03-funcionalidades/UIUX_L7_AVISOS_DE_IMPACTO.md): o painel de impacto vem FECHADO (uma linha + "Ver o que muda e como
 * desfazer") só em ação não financeira, que se desfaz por completo ou não tem o que desfazer. Dinheiro, irreversível, "até um evento"
 * e compensável continuam abertos. Renderização real (react-dom/server); o texto continua na página nos dois casos.
 */
import { beforeAll, describe, expect, it } from "vitest";
import * as React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { ADMIN_ACTIONS, type AdminActionKey } from "@config/admin-actions";
const { createElement } = React;
(globalThis as unknown as { React: typeof React }).React = React;

type Panel = typeof import("../impact-panel");
let ImpactPanel: Panel["ImpactPanel"];
beforeAll(async () => { ({ ImpactPanel } = await import("../impact-panel")); });
const html = (action: string, extra?: React.ReactNode) => renderToStaticMarkup(createElement(ImpactPanel, { action: action as AdminActionKey, extra }));
const recolhivel = (k: string) => { const a = ADMIN_ACTIONS[k as AdminActionKey]; return a.cls !== "financial" && (a.reversibility === "reversible" || a.reversibility === "none"); };

describe("painel de impacto: quando vem fechado", () => {
  it("sensível e reversível (publicar produto): uma linha com os selos e 'Ver o que muda e como desfazer'; o texto continua na página", () => {
    const h = html("product.publish");
    expect(h).toMatch(/<details/);
    expect(h).toMatch(/<summary[^>]*>[\s\S]*Ver o que muda e como desfazer[\s\S]*<\/summary>/);
    expect(h).toMatch(/Como desfazer:/);                                               // dentro do <details>: leitor de tela e E2E ainda leem
    expect(h).toMatch(/data-testid="impacto-product.publish"/);
    expect(h).toMatch(/role="group" aria-label="O que acontece: /);
  });
  it("financeira (preço, custo, reativar promoção), irreversível e 'até um evento' continuam ABERTOS", () => {
    for (const k of ["price.set", "cost.set", "promotion.resume", "promotion.end", "promotion.publish"]) {
      const h = html(k);
      expect(h, k).not.toMatch(/<details/);
      expect(h, k).toMatch(/desfazer|Nada a desfazer/);
    }
  });
  it("a regra vale para TODO o catálogo de ações (nenhuma financeira ou irreversível recolhe)", () => {
    for (const k of Object.keys(ADMIN_ACTIONS)) expect(/<details/.test(html(k)), k).toBe(recolhivel(k));
  });
  it("a 'Confirmação' (código do autenticador) continua no HTML de uma ação recolhida com código", () => {
    const k = Object.keys(ADMIN_ACTIONS).find((x) => recolhivel(x) && "stepUp" in ADMIN_ACTIONS[x as AdminActionKey] && (ADMIN_ACTIONS[x as AdminActionKey] as { stepUp?: boolean }).stepUp);
    expect(k, "ao menos uma ação recolhível pede o código").toBeTruthy();
    expect(html(k!)).toMatch(/Confirmação:/);
  });
  it("o conteúdo extra da tela fica FORA do <details> (sempre à vista)", () => {
    const h = html("product.publish", createElement("p", { "data-x": "extra" }, "aviso da tela"));
    expect(h).toMatch(/<\/details>/);
    expect(h.indexOf('data-x="extra"')).toBeGreaterThan(h.indexOf("</details>"));
  });
});
