/** LGPD, PR-L3 (R-08 §15): os avisos de privacidade ao dono não levam dado pessoal. */
import { describe, expect, it } from "vitest";
import { privacyOwnerNoticeEmail } from "../owner-notices";

describe("aviso ao dono — exclusão bloqueada e troca de e-mail contestada", () => {
  it("dizem o que aconteceu e o que fazer, sem nome nem e-mail", () => {
    for (const k of ["deletion_blocked", "deletion_held", "email_change_contested", "email_change_reverted"] as const) {
      const e = privacyOwnerNoticeEmail(k);
      expect(e.text).toContain("O que fazer");
      expect(e.text).toContain("não leva nome nem e-mail");
      expect(e.text + e.html).not.toMatch(/@[a-z0-9-]+\.[a-z]/i);
    }
  });
});
