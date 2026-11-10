/**
 * Opção padrão escolhida no painel (pedido do dono, 10/11/2026 — docs/03-funcionalidades/OPCAO_PADRAO_PAINEL.md).
 * A página do produto e o Google (`offerForGoogle`) abrem na opção padrão à venda com preço; o painel não deixava escolher qual.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { db, truncateAll } from "./setup";
import { runSeed } from "../../prisma/seed/seed";
import { roles } from "@config/roles";
import type { SessionUser } from "@/modules/auth/rbac";
import * as P from "@/modules/products/products.service";
import { setChannelPrice } from "@/modules/pricing/pricing.service";
import { NotFoundError, ValidationError } from "@/lib/errors";
import { ForbiddenError } from "@/modules/auth/rbac";

const admin: SessionUser = { id: "00000000-0000-4000-8000-0000000000e1", email: "a@x", name: "a", roles: ["admin"], permissions: [...roles.admin] };
const semEscrita: SessionUser = { ...admin, id: "00000000-0000-4000-8000-0000000000e2", roles: ["atendimento"], permissions: (roles.admin as readonly string[]).filter((p) => p !== "products.write") as SessionUser["permissions"] };

let kit = ""; let outro = "";
const ofertas = async (productId: string) => db.productOffer.findMany({ where: { productId }, orderBy: { packQty: "asc" } });
const padroes = async (productId: string) => (await ofertas(productId)).filter((o) => o.isDefault).map((o) => o.label);
const id = async (productId: string, label: string) => (await db.productOffer.findFirstOrThrow({ where: { productId, label } })).id;

beforeAll(async () => {
  process.env.SEED_ADMIN_PASSWORD = "dev-only-change-me";
  await truncateAll(); await runSeed();
  admin.id = (await db.user.findFirstOrThrow({ where: { email: "admin@infinity.local" } })).id;
  semEscrita.id = admin.id;
  // o caso do dono: a padrão antiga está DESATIVADA, a loja cai no kit com 20
  kit = (await P.createProduct(admin, { sku: "OP-KIT", name: "Kit de teste" })).id;
  await db.productOffer.deleteMany({ where: { productId: kit } });
  await P.addOffer(admin, kit, { label: "Kit com 10 (antigo)", packQty: 1, isDefault: true, isActive: false });
  await P.addOffer(admin, kit, { label: "Kit com 10 unidades", packQty: 10 });
  await P.addOffer(admin, kit, { label: "Kit com 20", packQty: 20 });
  for (const [label, cents] of [["Kit com 10 unidades", 148790], ["Kit com 20", 279730]] as const)
    await setChannelPrice(admin, { channelCode: "site", offerId: await id(kit, label), regularPriceCents: cents });
  outro = (await P.createProduct(admin, { sku: "OP-OUTRO", name: "Outro produto" })).id;
});
afterAll(async () => { await truncateAll(); });

describe("setDefaultOffer", () => {
  it("torna padrão uma opção à venda, desmarca a antiga e o histórico guarda qual era", async () => {
    const r = await P.setDefaultOffer(admin, kit, await id(kit, "Kit com 10 unidades"));
    expect(r).toEqual({ changed: true, label: "Kit com 10 unidades" });
    expect(await padroes(kit)).toEqual(["Kit com 10 unidades"]);
    const log = await db.auditLog.findFirstOrThrow({ where: { entityId: kit, action: "product.offer.updated" }, orderBy: { createdAt: "desc" } });
    expect(log.after).toMatchObject({ isDefault: true });
    expect(log.before).toMatchObject({ label: "Kit com 10 unidades", previousDefault: [{ label: "Kit com 10 (antigo)" }] });
  });

  it("clique duplo: a 2ª vez não muda nada nem repete o histórico", async () => {
    const antes = await db.auditLog.count({ where: { entityId: kit } });
    const r = await P.setDefaultOffer(admin, kit, await id(kit, "Kit com 10 unidades"));
    expect(r).toEqual({ changed: false, label: "Kit com 10 unidades" });
    expect(await db.auditLog.count({ where: { entityId: kit } })).toBe(antes);
    expect(await padroes(kit)).toEqual(["Kit com 10 unidades"]);
  });

  it("opção desativada não vira padrão (a loja não a mostra); nada muda", async () => {
    const err = await P.setDefaultOffer(admin, kit, await id(kit, "Kit com 10 (antigo)")).catch((e) => e);
    expect(err).toBeInstanceOf(ValidationError);
    expect(err.message).toMatch(/desativada.*Reative/);
    expect(await padroes(kit)).toEqual(["Kit com 10 unidades"]);
  });

  it("opção de OUTRO produto é recusada como não encontrada (anti-IDOR); nada muda nos dois", async () => {
    const deOutro = (await ofertas(outro))[0]!;
    await expect(P.setDefaultOffer(admin, kit, deOutro.id)).rejects.toBeInstanceOf(NotFoundError);
    await expect(P.setDefaultOffer(admin, kit, "00000000-0000-4000-8000-00000000dead")).rejects.toBeInstanceOf(NotFoundError);
    expect(await padroes(kit)).toEqual(["Kit com 10 unidades"]);
    expect((await ofertas(outro)).map((o) => o.isDefault)).toEqual([deOutro.isDefault]);
  });

  it("sem products.write é recusado", async () => {
    await expect(P.setDefaultOffer(semEscrita, kit, await id(kit, "Kit com 20"))).rejects.toBeInstanceOf(ForbiddenError);
    expect(await padroes(kit)).toEqual(["Kit com 10 unidades"]);
  });

  it("dado antigo com duas padrões: tornar padrão deixa só uma", async () => {
    await db.productOffer.update({ where: { id: await id(kit, "Kit com 20") }, data: { isDefault: true } });
    const r = await P.setDefaultOffer(admin, kit, await id(kit, "Kit com 10 unidades"));
    expect(r.changed).toBe(true);
    expect(await padroes(kit)).toEqual(["Kit com 10 unidades"]);
  });

  it("concorrência: dois cliques em opções diferentes ao mesmo tempo terminam com UMA padrão", async () => {
    const [a, b] = [await id(kit, "Kit com 10 unidades"), await id(kit, "Kit com 20")];
    for (let i = 0; i < 5; i++) {
      await Promise.all([P.setDefaultOffer(admin, kit, b), P.setDefaultOffer(admin, kit, a)]);
      expect((await padroes(kit)).length).toBe(1);
    }
  });
});

describe("storeOpeningOffer (aviso ao desativar a padrão)", () => {
  it("diz em qual opção a loja abre: a padrão à venda com preço; sem ela, a primeira com preço; sem preço, nenhuma", async () => {
    await P.setDefaultOffer(admin, kit, await id(kit, "Kit com 10 unidades"));
    expect(await P.storeOpeningOffer(kit)).toMatchObject({ label: "Kit com 10 unidades", isDefault: true });
    await P.updateOffer(admin, await id(kit, "Kit com 10 unidades"), { isActive: false });   // desativou a padrão
    expect(await P.storeOpeningOffer(kit)).toMatchObject({ label: "Kit com 20", isDefault: false });
    await P.updateOffer(admin, await id(kit, "Kit com 20"), { isActive: false });
    expect(await P.storeOpeningOffer(kit)).toBeNull();
  });
});
