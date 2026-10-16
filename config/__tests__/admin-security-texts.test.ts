/**
 * B1 (R-02) — revisão do PR #69, P-10: nenhum texto do painel promete um e-mail que este código não manda. O B1 grava a
 * auditoria (`auth.mfa.*`, `auth.login.new_device`); o aviso por e-mail chega com os alertas da loja (sessão de E-mails, R-23).
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { ADMIN_ACTIONS } from "../admin-actions";

const PROMESSA = /\b(avisa|avisamos|avisaremos|enviamos|envia) (um |o )?(aviso )?(por )?e-mail\b/i;

describe("textos de segurança sem promessa de e-mail (P-10)", () => {
  it("as ações de acesso do catálogo dizem que fica registrado e que o aviso vem com os alertas", () => {
    for (const [k, d] of Object.entries(ADMIN_ACTIONS) as [string, { customer: string; operation: string; money: string; undo: string; risk?: string }][]) {
      if (!k.startsWith("access.")) continue;
      for (const t of [d.customer, d.operation, d.money, d.undo, d.risk ?? ""]) expect(t, k).not.toMatch(PROMESSA);
    }
    expect(ADMIN_ACTIONS["access.mfa_reset"].operation).toMatch(/alertas/i);
  });
  it("as mensagens de bloqueio do login e da reautenticação não prometem e-mail", () => {
    for (const f of ["src/app/(admin)/admin/actions.ts", "src/modules/auth/admin-mfa.service.ts", "src/modules/auth/step-up.ts"])
      expect(readFileSync(f, "utf8"), f).not.toMatch(PROMESSA);
  });
  it("o registro de riscos não diz que o B1 manda aviso de aparelho novo por e-mail", () => {
    const r02 = readFileSync("docs/06-riscos-e-bugs/RISK_REGISTER.md", "utf8").split(/\r?\n/).find((l) => l.startsWith("| R-02 |")) ?? "";
    expect(r02).not.toMatch(/aviso de aparelho novo por e-mail/i);
  });
});
