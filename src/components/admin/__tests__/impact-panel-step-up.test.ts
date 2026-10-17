/**
 * B3 — 6ª conferência do PR #72 (docs/07-lancamento/PLANO_DE_EMERGENCIA.md §14; achado nas capturas S): o aviso de impacto das
 * ações de ACESSO dizia "se você não confirmou nos últimos 5 minutos", mas essas ações pedem o código TODA VEZ (é o que o campo e o
 * servidor fazem). Renderização real (react-dom/server). A regra "acesso pede sempre" tem uma fonte só, em `config/admin-actions.ts`.
 */
import { beforeAll, describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import * as React from "react";
import { renderToStaticMarkup } from "react-dom/server";
const { createElement } = React;
(globalThis as unknown as { React: typeof React }).React = React;

type Panel = typeof import("../impact-panel");
let ImpactPanel: Panel["ImpactPanel"];
beforeAll(async () => { ({ ImpactPanel } = await import("../impact-panel")); });
const html = (action: string) => renderToStaticMarkup(createElement(ImpactPanel, { action: action as never }));

describe("aviso de impacto: \"Confirmação\"", () => {
  for (const a of ["access.mfa_change", "access.recovery_regenerate", "access.revoke_all_sessions", "access.deactivate", "access.mfa_reset"]) {
    it(`${a}: pede o código toda vez (sem a janela de 5 minutos)`, () => {
      const h = html(a);
      expect(h).toMatch(/Confirmação:/);
      expect(h).toMatch(/toda vez/);
      expect(h).not.toMatch(/últimos 5 minutos/);
    });
  }
  it("ação crítica que não é de acesso (preço): continua a janela de 5 minutos", () => {
    const h = html("price.set");
    expect(h).toMatch(/últimos 5 minutos/);
    expect(h).not.toMatch(/toda vez/);
  });
  it("a regra \"acesso pede sempre\" mora em config/admin-actions.ts e o servidor a usa (sem cópia)", async () => {
    const cfg = await import("@config/admin-actions") as unknown as { stepUpAlwaysFresh?: (k: string) => boolean };
    expect(typeof cfg.stepUpAlwaysFresh).toBe("function");
    expect(cfg.stepUpAlwaysFresh!("access.mfa_change")).toBe(true);
    expect(cfg.stepUpAlwaysFresh!("price.set")).toBe(false);
    expect(readFileSync("src/modules/auth/step-up.ts", "utf8")).not.toMatch(/startsWith\("access\."\)/);
  });
});
