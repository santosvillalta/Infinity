import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { db, truncateAll } from "./setup";
import { runSeed } from "../../prisma/seed/seed";
import { roles } from "@config/roles";
import type { SessionUser } from "@/modules/auth/rbac";
import { ForbiddenError } from "@/modules/auth/rbac";
import * as P from "@/modules/products/products.service";
import { findPublicProductBySlug, listPublicProducts, publicAvailability, PUBLIC_PRODUCT_SELECT, FORBIDDEN_PUBLIC_KEYS } from "@/modules/products/products.public-repo";
import { createCategory, updateCategory, deleteCategory, publicCategoryTree } from "@/modules/categories/categories.service";
import { createBrand, deleteBrand } from "@/modules/brands/brands.service";
import { setChannelPrice } from "@/modules/pricing/pricing.service";

const mk = (role: keyof typeof roles): SessionUser => ({ id: "00000000-0000-4000-8000-000000000001", email: "t@x", name: "t", roles: [role], permissions: [...roles[role]] });
const admin = mk("admin"); const atend = mk("atendimento"); const estoque = mk("estoque");

beforeAll(async () => { process.env.SEED_ADMIN_PASSWORD = "dev-only-change-me"; await truncateAll(); await runSeed(); });
afterAll(async () => { await truncateAll(); await db.$disconnect(); });

