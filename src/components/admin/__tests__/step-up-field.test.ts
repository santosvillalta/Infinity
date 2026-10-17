/**
 * B1 (R-02) — revisão do PR #69, P-8 e P-6 (renderização real, react-dom/server):
 *  - com 2FA ativo, o campo do código aparece SEMPRE (opcional enquanto a confirmação recente vale; obrigatório quando vence) —
 *    a página não "congela" sem campo quando a janela vence com o formulário aberto;
 *  - a atualização automática para depois de um tempo sem interação, abaixo dos 30 min de sessão parada (não mantém a sessão viva).
 */
import { beforeAll, describe, expect, it } from "vitest";
import * as React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { adminSecurity } from "@config/admin-security";
const { createElement } = React;
(globalThis as unknown as { React: typeof React }).React = React;

type Field = typeof import("../step-up-field");
type Idle = typeof import("../../auto-refresh-idle");
let StepUpField: Field["StepUpField"]; let idle: Idle;
beforeAll(async () => { ({ StepUpField } = await import("../step-up-field")); idle = await import("../../auto-refresh-idle"); });
const html = (p: { required: boolean; mfaEnabled: boolean }, extra: Record<string, unknown> = {}) =>
  renderToStaticMarkup(createElement(StepUpField, { stepUp: { ...p, remainingMinutes: 3, validMinutes: 5 }, ...extra }));

describe("campo do código (P-8)", () => {
  it("2FA ativo e confirmação recente: o campo aparece mesmo assim, marcado como opcional", () => {
    const h = html({ required: false, mfaEnabled: true });
    expect(h).toContain('name="stepUpCode"');
    expect(h).toContain('data-step-up-required="false"');
    expect(h).toMatch(/opcional/i);
  });
  it("janela vencida: o campo aparece marcado como obrigatório", () => {
    const h = html({ required: true, mfaEnabled: true });
    expect(h).toContain('name="stepUpCode"');
    expect(h).toContain('data-step-up-required="true"');
  });
  it("sem 2FA ativo: sem campo, com o caminho para ativar", () => {
    const h = html({ required: true, mfaEnabled: false });
    expect(h).not.toContain('name="stepUpCode"');
    expect(h).toContain('href="/admin/seguranca"');
  });
  it("versão compacta (linha de tabela): o mesmo campo, com rótulo acessível", () => {
    const h = html({ required: true, mfaEnabled: true }, { compact: true, id: "su-linha-1" });
    expect(h).toContain('name="stepUpCode"');
    expect(h).toMatch(/aria-label="Código do aplicativo autenticador"|<label[^>]*for="su-linha-1"/);
  });
  it("4ª revisão do #69 (M-1): trocar de celular e gerar códigos aceitam um código de RECUPERAÇÃO — o campo deixa digitar e diz isso", async () => {
    const h = html({ required: true, mfaEnabled: true }, { always: true, recovery: true, id: "su-trocar" });
    expect(h).toContain('name="stepUpCode"');
    expect(h).not.toMatch(/pattern="\[0-9 \]\{6,7\}"/);      // o código de recuperação tem letras e hífen
    expect(h).not.toContain('maxLength="7"');
    expect(h).toMatch(/código de recuperação/i);
    const { readFileSync } = await import("node:fs");
    expect(readFileSync("src/app/(admin)/admin/seguranca/page.tsx", "utf8")).toMatch(/<StepUpField[^>]*id="su-trocar"[^>]*\brecovery\b/);
    expect(readFileSync("src/components/admin/mfa-forms.tsx", "utf8")).toMatch(/<StepUpField[^>]*id="su-codigos"[^>]*\brecovery\b/);
    // nas demais ações críticas o campo continua só para os 6 dígitos
    expect(html({ required: true, mfaEnabled: true }, { always: true })).toMatch(/pattern="\[0-9 \]\{6,7\}"/);
  });
  it("5ª revisão do #69 (A-2/A-6): com recuperação, a SENHA vai junto no mesmo formulário e o rótulo diz os dois códigos", async () => {
    const h = html({ required: true, mfaEnabled: true }, { always: true, recovery: true, id: "su-trocar" });
    expect(h).toMatch(/Código do aplicativo ou de recuperação/);
    expect(h).toMatch(/name="stepUpPassword"/);
    expect(h).toMatch(/type="password"/);
    expect(h).toMatch(/autoComplete="current-password"|autocomplete="current-password"/i);
    expect(h).toMatch(/senha/i);
    expect(html({ required: true, mfaEnabled: true }, { always: true })).not.toMatch(/stepUpPassword/);
    // celular E códigos perdidos: a tela de entrar diz o caminho inteiro (outro administrador ou o comando de servidor)
    const { readFileSync } = await import("node:fs");
    expect(readFileSync("src/components/admin/login-code-form.tsx", "utf8")).toMatch(/comando de emergência no servidor/);
    // e o caminho "perdi o celular" diz a regra inteira: outro código de recuperação JUNTO COM A SENHA (A-2)
    expect(readFileSync("src/components/admin/login-code-form.tsx", "utf8")).toMatch(/outro<\/b> código de recuperação e a sua senha/);
  });
});

describe("atualização automática não mantém a sessão viva (P-6)", () => {
  it("a parada por inatividade vale SÓ no painel; na conta do cliente a atualização continua (2ª revisão do #69, N-13)", async () => {
    const { readFileSync } = await import("node:fs");
    for (const f of ["src/app/(admin)/admin/atendimento/page.tsx", "src/app/(admin)/admin/atendimento/[numero]/page.tsx"])
      expect(readFileSync(f, "utf8"), f).toMatch(/<AutoRefresh\b[^>]*\bstopWhenIdle\b/);
    for (const f of ["src/app/(storefront)/minha-conta/suporte/page.tsx", "src/app/(storefront)/minha-conta/suporte/[numero]/page.tsx"])
      expect(readFileSync(f, "utf8"), f).not.toMatch(/stopWhenIdle/);
    expect(readFileSync("src/components/auto-refresh.tsx", "utf8")).toMatch(/stopWhenIdle/);
  });
  it("para depois de N minutos sem tecla/toque/clique; N fica abaixo da sessão parada do painel", () => {
    expect(idle.AUTO_REFRESH_STOP_MINUTES).toBeLessThan(adminSecurity.session.idleMinutes);
    const t0 = Date.parse("2026-10-16T12:00:00Z");
    expect(idle.autoRefreshAllowed(t0, t0 + (idle.AUTO_REFRESH_STOP_MINUTES - 1) * 60_000)).toBe(true);
    expect(idle.autoRefreshAllowed(t0, t0 + idle.AUTO_REFRESH_STOP_MINUTES * 60_000)).toBe(false);
    expect(idle.autoRefreshAllowed(t0, t0 + 3 * 3_600_000)).toBe(false);
  });
});
