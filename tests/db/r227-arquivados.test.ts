/**
 * R-227 (PR A): arquivados fora da lista de produtos, contagem da aba "Arquivados" e "Voltar para a lista" (sempre como rascunho).
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { db, truncateAll } from "./setup";
import { runSeed } from "../../prisma/seed/seed";
import { roles } from "@config/roles";
import type { SessionUser } from "@/modules/auth/rbac";
import * as P from "@/modules/products/products.service";

const admin: SessionUser = { id: "00000000-0000-4000-8000-0000000000d2", email: "a@x", name: "a", roles: ["admin"], permissions: [...roles.admin] };
const soLe: SessionUser = { ...admin, roles: ["x"], permissions: ["products.read"] };
const id: Record<string, string> = {};
const skus = (r: { items: { sku: string }[] }) => r.items.map((p) => p.sku).filter((s) => s.startsWith("R227-")).sort();
const status = async (productId: string) => (await db.product.findUniqueOrThrow({ where: { id: productId } })).status;
const listar = (f: Record<string, unknown> = {}) => P.listProducts(admin, { pageSize: 100, ...f });

beforeAll(async () => {
  process.env.SEED_ADMIN_PASSWORD = "dev-only-change-me";
  await truncateAll(); await runSeed();
  admin.id = (await db.user.findFirstOrThrow({ where: { email: "admin@infinity.local" } })).id;
  soLe.id = admin.id;
  for (const [sku, name] of [["R227-RASC", "Fita rascunho"], ["R227-PUBL", "Fita publicada"], ["R227-FORA", "Fita fora do ar"], ["R227-ARQ", "Controladora guardada"]])
    id[sku] = (await P.createProduct(admin, { sku, name })).id;
});
beforeEach(async () => {
  for (const [sku, s] of [["R227-RASC", "draft"], ["R227-PUBL", "active"], ["R227-FORA", "inactive"], ["R227-ARQ", "archived"]] as const)
    await db.product.update({ where: { id: id[sku] }, data: { status: s } });
  await db.auditLog.deleteMany({ where: { action: "product.status.changed" } });
});
afterAll(async () => { await truncateAll(); });

describe("R-227: arquivados separados", () => {
  it("a lista principal não mostra arquivado; a aba mostra só eles; a contagem bate", async () => {
    const todos = await listar();
    expect(skus(todos)).toEqual(["R227-FORA", "R227-PUBL", "R227-RASC"]);
    expect(todos.items.filter((p) => p.status === "archived")).toEqual([]);
    expect(todos.total).toBe(await db.product.count({ where: { deletedAt: null, status: { not: "archived" } } }));
    expect(todos.archivedTotal).toBe(1);
    const aba = await listar({ status: "archived" });
    expect(skus(aba)).toEqual(["R227-ARQ"]);
    expect(aba).toMatchObject({ total: 1, archivedTotal: 1 });
    expect(skus(await listar({ status: "draft" }))).toContain("R227-RASC");            // link antigo ?status= segue valendo
    expect(skus(await listar({ status: "inactive" }))).toEqual(["R227-FORA"]);
  });

  it("busca que só acha arquivado diz quantos estão em Arquivados", async () => {
    expect(await listar({ q: "guardada" })).toMatchObject({ total: 0, archivedMatches: 1 });
    expect(await listar({ q: "nada disso existe" })).toMatchObject({ total: 0, archivedMatches: 0 });
    expect(await listar({ q: "R227-ARQ", status: "draft" })).toMatchObject({ total: 0, archivedMatches: 1 });
    expect((await listar({ q: "Fita" })).archivedMatches).toBe(0);                     // achou na lista: sem aviso
  });

  it("\"Voltar para a lista\" volta como RASCUNHO, com auditoria; repetir não faz nada", async () => {
    expect(await P.restoreArchivedProduct(admin, id["R227-ARQ"])).toBe(true);
    expect(await status(id["R227-ARQ"])).toBe("draft");
    expect(await P.restoreArchivedProduct(admin, id["R227-ARQ"])).toBe(false);
    const logs = await db.auditLog.findMany({ where: { action: "product.status.changed", entityId: id["R227-ARQ"] } });
    expect(logs).toHaveLength(1);
    expect(logs[0]).toMatchObject({ actorType: "user", actorId: admin.id,before: { status: "archived" }, after: { status: "draft" } });
  });

  it("tela velha não despublica: só mexe em produto que ainda está arquivado", async () => {
    for (const sku of ["R227-PUBL", "R227-FORA", "R227-RASC"]) {
      const antes = await status(id[sku]);
      expect(await P.restoreArchivedProduct(admin, id[sku])).toBe(false);
      expect(await status(id[sku])).toBe(antes);
    }
  });

  it("dois cliques ao mesmo tempo voltam uma vez só", async () => {
    const r = await Promise.all([P.restoreArchivedProduct(admin, id["R227-ARQ"]), P.restoreArchivedProduct(admin, id["R227-ARQ"])]);
    expect(r.sort()).toEqual([false, true]);
    expect(await db.auditLog.count({ where: { action: "product.status.changed", entityId: id["R227-ARQ"] } })).toBe(1);
  });

  it("sem permissão de editar produto não volta", async () => {
    await expect(P.restoreArchivedProduct(soLe, id["R227-ARQ"])).rejects.toThrow();
    expect(await status(id["R227-ARQ"])).toBe("archived");
  });
});
