/**
 * Ordem das opções de venda pelas setas do painel (pedido do dono, 10/11/2026 — docs/03-funcionalidades/OPCAO_PADRAO_PAINEL.md):
 * "eu defino qual fica em cima e qual fica em baixo". A de cima (à venda, com preço) é a que a página do produto abre e a que vai ao Google
 * (`offerForGoogle`). O painel não deixava mudar a ordem nem a opção que abre.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { db, truncateAll } from "./setup";
import { runSeed } from "../../prisma/seed/seed";
import { roles } from "@config/roles";
import type { SessionUser } from "@/modules/auth/rbac";
import * as P from "@/modules/products/products.service";
import { setChannelPrice } from "@/modules/pricing/pricing.service";
import { ConflictError, NotFoundError } from "@/lib/errors";
import { ForbiddenError } from "@/modules/auth/rbac";

const admin: SessionUser = { id: "00000000-0000-4000-8000-0000000000e1", email: "a@x", name: "a", roles: ["admin"], permissions: [...roles.admin] };
const semEscrita: SessionUser = { ...admin, roles: ["atendimento"], permissions: (roles.admin as readonly string[]).filter((p) => p !== "products.write") as SessionUser["permissions"] };

let kit = ""; let outro = "";
const ANTIGO = "Kit com 10 (antigo)", DEZ = "Kit com 10 unidades", VINTE = "Kit com 20";
const ordem = async (productId = kit) => (await db.productOffer.findMany({ where: { productId }, orderBy: [{ sortOrder: "asc" }, { packQty: "asc" }] })).map((o) => o.label);
const padroes = async (productId = kit) => (await db.productOffer.findMany({ where: { productId, isDefault: true } })).map((o) => o.label);
const id = async (label: string, productId = kit) => (await db.productOffer.findFirstOrThrow({ where: { productId, label } })).id;
const historico = () => db.auditLog.count({ where: { entityId: kit, action: "product.offer.reordered" } });

beforeAll(async () => {
  process.env.SEED_ADMIN_PASSWORD = "dev-only-change-me";
  await truncateAll(); await runSeed();
  admin.id = (await db.user.findFirstOrThrow({ where: { email: "admin@infinity.local" } })).id;
  semEscrita.id = admin.id;
  // o caso do dono (KIT-RCV-10): a padrão antiga está DESATIVADA e o "Kit com 20" vem antes do "Kit com 10 unidades" → a loja abre no de 20
  kit = (await P.createProduct(admin, { sku: "OP-KIT", name: "Kit de teste" })).id;
  await db.productOffer.deleteMany({ where: { productId: kit } });
  await P.addOffer(admin, kit, { label: ANTIGO, packQty: 1, isDefault: true, isActive: false, sortOrder: 0 });
  await P.addOffer(admin, kit, { label: VINTE, packQty: 20, sortOrder: 1 });
  await P.addOffer(admin, kit, { label: DEZ, packQty: 10, sortOrder: 2 });
  for (const [label, cents] of [[DEZ, 148790], [VINTE, 279730]] as const)
    await setChannelPrice(admin, { channelCode: "site", offerId: await id(label), regularPriceCents: cents });
  outro = (await P.createProduct(admin, { sku: "OP-OUTRO", name: "Outro produto" })).id;
});
afterAll(async () => { await truncateAll(); });

describe("moveOffer (setas)", () => {
  it("antes: a loja abre no Kit com 20; subir o Kit com 10 unidades faz a loja e o Google abrirem nele, com histórico", async () => {
    expect(await P.storeOpeningOffer(kit)).toMatchObject({ label: VINTE });
    const r = await P.moveOffer(admin, kit, await id(DEZ), "up", await id(VINTE));
    expect(r).toEqual({ changed: true, label: DEZ });
    expect(await ordem()).toEqual([ANTIGO, DEZ, VINTE]);
    expect(await padroes()).toEqual([DEZ]);                         // a marca fica só na 1ª À VENDA (a antiga desativada perde)
    expect(await P.storeOpeningOffer(kit)).toMatchObject({ label: DEZ, isDefault: true });
    const log = await db.auditLog.findFirstOrThrow({ where: { entityId: kit, action: "product.offer.reordered" } });
    expect(log.before).toMatchObject({ order: [ANTIGO, VINTE, DEZ], defaults: [ANTIGO] });
    expect(log.after).toMatchObject({ order: [ANTIGO, DEZ, VINTE], default: DEZ, moved: DEZ, direction: "up" });
  });

  it("clique duplo / reenvio: o mesmo clique não troca de volta nem repete o histórico", async () => {
    const antes = await historico();
    expect(await P.moveOffer(admin, kit, await id(DEZ), "up", await id(VINTE))).toEqual({ changed: false, label: DEZ });
    expect(await ordem()).toEqual([ANTIGO, DEZ, VINTE]);
    expect(await historico()).toBe(antes);
  });

  it("a ordem mudou em outra tela (vizinha antiga): recusa sem trocar nada", async () => {
    const err = await P.moveOffer(admin, kit, await id(VINTE), "up", await id(ANTIGO)).catch((e) => e);
    expect(err).toBeInstanceOf(ConflictError);
    expect(err.message).toMatch(/ordem das opções mudou/);
    expect(await ordem()).toEqual([ANTIGO, DEZ, VINTE]);
  });

  it("opção ou vizinha de OUTRO produto, ou inexistente: não encontrada (anti-IDOR); nada muda", async () => {
    const deOutro = (await db.productOffer.findFirstOrThrow({ where: { productId: outro } })).id;
    await expect(P.moveOffer(admin, kit, deOutro, "up", await id(DEZ))).rejects.toBeInstanceOf(NotFoundError);
    await expect(P.moveOffer(admin, kit, await id(DEZ), "up", deOutro)).rejects.toBeInstanceOf(NotFoundError);
    await expect(P.moveOffer(admin, outro, deOutro, "up", "00000000-0000-4000-8000-00000000dead")).rejects.toBeInstanceOf(NotFoundError);
    expect(await ordem()).toEqual([ANTIGO, DEZ, VINTE]);
  });

  it("sem products.write é recusado", async () => {
    await expect(P.moveOffer(semEscrita, kit, await id(VINTE), "up", await id(DEZ))).rejects.toBeInstanceOf(ForbiddenError);
    expect(await ordem()).toEqual([ANTIGO, DEZ, VINTE]);
  });

  it("opção desativada pode ir para cima, mas a loja abre na 1ª À VENDA (a marca segue a 1ª à venda)", async () => {
    await P.moveOffer(admin, kit, await id(ANTIGO), "down", await id(DEZ));
    expect(await ordem()).toEqual([DEZ, ANTIGO, VINTE]);
    await P.moveOffer(admin, kit, await id(ANTIGO), "up", await id(DEZ));
    expect(await ordem()).toEqual([ANTIGO, DEZ, VINTE]);
    expect(await padroes()).toEqual([DEZ]);
    expect(await P.storeOpeningOffer(kit)).toMatchObject({ label: DEZ });
  });

  it("concorrência: duas abas com a mesma tela movendo opções diferentes não embaralham — termina com UMA marca e ordem coerente", async () => {
    const [a, b, c] = [await id(ANTIGO), await id(DEZ), await id(VINTE)];   // tela: ANTIGO, DEZ, VINTE
    const rs = await Promise.allSettled([P.moveOffer(admin, kit, b, "up", a), P.moveOffer(admin, kit, c, "up", b)]);
    const falhas = rs.filter((x) => x.status === "rejected").map((x) => (x as PromiseRejectedResult).reason);
    expect(falhas.length).toBe(1);
    expect(falhas[0]).toBeInstanceOf(ConflictError);
    expect((await padroes()).length).toBe(1);
    expect(new Set(await ordem()).size).toBe(3);
  });
});

describe("storeOpeningOffer (aviso ao desativar a de cima)", () => {
  it("a 1ª à venda com preço; sem ela, nenhuma", async () => {
    const [primeira, segunda] = (await ordem()).filter((l) => l !== ANTIGO);   // a ordem depende de qual aba ganhou acima
    expect(await P.storeOpeningOffer(kit)).toMatchObject({ label: primeira });
    await P.updateOffer(admin, await id(primeira!), { isActive: false });
    expect(await P.storeOpeningOffer(kit)).toMatchObject({ label: segunda });
    await P.updateOffer(admin, await id(segunda!), { isActive: false });
    expect(await P.storeOpeningOffer(kit)).toBeNull();
  });
});