describe("Etapa 7 — produtos", () => {
  it("permissão é verificada no serviço: atendimento não cria, estoque cria (products.write)", async () => {
    await expect(P.createProduct(atend, { sku: "X-1", name: "Teste x" })).rejects.toThrow(ForbiddenError);
    const p = await P.createProduct(estoque, { sku: "FONTE-5V-40A", name: "Fonte chaveada 5V 40A" });
    expect(p.status).toBe("draft"); expect(p.slug).toBe("fonte-chaveada-5v-40a");
    expect(await db.productOffer.count({ where: { productId: p.id, packQty: 1 } })).toBe(1); // oferta "Unidade" automática
    expect(await db.auditLog.count({ where: { action: "product.created", entityId: p.id } })).toBe(1);
  });
  it("SKU duplicado, SKU inválido e slug duplicado são rejeitados; SKU não pode ser alterado", async () => {
    await expect(P.createProduct(admin, { sku: "PCB-P39", name: "Outro" })).rejects.toThrow(/já existe/);
    await expect(P.createProduct(admin, { sku: "pcb p39", name: "Outro" })).rejects.toThrow();
    await expect(P.createProduct(admin, { sku: "NOVO-1", name: "Outro", slug: "pcb-modulo-led-p3-9" })).rejects.toThrow(/Slug/);
    const p = await db.product.findUniqueOrThrow({ where: { sku: "PCB-P39" } });
    await expect(P.updateProduct(admin, p.id, { sku: "MUDOU" } as never)).resolves.toBeTruthy(); // ignorado pelo schema
    expect((await db.product.findUniqueOrThrow({ where: { id: p.id } })).sku).toBe("PCB-P39");
  });
  it("oferta duplicada (mesmo pack) e alias já usado são rejeitados; alias de oferta de outro produto é rejeitado", async () => {
    const pix = await db.product.findUniqueOrThrow({ where: { sku: "PIX-P39-OUT" } });
    await expect(P.addOffer(admin, pix.id, { label: "Cem", packQty: 100 })).rejects.toThrow(/Já existe oferta/);
    await expect(P.addAlias(admin, pix.id, { alias: "DH" })).rejects.toThrow(/já aponta/);
    const offerOther = await db.productOffer.findFirstOrThrow({ where: { product: { sku: "PCB-P39" } } });
    await expect(P.addAlias(admin, pix.id, { alias: "NOVO-ALIAS", offerId: offerOther.id })).rejects.toThrow(/não pertence/);
  });
  it("ativação bloqueada sem preço/imagem/dimensões; passa quando os requisitos existem; bundle sem BOM nunca ativa", async () => {
    const p = await db.product.findUniqueOrThrow({ where: { sku: "PCB-P39" } });
    await expect(P.setProductStatus(admin, p.id, "active")).rejects.toThrow(/ainda não pode aparecer na loja porque falta: .*preço no site.*foto.*peso e medidas/);
    const offer = await db.productOffer.findFirstOrThrow({ where: { productId: p.id, packQty: 1 } });
    await setChannelPrice(admin, { channelCode: "site", offerId: offer.id, regularPriceCents: 35000 }); // preço definido no painel, nunca copiado do ML (R12)
    await P.addImage(admin, p.id, { url: "/uploads/test.jpg" });
    await P.updateProduct(admin, p.id, { weightGrams: 500, heightMm: 50, widthMm: 200, lengthMm: 350 });
    expect(await P.activationBlockers(p.id)).toEqual([]);
    expect((await P.setProductStatus(admin, p.id, "active")).status).toBe("active");
    const kit = await db.product.findUniqueOrThrow({ where: { sku: "KIT-MANUT-P39" } });
    expect(await P.activationBlockers(kit.id)).toContain("Bundle sem composição (bundle_items)");
  });
  it("público: só produto active aparece; chaves internas nunca são retornadas; disponibilidade em faixa", async () => {
    const pub = await findPublicProductBySlug("pcb-modulo-led-p3-9");
    expect(pub).not.toBeNull();
    for (const k of FORBIDDEN_PUBLIC_KEYS) expect(pub).not.toHaveProperty(k);
    expect(Object.keys(PUBLIC_PRODUCT_SELECT).some((k) => (FORBIDDEN_PUBLIC_KEYS as readonly string[]).includes(k))).toBe(false);
    expect(await findPublicProductBySlug("pixel-led-p3-9-outdoor")).toBeNull(); // draft
    expect((await listPublicProducts()).map((p) => p.sku)).toEqual(["PCB-P39"]);
    expect(await publicAvailability(pub!.id)).toBe("out_of_stock");
    await db.inventoryMovement.create({ data: { productId: pub!.id, type: "in_", quantity: 50 } });
    expect(await publicAvailability(pub!.id)).toBe("in_stock");
    expect(pub).not.toHaveProperty("stockOnHandCached");
  });
  it("bundle: BOM só por ação explícita; componente inválido rejeitado; custo derivado aparece na view quando completo", async () => {
    const kit = await db.product.findUniqueOrThrow({ where: { sku: "KIT-MANUT-P39" } });
    const pcb = await db.product.findUniqueOrThrow({ where: { sku: "PCB-P39" } });
    const pix = await db.product.findUniqueOrThrow({ where: { sku: "PIX-P39-OUT" } });
    await expect(P.setBundleItems(admin, kit.id, [{ componentProductId: kit.id, quantity: 1 }])).rejects.toThrow(/si mesmo/);
    await P.setBundleItems(admin, kit.id, [{ componentProductId: pcb.id, quantity: 1 }, { componentProductId: pix.id, quantity: 100 }]);
    const semCusto = await db.$queryRaw<{ sku: string }[]>`SELECT sku FROM v_products_without_cost`;
    expect(semCusto.map((r) => r.sku)).not.toContain("KIT-MANUT-P39"); // PCB (180) e pixel (0,10) têm custo
    await P.setBundleItems(admin, kit.id, []); // devolve ao estado real (composição desconhecida)
    expect(await db.bundleItem.count({ where: { bundleProductId: kit.id } })).toBe(0);
  });
  it("categorias: ciclo e exclusão com produtos bloqueados; árvore pública só ativas", async () => {
    const a = await createCategory(admin, { name: "Cat A" }); const b = await createCategory(admin, { name: "Cat B", parentId: a.id });
    await expect(updateCategory(admin, a.id, { parentId: b.id })).rejects.toThrow(/Ciclo/);
    const cat = await db.category.findUniqueOrThrow({ where: { slug: "modulos-pcb" } });
    await expect(deleteCategory(admin, cat.id)).rejects.toThrow(/produtos/);
    await updateCategory(admin, b.id, { isActive: false });
    const tree = await publicCategoryTree();
    expect(tree.find((n) => n.slug === "cat-a")?.children).toEqual([]);
    await deleteCategory(admin, b.id); await deleteCategory(admin, a.id);
  });
  it("marcas: exclusão com produtos bloqueada", async () => {
    const nova = await db.brand.findUniqueOrThrow({ where: { slug: "novastar" } });
    await expect(deleteBrand(admin, nova.id)).rejects.toThrow(/produtos/);
    const b = await createBrand(admin, { name: "Colorlight" }); await deleteBrand(admin, b.id);
    expect(await db.brand.findUnique({ where: { slug: "colorlight" } })).toBeNull();
  });
  it("custos no getProduct só para quem tem costs.read", async () => {
    const p = await db.product.findUniqueOrThrow({ where: { sku: "PCB-P39" } });
    expect((await P.getProduct(admin, p.id)).costs.length).toBe(1);
    const readOnly: SessionUser = { ...atend, permissions: ["products.read"] };
    expect((await P.getProduct(readOnly, p.id)).costs.length).toBe(0);
  });
});
