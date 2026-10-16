/**
 * B1 (R-02) — reautenticação nas ações críticas, travada pelo CÓDIGO (docs/05-seguranca/R-02_2FA_PAINEL.md §2.1 e §4.6):
 *  - a lista de chaves `stepUp` do catálogo é exatamente a do documento (pedido do dono: estorno, preço em massa, Empresa e
 *    WhatsApp, liberar códigos, usuários e papéis — mais a própria segurança);
 *  - toda server action ligada a uma dessas chaves (registro ACTION_IMPACT) chama `requireStepUp`;
 *  - toda tela que usa essas actions mostra o campo do código (`<StepUpField>`, direto ou pela prop `stepUp`);
 *  - a sessão do painel vem SEMPRE do servidor (`resolveAdminSession`) e o Auth.js só aceita o bilhete de uso único.
 */
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, sep } from "node:path";
import { describe, expect, it } from "vitest";
import { ADMIN_ACTIONS } from "../admin-actions";
import { ACTION_IMPACT } from "../admin-action-impact";

const ADMIN = join("src", "app", "(admin)", "admin");
const walk = (dir: string): string[] => readdirSync(dir).flatMap((n) => { const p = join(dir, n); return statSync(p).isDirectory() ? walk(p) : [p]; });
const read = (p: string) => readFileSync(p, "utf8");
const STEP_UP_KEYS = Object.entries(ADMIN_ACTIONS).filter(([, d]) => (d as { stepUp?: boolean }).stepUp === true).map(([k]) => k).sort();

/** Corpo de uma action exportada: do `export` dela até o próximo `export` do arquivo. */
function actionBody(file: string, name: string) {
  const src = read(file);
  const m = new RegExp(`^export (?:async )?function ${name}\\b|^export const ${name}\\s*=`, "m").exec(src);
  if (!m) throw new Error(`${name} não encontrada em ${file}`);
  const rest = src.slice(m.index + m[0].length);
  const next = rest.search(/^export /m);
  return next < 0 ? rest : rest.slice(0, next);
}
const stepUpActions = () => Object.entries(ACTION_IMPACT)
  .filter(([a, v]) => !a.startsWith("link:") && Array.isArray(v) && v.some((k) => STEP_UP_KEYS.includes(k)))
  .map(([a]) => { const i = a.lastIndexOf("/"); return { dir: a.slice(0, i), name: a.slice(i + 1), id: a }; });

describe("reautenticação nas ações críticas", () => {
  it("as chaves com reautenticação são exatamente as do documento", () => {
    expect(STEP_UP_KEYS).toEqual([
      "access.deactivate", "access.mfa_change", "access.mfa_reset", "access.password_reset", "access.reactivate", "access.recovery_regenerate", "access.revoke_all_sessions", "access.roles", "access.user_create",
      "cancellation.refund", "customer.unlock_codes", "promotion.publish", "promotion.resume", "promotion.update_live",
      "refund.confirm_manual", "refund.execute", "refund.return", "store.company",
    ]);
  });

  it("as actions críticas são as esperadas (estorno, promoção, Empresa, liberar códigos, usuários, segurança)", () => {
    expect(stepUpActions().map((a) => a.id).sort()).toEqual([
      "atendimento/codigos/unlockCodesAction", "empresa/saveCompanyAction",
      "pedidos/refundAction", "pos-venda/confirmManualRefundAction", "pos-venda/executeCancellationAction", "pos-venda/refundAction",
      "promocoes/resumePromotionAction", "promocoes/savePromotionAction",
      "seguranca/regenerateRecoveryCodesAction", "seguranca/startMfaChangeAction",
      "usuarios/createUserAction", "usuarios/resetMfaAction", "usuarios/resetPasswordAction", "usuarios/revokeAllSessionsAction", "usuarios/setActiveAction", "usuarios/setRolesAction",
    ]);
  });

  it("toda action ligada a uma chave com reautenticação chama requireStepUp", () => {
    const faltando = stepUpActions().filter(({ dir, name }) => !/\brequireStepUp\(/.test(actionBody(join(ADMIN, ...dir.split("/"), "actions.ts"), name)));
    expect(faltando.map((a) => a.id), "actions críticas sem requireStepUp").toEqual([]);
  });

  it("toda tela que liga uma action crítica mostra o campo do código (direto ou pela prop stepUp do formulário)", () => {
    const screens = [...walk(ADMIN), ...walk(join("src", "components", "admin"))].filter((f) => f.endsWith(".tsx"));
    const semCampo: string[] = [];
    for (const { name } of stepUpActions()) {
      for (const f of screens) {
        const code = read(f).split("\n").filter((l) => !l.startsWith("import ")).join("\n");
        if (!new RegExp(`\\b${name}\\b`).test(code)) continue;
        if (!/<StepUpField\b/.test(code) && !/\bstepUp=\{/.test(code)) semCampo.push(`${f.split(sep).slice(-3).join("/")} → ${name}`);
      }
    }
    expect(semCampo, "telas com action crítica e sem o campo do código").toEqual([]);
    // quem recebe a prop `stepUp` desenha o campo
    const recebem = screens.filter((f) => !f.endsWith("step-up-field.tsx") && /\bstepUp\??:\s*StepUpView\b/.test(read(f)));
    expect(recebem.length).toBeGreaterThan(0);
    for (const f of recebem) expect(read(f), f).toMatch(/<StepUpField\b/);
  });

  it("o painel de impacto avisa que a ação pede o código", () => {
    expect(read(join("src", "components", "admin", "impact-panel.tsx"))).toMatch(/stepUp/);
  });
});

describe("sessão do painel sempre do servidor", () => {
  it("currentUser e o middleware usam resolveAdminSession (nunca só o JWT ou o loadSessionUser direto)", () => {
    const auth = read(join("src", "lib", "auth.ts"));
    const current = auth.slice(auth.indexOf("export async function currentUser"));
    expect(current.slice(0, current.indexOf("\n}"))).toMatch(/resolveAdminSession\(/);
    expect(current.slice(0, current.indexOf("\n}"))).not.toMatch(/loadSessionUser\(/);
    expect(read(join("src", "middleware.ts"))).toMatch(/resolveAdminSession\(/);
  });
  it("o Auth.js só aceita o bilhete de uso único (o endpoint público não recebe mais e-mail e senha)", () => {
    const auth = read(join("src", "lib", "auth.ts"));
    expect(auth).toMatch(/credentials:\s*\{\s*ticket:\s*\{\}\s*\}/);
    expect(auth).toMatch(/consumeLoginTicket\(/);
    expect(auth).not.toMatch(/loginWithCredentials\(/);
  });
});
