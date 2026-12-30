/**
 * Apoio do E2E do carrinho por link (R-232). SÓ banco `_test`, nunca produção. Os produtos são criados pelo próprio teste, com código
 * único por execução: nada depende dos números nem da ordem dos dados das outras fixtures.
 *   criar <marca>    → dois produtos publicados (unidade e pacote de 100), com foto, preço e estoque; imprime nomes e códigos
 *   pausar <código>  · reativar <código> → a opção de venda sai e volta (é o "indisponível" do cliente)
 *   estoque <código> <n> → deixa o produto com n unidades livres
 *   retirar <marca>  → tira os produtos da loja no fim, para não aparecerem nos outros testes
 */
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import sharp from "sharp";
import { db } from "@/lib/db";
import { assertNotProduction } from "@/lib/runtime-guard";
import { uploadRoot } from "@/integrations/storage/local/local-storage";
import { getSellableStock, recordMovement } from "@/modules/inventory/inventory.service";
import { setChannelPrice } from "@/modules/pricing/pricing.service";
import { roles } from "@config/roles";
import type { SessionUser } from "@/modules/auth/rbac";

async function criar(marca: string) {
  const u = await db.user.findUniqueOrThrow({ where: { email: "admin@infinity.local" } });
  const admin: SessionUser = { id: u.id, email: u.email, name: u.name, roles: ["admin"], permissions: [...roles.admin] };
  const dir = path.join(uploadRoot(), "products", "e2e-link");
  await mkdir(dir, { recursive: true });
  await writeFile(path.join(dir, "foto.png"), await sharp({ create: { width: 600, height: 600, channels: 3, background: "#1d4ed8" } }).png().toBuffer());
  const um = async (letra: string, label: string, packQty: number, cents: number, kind?: "bundle") => {
    const sku = `LINK-${marca}-${letra}`;
    const p = await db.product.create({ data: { ...(kind ? { kind } : {}), sku, name: `Peça do link ${letra} ${marca}`, slug: sku.toLowerCase(), status: "active", needsReview: false, weightGrams: 2, heightMm: 5, widthMm: 5, lengthMm: 5 } });
    const o = await db.productOffer.create({ data: { productId: p.id, label, packQty, isDefault: true, sortOrder: 0 } });
    await db.productImage.create({ data: { productId: p.id, url: "/uploads/products/e2e-link/foto.png", isPrimary: true, sortOrder: 0 } });
    await setChannelPrice(admin, { channelCode: "site", offerId: o.id, regularPriceCents: cents });
    if (!kind) await recordMovement(admin, { productId: p.id, type: "in_", quantity: 100_000 });   // o estoque do kit vem das peças
    return { sku, name: p.name };
  };
  // `outra` (R-243): segunda peça por unidade, para o ajuste de duas linhas
  const feitos = { unidade: await um("A", "Unidade", 1, 1500), pacote: await um("B", "100 unidades", 100, 4000), outra: await um("C", "Unidade", 1, 2500) };
  // r293: kit de duas peças `unidade`, para os cliques seguidos num kit
  const kit = await um("K", "Kit", 1, 3000, "bundle");
  const [k, a] = await Promise.all([kit.sku, feitos.unidade.sku].map((sku) => db.product.findUniqueOrThrow({ where: { sku } })));
  await db.bundleItem.create({ data: { bundleProductId: k.id, componentProductId: a.id, quantity: 2 } });
  return { ...feitos, kit };
}

/** R-243: deixa o produto com exatamente `quantidade` unidades livres (estoque que caiu com o item já no carrinho). */
async function estoque(sku: string, quantidade: number) {
  const u = await db.user.findUniqueOrThrow({ where: { email: "admin@infinity.local" } });
  const admin: SessionUser = { id: u.id, email: u.email, name: u.name, roles: ["admin"], permissions: [...roles.admin] };
  const p = await db.product.findUniqueOrThrow({ where: { sku } });
  const agora = (await getSellableStock(p.id)).available;
  if (quantidade !== agora) await recordMovement(admin, { productId: p.id, type: quantidade > agora ? "in_" : "out", quantity: Math.abs(quantidade - agora), note: "teste" });
}

async function main() {
  assertNotProduction("scripts/e2e/shared-cart-fixture.ts");
  if (!/_test(\?|$)/.test(process.env.DATABASE_URL ?? "")) throw new Error("só banco _test");
  const [modo, arg, extra] = process.argv.slice(2);
  if (!arg || !["criar", "pausar", "reativar", "retirar", "estoque"].includes(modo ?? "")) throw new Error("uso: criar|pausar|reativar|retirar <marca ou código> · estoque <código> <n>");
  if (modo === "estoque") return estoque(arg, Number(extra));
  if (modo === "criar") return console.log(JSON.stringify(await criar(arg)));
  if (modo === "retirar") await db.product.updateMany({ where: { sku: { startsWith: `LINK-${arg}-` } }, data: { status: "draft", deletedAt: new Date() } });
  else await db.productOffer.updateMany({ where: { product: { sku: arg } }, data: { isActive: modo === "reativar" } });
}
main().then(() => db.$disconnect()).catch(async (e) => { console.error(e); await db.$disconnect(); process.exit(1); });
