/**
 * B3 — 5ª revisão do PR #72 (docs/07-lancamento/PLANO_DE_EMERGENCIA.md §13), no banco, escrito ANTES da correção:
 *  - M5-1 ("fantasma no restore"): o ESCRITOR começa primeiro — "Criar usuário" ou "Reativar" já gravou e ainda não confirmou —
 *    e o `restore-owner` começa no meio. A conta criada/reativada NÃO pode sobreviver ativa ao restore;
 *  - B5-1: desativar de novo uma conta já desativada pelo servidor não apaga a marca da guarda do M4-3;
 *  - B5-9: `--confirmar` só vale com banco `_test`.
 */
import { readFileSync } from "node:fs";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

/** Pausa a gravação do escritor DEPOIS de gravar (a auditoria vem na mesma transação), antes de confirmar. */
const gate = vi.hoisted(() => ({ action: null as null | string, entered: null as null | (() => void), release: null as null | Promise<void> }));
vi.mock("@/modules/audit/audit.service", async (orig) => {
  const m = await orig<typeof import("@/modules/audit/audit.service")>();
  return { ...m, audit: async (...a: Parameters<typeof m.audit>) => {
    const r = await m.audit(...a);
    if (gate.action && a[0].action === gate.action) { gate.action = null; gate.entered?.(); await gate.release; }
    return r;
  } };
});

const { db, truncateAll } = await import("./setup");
const { runSeed } = await import("../../prisma/seed/seed");
const { roles } = await import("@config/roles");
const { hashPassword } = await import("@/lib/password");
const { serverRestoreOwner } = await import("@/modules/auth/admin-mfa.service");
const Users = await import("@/modules/users/users.service");
type SessionUser = import("@/modules/auth/rbac").SessionUser;

let n = 0;
async function staff(role: "admin" | "financeiro" | "atendimento") {
  const email = `${role}.emerg6.${++n}@exemplo.com`;
  const r = await db.role.findUniqueOrThrow({ where: { code: role } });
  const u = await db.user.create({ data: { email, name: `Pessoa ${n}`, passwordHash: await hashPassword("Senha-Forte-Do-Painel-2026!"), isActive: true } });
  await db.userRole.create({ data: { userId: u.id, roleId: r.id } });
  return { id: u.id, email };
}
const asActor = (id: string, email: string): SessionUser => ({ id, email, name: "Ator", roles: ["admin"], permissions: [...roles.admin] });
const lockWaits = async () => (await db.$queryRaw<{ n: number }[]>`SELECT count(*)::int AS n FROM pg_stat_activity WHERE datname = current_database() AND wait_event_type = 'Lock'`)[0]!.n;
async function waitBlocked(p: Promise<unknown>) {
  let done = false; p.then(() => { done = true; }, () => { done = true; });
  for (let i = 0; i < 200 && !done; i++) { if (await lockWaits() > 0) return true; await new Promise((r) => setTimeout(r, 50)); }
  return false;
}
/** O escritor grava e PARA antes de confirmar; o restore começa; depois o escritor confirma. Devolve os dois resultados. */
async function writerFirst<T>(action: string, writer: () => Promise<T>, ownerEmail: string) {
  let entered!: () => void; const inside = new Promise<void>((r) => { entered = r; });
  let release!: () => void; gate.release = new Promise<void>((r) => { release = r; });
  gate.entered = entered; gate.action = action;
  const w = writer(); w.catch(() => undefined);
  await inside;                                               // o escritor já gravou (sem confirmar)
  const restore = serverRestoreOwner(ownerEmail, "Teste — M5-1"); restore.catch(() => undefined);
  expect(await waitBlocked(restore)).toBe(true);              // o restore espera o escritor (trava da linha do ator ou da tabela)
  release();
  const [rw, rr] = await Promise.allSettled([w, restore]);
  return { writer: rw, restore: rr };
}
const reactivateAll = () => db.user.updateMany({ data: { isActive: true } });

beforeAll(async () => { process.env.SEED_ADMIN_PASSWORD = "dev-only-change-me"; await truncateAll(); await runSeed(); }, 120_000);
afterAll(async () => { gate.action = null; await truncateAll(); await db.$disconnect(); });

describe("M5-1 — o escritor começou primeiro: a conta nova ou reativada não sobrevive ao restore", () => {
  it("'Criar usuário' (administrador) gravado e não confirmado quando o restore começa → a conta nova termina DESATIVADA", async () => {
    const dono = await staff("admin"); const r = await staff("admin");
    const email = `fantasma.criado.${++n}@exemplo.com`;
    const res = await writerFirst("user.created", () => Users.createUser(asActor(r.id, r.email), { name: "Conta do invasor", email, roles: ["admin"] }), dono.email);
    expect(res.restore.status).toBe("fulfilled");
    const novo = await db.user.findUnique({ where: { email } });
    if (novo) expect(novo.isActive).toBe(false);              // criada antes do restore → desativada por ele
    expect(await db.user.count({ where: { isActive: true, id: { not: dono.id } } })).toBe(0);
    await reactivateAll();
  });

  it("'Reativar' (conta desativada pela tela) gravado e não confirmado quando o restore começa → a conta termina DESATIVADA", async () => {
    const dono = await staff("admin"); const r = await staff("admin"); const t = await staff("atendimento");
    await Users.setUserActive(asActor(r.id, r.email), t.id, false);
    const res = await writerFirst("user.activated", () => Users.setUserActive(asActor(r.id, r.email), t.id, true), dono.email);
    expect(res.restore.status).toBe("fulfilled");
    expect((await db.user.findUniqueOrThrow({ where: { id: t.id } })).isActive).toBe(false);
    expect(await db.user.count({ where: { isActive: true, id: { not: dono.id } } })).toBe(0);
    await reactivateAll();
  });
});

describe("B5-1 / B5-9", () => {
  it("B5-1: 'Desativar' de novo uma conta já desativada pelo servidor é recusado e a guarda do M4-3 continua valendo", async () => {
    const dono = await staff("admin"); const a = await staff("atendimento");
    const owner = asActor(dono.id, dono.email);
    await Users.serverSetUserActive(a.email, false, "Teste — servidor");
    await expect(Users.setUserActive(owner, a.id, false)).rejects.toThrow(/já está desativad|nada a mudar/i);
    await expect(Users.setUserActive(owner, a.id, true)).rejects.toThrow(/senha provisória/i);
    await reactivateAll();
  });

  it("B5-9: `--confirmar` só vale com banco `_test` (em produção, só no terminal)", () => {
    const s = readFileSync("scripts/ops/admin-restore-owner.ts", "utf8");
    expect(s).toMatch(/current_database\(\)/);
    expect(s).toMatch(/_test/);
  });
});
