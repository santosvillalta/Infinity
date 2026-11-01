/**
 * Revisor Geral RG-9 / R-184: trocar o endereço (slug) de produto ou categoria quebrava todo link antigo (404). Agora o endereço antigo fica
 * guardado e a loja redireciona (permanente) para o atual. Banco `_test`, serviços reais. A página só segue o redirecionamento de
 * produto/categoria que está NA LOJA (rascunho, arquivado e excluído continuam 404: o redirecionamento não revela nada que o endereço atual não revele).
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { db, truncateAll } from "./setup";
import { runSeed } from "../../prisma/seed/seed";
import { roles } from "@config/roles";
import type { SessionUser } from "@/modules/auth/rbac";
import { addImage, updateProduct } from "@/modules/products/products.service";
import { publishAsLegacy } from "./helpers/legacy-publish";
import { createCategory, updateCategory } from "@/modules/categories/categories.service";
import { resolveSlugRedirect } from "@/modules/catalog/slug-redirects";
import { recordMovement } from "@/modules/inventory/inventory.service";
import { setChannelPrice } from "@/modules/pricing/pricing.service";

const admin: SessionUser = { id: "00000000-0000-4000-8000-000000000184", email: "a@x", name: "a", roles: ["admin"], permissions: [...roles.admin] };
let pix = ""; let pixSlug = ""; let rcv = ""; let rcvSlug = "";

async function publish(sku: string) {
  const p = await db.product.findUniqueOrThrow({ where: { sku } });
  const offer = await db.productOffer.findFirstOrThrow({ where: { productId: p.id }, orderBy: { packQty: "asc" } });
  await db.product.update({ where: { id: p.id }, data: { needsReview: false } });
  await setChannelPrice(admin, { channelCode: "site", offerId: offer.id, regularPriceCents: 5_000, isActive: true });
  await addImage(admin, p.id, { url: `/uploads/${p.id}.jpg`, alt: "foto" });
  await updateProduct(admin, p.id, { weightGrams: 200, heightMm: 50, widthMm: 100, lengthMm: 150 });
  await recordMovement(admin, { productId: p.id, type: "in_", quantity: 100 });
  await publishAsLegacy(admin, p.id);                                            // marca provisória = dado anterior à regra (como no teste da página)
  return db.product.findUniqueOrThrow({ where: { id: p.id } });
}

beforeAll(async () => {
  process.env.SEED_ADMIN_PASSWORD = "dev-only-change-me";
  await truncateAll(); await runSeed();
  const a = await publish("PIX-P39-OUT"); pix = a.id; pixSlug = a.slug;
  const b = await publish("RCV-DH7508"); rcv = b.id; rcvSlug = b.slug;
  admin.id = (await db.user.create({ data: { email: "slug-adm@exemplo.com", name: "Adm", passwordHash: "x" } })).id;
}, 180_000);
afterAll(async () => { await truncateAll(); await db.$disconnect(); });

describe("RG-9 — produto: o endereço antigo redireciona para o atual", () => {
  it("sem troca, nada a redirecionar (o endereço atual não é redirecionamento de si mesmo)", async () => {
    expect(await resolveSlugRedirect("product", pixSlug)).toBeNull();
    expect(await db.slugRedirect.count({ where: { productId: pix } })).toBe(0);
  });
  it("trocar o slug guarda o antigo; o antigo aponta para o novo; o novo não redireciona", async () => {
    await updateProduct(admin, pix, { slug: "pixel-novo-endereco" });
    expect(await resolveSlugRedirect("product", pixSlug)).toBe("pixel-novo-endereco");
    expect(await resolveSlugRedirect("product", "pixel-novo-endereco")).toBeNull();
  });
  it("trocar de novo: TODOS os endereços antigos apontam para o atual (sem corrente de redirecionamentos)", async () => {
    await updateProduct(admin, pix, { slug: "pixel-endereco-final" });
    expect(await resolveSlugRedirect("product", pixSlug)).toBe("pixel-endereco-final");
    expect(await resolveSlugRedirect("product", "pixel-novo-endereco")).toBe("pixel-endereco-final");
  });
  it("voltar a um endereço antigo: ele passa a ser o atual (não redireciona para si) e o intermediário aponta para ele", async () => {
    await updateProduct(admin, pix, { slug: pixSlug });
    expect(await resolveSlugRedirect("product", pixSlug)).toBeNull();
    expect(await resolveSlugRedirect("product", "pixel-endereco-final")).toBe(pixSlug);
    expect(await db.slugRedirect.count({ where: { productId: pix, oldSlug: pixSlug } })).toBe(0);
  });
  it("outro produto NÃO herda o endereço antigo (e o endereço antigo de um não vaza para o outro)", async () => {
    await updateProduct(admin, rcv, { slug: "receptora-nova" });
    expect(await resolveSlugRedirect("product", rcvSlug)).toBe("receptora-nova");
    expect(await resolveSlugRedirect("product", "pixel-endereco-final")).toBe(pixSlug);
  });
  it("produto fora da loja (rascunho, arquivado, excluído): o redirecionamento não revela nada — 404 como sempre", async () => {
    await db.product.update({ where: { id: rcv }, data: { status: "draft" } });
    try { expect(await resolveSlugRedirect("product", rcvSlug)).toBeNull(); }
    finally { await db.product.update({ where: { id: rcv }, data: { status: "active" } }); }
    expect(await resolveSlugRedirect("product", rcvSlug)).toBe("receptora-nova");
    await db.product.update({ where: { id: rcv }, data: { deletedAt: new Date() } });
    try { expect(await resolveSlugRedirect("product", rcvSlug)).toBeNull(); }
    finally { await db.product.update({ where: { id: rcv }, data: { deletedAt: null } }); }
  });
  it("endereço em MAIÚSCULAS aponta para o atual em minúsculas (bateria do Revisor); endereço inexistente continua sem redirecionamento", async () => {
    expect(await resolveSlugRedirect("product", pixSlug.toUpperCase())).toBe(pixSlug);
    expect(await resolveSlugRedirect("product", "nao-existe-mesmo")).toBeNull();
    expect(await resolveSlugRedirect("product", "")).toBeNull();
  });
  it("um endereço que um produto NOVO passa a usar vale para o novo (a loja serve o atual primeiro; o antigo some do redirecionamento)", async () => {
    // pixSlug era antigo de rcv? não: usamos o antigo de rcv ("receptora" slug original) e um terceiro produto o assume
    const other = await db.product.findFirstOrThrow({ where: { sku: "PCB-P39" } });
    await updateProduct(admin, other.id, { slug: rcvSlug });
    expect(await resolveSlugRedirect("product", rcvSlug)).toBeNull();                 // agora é o endereço ATUAL de outro produto (rascunho aqui: 404, sem redirecionar)
    expect(await db.slugRedirect.count({ where: { oldSlug: rcvSlug } })).toBe(0);
  });
});

describe("RG-9 (M-2 da revisão do #187) — slug legado fora do padrão não derruba a troca", () => {
  it("slug antigo com MAIÚSCULA: a troca funciona e o histórico guarda a versão minúscula (o redirecionamento acha)", async () => {
    await db.$executeRaw`UPDATE products SET slug = 'Legado-ABC' WHERE id = ${pix}::uuid`;      // dado anterior à regra do zod
    await expect(updateProduct(admin, pix, { slug: "legado-novo" })).resolves.toBeTruthy();
    expect(await resolveSlugRedirect("product", "Legado-ABC")).toBe("legado-novo");
    expect(await resolveSlugRedirect("product", "legado-abc")).toBe("legado-novo");
    await updateProduct(admin, pix, { slug: pixSlug });
  });
  it("slug antigo que não vira padrão nem em minúsculas (sublinhado, acento): a troca FUNCIONA, só não guarda histórico (a troca nunca depende do histórico)", async () => {
    await db.$executeRaw`UPDATE products SET slug = 'legado_com_underscore' WHERE id = ${pix}::uuid`;
    await expect(updateProduct(admin, pix, { slug: "legado-ok" })).resolves.toBeTruthy();
    expect(await db.slugRedirect.count({ where: { productId: pix, oldSlug: { in: ["legado_com_underscore", "Legado_Com_Underscore"] } } })).toBe(0);
    await updateProduct(admin, pix, { slug: pixSlug });
    const cat = await createCategory(admin, { name: "Categoria legada", slug: "cat-legada" });
    await db.$executeRaw`UPDATE categories SET slug = 'Cat_Legada' WHERE id = ${cat.id}::uuid`;
    await expect(updateCategory(admin, cat.id, { slug: "cat-moderna" })).resolves.toBeTruthy();
  });
});

describe("RG-9 — categoria: o mesmo comportamento", () => {
  it("trocar o slug da categoria guarda o antigo e redireciona; categoria inativa/excluída não", async () => {
    const c = await createCategory(admin, { name: "Cabos de teste", slug: "cabos-teste" });
    await updateCategory(admin, c.id, { slug: "cabos-novos" });
    expect(await resolveSlugRedirect("category", "cabos-teste")).toBe("cabos-novos");
    expect(await resolveSlugRedirect("category", "cabos-novos")).toBeNull();
    expect(await resolveSlugRedirect("category", "CABOS-TESTE")).toBe("cabos-novos");
    await updateCategory(admin, c.id, { isActive: false });
    expect(await resolveSlugRedirect("category", "cabos-teste")).toBeNull();
  });
  it("produto e categoria têm listas separadas (o mesmo texto não cruza)", async () => {
    expect(await resolveSlugRedirect("product", "cabos-teste")).toBeNull();
    expect(await resolveSlugRedirect("category", pixSlug)).toBeNull();
  });
});

describe("RG-9 — o banco protege a lista", () => {
  it("exatamente um alvo; endereço antigo único por tipo", async () => {
    await expect(db.slugRedirect.create({ data: { oldSlug: "sem-alvo" } })).rejects.toThrow();
    const c = await db.category.findFirstOrThrow();
    await expect(db.slugRedirect.create({ data: { oldSlug: "dois-alvos", productId: pix, categoryId: c.id } })).rejects.toThrow();
    await expect(db.slugRedirect.create({ data: { oldSlug: "pixel-endereco-final", productId: rcv } })).rejects.toThrow();   // já é antigo de outro produto
  });
});
