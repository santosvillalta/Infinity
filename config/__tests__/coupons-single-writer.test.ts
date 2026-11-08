/**
 * Revisão r221 (M-1): UMA fonte de regra para criar/editar cupom. No código de produção, só `coupons-admin.service.ts` grava na
 * tabela `coupons` (com os tetos de `config/coupons.ts`, a "foto" e a auditoria), e o checkout grava só o USO (`couponRedemption`).
 * Uma porta lateral (como o antigo `upsertCoupon`) furaria os tetos que o dono aprovou.
 */
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, sep } from "node:path";
import { describe, expect, it } from "vitest";

const walk = (dir: string): string[] => readdirSync(dir).flatMap((n) => { const p = join(dir, n); return statSync(p).isDirectory() ? walk(p) : [p]; });
const files = walk("src").filter((f) => /\.(ts|tsx)$/.test(f) && !f.includes(`${sep}__tests__${sep}`)
  && !f.startsWith(join("src", "generated")));                                             // cliente gerado do Prisma
const WRITER = join("src", "modules", "coupons", "coupons-admin.service.ts");

describe("cupom: uma fonte de regra para criar e editar", () => {
  it("só coupons-admin.service.ts grava na tabela coupons (create/update/upsert/delete)", () => {
    const writes = files.filter((f) => f !== WRITER && /\bcoupon\.(create|createMany|update|updateMany|upsert|delete|deleteMany)\s*\(/.test(readFileSync(f, "utf8")));
    expect(writes.map((f) => f.split(sep).join("/"))).toEqual([]);
  });
  it("o antigo upsertCoupon / deactivateCoupon não existe mais no código de produção", () => {
    const old = files.filter((f) => /\b(upsertCoupon|deactivateCoupon)\b/.test(readFileSync(f, "utf8")));
    expect(old).toEqual([]);
  });
});
