/**
 * Publicação bloqueada com texto provisório entre colchetes ([CONFIRMAR_…], [CONFIGURAR_…], [TITULO_INCOMPLETO]) nos
 * campos que o cliente vê. Regra no service (o mesmo que o painel chama); o painel mostra o campo e o texto.
 * Produto JÁ publicado com marcador: não é despublicado nem alterado — aparece em "Só os que precisam de revisão".
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { db, truncateAll } from "./setup";
import { runSeed } from "../../prisma/seed/seed";
import { roles } from "@config/roles";
import type { SessionUser } from "@/modules/auth/rbac";
import * as P from "@/modules/products/products.service";
import { setChannelPrice } from "@/modules/pricing/pricing.service";
import { ValidationError } from "@/lib/errors";
import { catalogListing } from "@/modules/catalog/catalog.service";

const admin: SessionUser = { id: "00000000-0000-4000-8000-0000000000d1", email: "a@x", name: "a", roles: ["admin"], permissions: [...roles.admin] };
let dh = ""; let novastar = "";

/** Produto de teste com tudo o que a publicação exige (preço, foto, medidas). */
async function pronto(sku: string, extra: Record<string, unknown> = {}) {
  const p = await P.createProduct(admin, { sku, name: `Produto ${sku}` });
  const offer = await db.productOffer.findFirstOrThrow({ where: { productId: p.id } });
  await setChannelPrice(admin, { channelCode: "site", offerId: offer.id, regularPriceCents: 1990 });
  await P.addImage(admin, p.id, { url: "/uploads/x.jpg" });
  await P.updateProduct(admin, p.id, { weightGrams: 100, heightMm: 10, widthMm: 10, lengthMm: 10, ...extra });
  return p.id;
}
const status = async (id: string) => (await db.product.findUniqueOrThrow({ where: { id } })).status;

beforeAll(async () => {
  process.env.SEED_ADMIN_PASSWORD = "dev-only-change-me";
  await truncateAll(); await runSeed();
  admin.id = (await db.user.findFirstOrThrow({ where: { email: "admin@infinity.local" } })).id;
  dh = (await db.brand.findFirstOrThrow({ where: { slug: "marca-dh-pendente" } })).id;          // nome "[CONFIRMAR_MARCA_DH]"
  novastar = (await db.brand.findFirstOrThrow({ where: { slug: "novastar" } })).id;
});
afterAll(async () => { await truncateAll(); });

describe("publicar com texto provisório", () => {
  it("marca provisória bloqueia a publicação, dizendo o campo e o texto; nada muda", async () => {
    const id = await pronto("PH-MARCA", { brandId: dh });
    const err = await P.setProductStatus(admin, id, "active").catch((e) => e);
    expect(err).toBeInstanceOf(ValidationError);
    expect(err.message).toMatch(/Marca “\[CONFIRMAR_MARCA_DH\]”/);
    expect(await status(id)).toBe("draft");
    expect((await P.publicationChecklist(id)).find((i) => i.key === "placeholder")).toMatchObject({ ok: false, required: true });
  });

  it("resumo e opção de venda com marcador também bloqueiam", async () => {
    const id = await pronto("PH-RESUMO", { shortDescription: "Placa [CONFIRMAR_COMPATIBILIDADE] para painéis" });
    await expect(P.setProductStatus(admin, id, "active")).rejects.toThrow(/Resumo “\[CONFIRMAR_COMPATIBILIDADE\]”/);
    const id2 = await pronto("PH-OFERTA");
    await db.productOffer.updateMany({ where: { productId: id2 }, data: { label: "[CONFIGURAR_PACK] unidades" } });
    await expect(P.setProductStatus(admin, id2, "active")).rejects.toThrow(/Opção de venda “\[CONFIGURAR_PACK\]”/);
  });

  it("colchete legítimo não bloqueia (só os marcadores de pendência)", async () => {
    const id = await pronto("PH-OK", { brandId: novastar, shortDescription: "Kit [100 un] compatível [P3.9 outdoor]" });
    await P.setProductStatus(admin, id, "active");
    expect(await status(id)).toBe("active");
  });

  it("descrição longa provisória NÃO bloqueia: a loja nunca a exibe (continua como recomendação)", async () => {
    const id = await pronto("PH-DESC", { descriptionHtml: "[CONFIGURAR_DESCRICAO]" });
    await P.setProductStatus(admin, id, "active");
    expect(await status(id)).toBe("active");
    expect((await P.publicationChecklist(id)).find((i) => i.key === "description")).toMatchObject({ ok: false, required: false });
  });
});

describe("produto já na loja", () => {
  it("editar colocando marcador num campo visível é recusado, com o campo e o texto; nada muda", async () => {
    const id = await pronto("PH-ATIVO-1", { shortDescription: "Resumo real" });
    await P.setProductStatus(admin, id, "active");
    await expect(P.updateProduct(admin, id, { shortDescription: "[TITULO_INCOMPLETO]" })).rejects.toThrow(/Resumo “\[TITULO_INCOMPLETO\]”/);
    await expect(P.updateProduct(admin, id, { name: "[TITULO_INCOMPLETO] Placa" })).rejects.toThrow(/Nome/);
    await expect(P.updateProduct(admin, id, { brandId: dh })).rejects.toThrow(/Marca/);
    const p = await db.product.findUniqueOrThrow({ where: { id } });
    expect([p.shortDescription, p.name, p.brandId, p.status]).toEqual(["Resumo real", "Produto PH-ATIVO-1", null, "active"]);
  });

  it("produto já publicado COM marcador (dado antigo): não é despublicado nem alterado; aparece em “precisa de revisão”", async () => {
    const id = await pronto("PH-LEGADO");
    await P.setProductStatus(admin, id, "active");
    await db.product.update({ where: { id }, data: { brandId: dh } });                          // simula dado anterior à regra
    await P.updateProduct(admin, id, { stockMin: 3 });                                           // editar OUTRO campo continua possível
    expect(await status(id)).toBe("active");
    expect((await db.product.findUniqueOrThrow({ where: { id } })).brandId).toBe(dh);
    expect((await P.publicationChecklist(id)).find((i) => i.key === "placeholder")!.ok).toBe(false);
    const fila = await P.listProducts(admin, { needsReview: true, pageSize: 100 });
    expect(fila.items.map((p) => p.id)).toContain(id);
    expect(fila.items.map((p) => p.sku)).not.toContain("PH-OK");                                   // sem marcador e revisado: fora da fila
  });
});

describe("vitrine: 2ª camada", () => {
  it("cartão de produto antigo publicado com marca provisória NÃO mostra a marca (como a página do produto)", async () => {
    const id = await pronto("PH-VITRINE", { brandId: novastar, name: "Placa vitrine PH" });
    await P.setProductStatus(admin, id, "active");
    await db.product.update({ where: { id }, data: { brandId: dh } });                          // dado anterior à regra
    const card = (await catalogListing({ q: "Placa vitrine PH", page: 1, pageSize: 50 })).items.find((c) => c.id === id);
    expect(card).toBeTruthy();
    expect(card!.brandName).toBeNull();
    await db.product.update({ where: { id }, data: { brandId: novastar } });
    const real = (await catalogListing({ q: "Placa vitrine PH", page: 1, pageSize: 50 })).items.find((c) => c.id === id);
    expect(real!.brandName).toBe("Novastar");                                                     // marca real continua aparecendo
  });
});
