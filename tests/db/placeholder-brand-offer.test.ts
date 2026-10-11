/**
 * Acompanhamento do #44 (texto provisório): os dois caminhos que ainda deixavam um marcador chegar à loja sem passar pela
 * publicação — renomear uma MARCA que tem produto na loja e o RÓTULO de uma opção de venda de produto na loja.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { db, truncateAll } from "./setup";
import { runSeed } from "../../prisma/seed/seed";
import { roles } from "@config/roles";
import type { SessionUser } from "@/modules/auth/rbac";
import * as P from "@/modules/products/products.service";
import { updateBrand, createBrand } from "@/modules/brands/brands.service";
import { setChannelPrice } from "@/modules/pricing/pricing.service";
import { ValidationError } from "@/lib/errors";

const admin: SessionUser = { id: "00000000-0000-4000-8000-0000000000e1", email: "a@x", name: "a", roles: ["admin"], permissions: [...roles.admin] };
let ativo = ""; let rascunho = ""; let marcaLoja = ""; let marcaSemLoja = "";

async function pronto(sku: string, brandId: string) {
  const p = await P.createProduct(admin, { sku, name: `Produto ${sku}` });
  const offer = await db.productOffer.findFirstOrThrow({ where: { productId: p.id } });
  await setChannelPrice(admin, { channelCode: "site", offerId: offer.id, regularPriceCents: 1990 });
  await P.addImage(admin, p.id, { url: "/uploads/x.jpg" });
  await P.updateProduct(admin, p.id, { weightGrams: 100, heightMm: 10, widthMm: 10, lengthMm: 10, brandId });
  return p.id;
}

beforeAll(async () => {
  process.env.SEED_ADMIN_PASSWORD = "dev-only-change-me";
  await truncateAll(); await runSeed();
  admin.id = (await db.user.findFirstOrThrow({ where: { email: "admin@infinity.local" } })).id;
  marcaLoja = (await createBrand(admin, { name: "Marca Na Loja" })).id;
  marcaSemLoja = (await createBrand(admin, { name: "Marca Rascunho" })).id;
  ativo = await pronto("PH2-ATIVO", marcaLoja);
  await P.setProductStatus(admin, ativo, "active");
  rascunho = await pronto("PH2-RASCUNHO", marcaSemLoja);
});
afterAll(async () => { await truncateAll(); });

describe("marca com produto na loja", () => {
  it("renomear para texto provisório é recusado, dizendo o texto e quantos produtos estão na loja; nada muda", async () => {
    const err = await updateBrand(admin, marcaLoja, { name: "[CONFIRMAR_MARCA_NOVA]" }).catch((e) => e);
    expect(err).toBeInstanceOf(ValidationError);
    expect(err.message).toMatch(/\[CONFIRMAR_MARCA_NOVA\]/);
    expect(err.message).toMatch(/1 produto/);
    expect((await db.brand.findUniqueOrThrow({ where: { id: marcaLoja } })).name).toBe("Marca Na Loja");
  });

  it("marca sem produto na loja pode ter marcador (ainda não aparece ao cliente); nome real continua livre", async () => {
    await updateBrand(admin, marcaSemLoja, { name: "[CONFIRMAR_MARCA_X]" });
    await updateBrand(admin, marcaLoja, { name: "Marca Na Loja 2" });
    expect((await db.brand.findUniqueOrThrow({ where: { id: marcaLoja } })).name).toBe("Marca Na Loja 2");
  });
});

describe("opção de venda de produto na loja", () => {
  it("rótulo com texto provisório é recusado (editar, criar e reativar); nada muda", async () => {
    const offer = await db.productOffer.findFirstOrThrow({ where: { productId: ativo } });
    await expect(P.updateOffer(admin, offer.id, { label: "[CONFIGURAR_PACK]" })).rejects.toThrow(/Opção de venda “\[CONFIGURAR_PACK\]”/);
    expect((await db.productOffer.findUniqueOrThrow({ where: { id: offer.id } })).label).toBe(offer.label);
    await expect(P.addOffer(admin, ativo, { label: "[CONFIRMAR_PACK] 500", packQty: 500 })).rejects.toThrow(/\[CONFIRMAR_PACK\]/);
    const inativa = await db.productOffer.create({ data: { productId: ativo, label: "[CONFIGURAR_ANTIGA]", packQty: 1000, isActive: false } });
    await expect(P.updateOffer(admin, inativa.id, { isActive: true })).rejects.toThrow(/\[CONFIGURAR_ANTIGA\]/);
    expect((await db.productOffer.findUniqueOrThrow({ where: { id: inativa.id } })).isActive).toBe(false);
  });

  it("produto fora da loja: rótulo provisório continua permitido (a publicação barra depois)", async () => {
    const offer = await db.productOffer.findFirstOrThrow({ where: { productId: rascunho } });
    await P.updateOffer(admin, offer.id, { label: "[CONFIGURAR_PACK]" });
    expect((await db.productOffer.findUniqueOrThrow({ where: { id: offer.id } })).label).toBe("[CONFIGURAR_PACK]");
  });
});
