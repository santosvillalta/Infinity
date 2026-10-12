/**
 * Bug da demonstração no /manutencao: ao enviar com erro, o aviso ficava fora da tela de quem estava no botão.
 * `revealFirstError` leva a pessoa até o erro (1º campo inválido; sem campo, o aviso geral) e `SubmitFeedback` repete o
 * aviso junto do botão. Os dois fluxos guiados (manutenção e orçamento) usam as mesmas peças.
 */
import * as React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { FIELDS_NOTICE, revealFirstError, SubmitFeedback } from "../guided-form";

// o vitest compila o JSX no modo clássico (como no teste B12 do painel de impacto): o React precisa estar no escopo global
(globalThis as unknown as { React: typeof React }).React = React;

type Fake = { name: string; scrollIntoView: ReturnType<typeof vi.fn>; focus: ReturnType<typeof vi.fn> };
const el = (name: string): Fake => ({ name, scrollIntoView: vi.fn(), focus: vi.fn() });
const root = (found: Record<string, Fake | null>) => ({ querySelector: (sel: string) => found[sel] ?? null }) as unknown as ParentNode;
const INVALID = "[aria-invalid='true']"; const ALERT = "[data-form-error]";

describe("revealFirstError — leva a pessoa até o erro", () => {
  it("com campo inválido: rola até o centro da tela e põe o foco nele (sem rolar de novo)", () => {
    const campo = el("telefone");
    expect(revealFirstError(root({ [INVALID]: campo, [ALERT]: el("aviso") }))).toBe(campo);
    expect(campo.scrollIntoView).toHaveBeenCalledWith(expect.objectContaining({ block: "center" }));
    expect(campo.focus).toHaveBeenCalledWith({ preventScroll: true });
  });
  it("sem campo inválido: vai ao aviso geral do formulário", () => {
    const aviso = el("aviso");
    expect(revealFirstError(root({ [ALERT]: aviso }))).toBe(aviso);
    expect(aviso.focus).toHaveBeenCalledWith({ preventScroll: true });
  });
  it("sem erro na tela: não mexe em nada", () => {
    expect(revealFirstError(root({}))).toBeNull();
    expect(revealFirstError(null)).toBeNull();
  });
});

describe("SubmitFeedback — o aviso junto do botão de enviar", () => {
  const html = (p: { error: string | null; fieldsInvalid: boolean }) => renderToStaticMarkup(React.createElement(SubmitFeedback, p));
  it("erro geral (servidor, conexão): o próprio aviso, como alerta que recebe o foco", () => {
    const h = html({ error: "Origem não permitida.", fieldsInvalid: false });
    expect(h).toMatch(/role="alert"/);
    expect(h).toMatch(/data-form-error/);
    expect(h).toMatch(/tabindex="-1"/i);
    expect(h).toContain("Origem não permitida.");
  });
  it("campos com erro: o aviso curto", () => {
    expect(FIELDS_NOTICE).toBe("Confira os campos destacados acima.");
    expect(html({ error: null, fieldsInvalid: true })).toContain(FIELDS_NOTICE);
  });
  it("sem erro: nada", () => {
    expect(html({ error: null, fieldsInvalid: false })).toBe("");
  });
});
