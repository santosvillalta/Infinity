/**
 * R-227 (PR A): arquivados fora da lista de produtos, contagem da aba "Arquivados" e "Voltar para a lista" (sempre como rascunho).
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { db, truncateAll } from "./setup";
import { runSeed } from "../../prisma/seed/seed";
import { roles } from "@config/roles";
import type { SessionUser } from "@/modules/auth/rbac";
import * as P from "@/modules/products/products.service";
import ProductsPage from "@/app/(admin)/admin/produtos/page";

vi.mock("@/lib/auth", () => ({ requireCurrentUser: async () => admin, currentUser: async () => admin }));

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

/** r265 B-1: devolver o último item da última página muda de página sem perder a mensagem da ação. Fica por último: cria 26 arquivados. */
describe("r265 B-1: mensagem na troca de página", () => {
  it("26 arquivados, um volta: a página 2 vai para a 1 levando msg, erro, aviso e ok", async () => {
    for (let i = 1; i <= 25; i++) await P.createProduct(admin, { sku: `R227-P${i}`, name: `Arquivado ${i}` });
    await db.product.updateMany({ where: { sku: { startsWith: "R227-P" } }, data: { status: "archived" } });
    await db.product.update({ where: { id: id["R227-PUBL"] }, data: { status: "archived" } });
    expect((await listar({ status: "archived" })).total).toBe(27);
    await db.product.updateMany({ where: { sku: { in: ["R227-ARQ", "R227-PUBL"] } }, data: { status: "draft" } });   // sobram 25: a página 2 some
    for (const key of ["msg", "erro", "aviso", "ok"]) {
      const e = await ProductsPage({ searchParams: Promise.resolve({ status: "archived", page: "2", [key]: "Voltou para a lista & pronto" }) }).then(() => null, (x: { digest?: string }) => x);
      const url = new URL(String(e?.digest).split(";")[2]!, "http://loja.test");
      expect([url.searchParams.get("status"), url.searchParams.get("page"), url.searchParams.get(key)]).toEqual(["archived", "1", "Voltou para a lista & pronto"]);
    }
  });
});
