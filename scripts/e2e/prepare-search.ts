/**
 * Prévia da BUSCA INTELIGENTE (24B.2.5) — roda DEPOIS de prepare-db/prepare-preview, SÓ em banco `_test`, nunca em produção.
 *  - publica mais produtos do seed com preço/estoque/foto de TESTE (marcados como tal) para a busca ter o que ranquear;
 *  - pitch/ambiente nos pixels (atributos de teste);
 *  - vocabulário de fixture (source = test_fixture): receptora/placa receiver → Placas receptoras; externo/interno → outdoor/indoor.
 *    "cartão rx" fica DE FORA de propósito: é o candidato a alias da demonstração;
 *  - eventos fictícios de busca (scripts/e2e/search-scenarios.ts, meta.fx = 1), REANCORADOS em "agora" a cada execução (26A.7).
 * Idempotente. Não toca pedidos, pagamentos nem clientes.
 */
import { db } from "@/lib/db";
import { roles } from "@config/roles";
import { assertNotProduction } from "@/lib/runtime-guard";
import { setChannelPrice } from "@/modules/pricing/pricing.service";
import { addImage, setProductStatus, updateProduct } from "@/modules/products/products.service";
import { recordMovement } from "@/modules/inventory/inventory.service";
import { addSearchAlias } from "@/modules/search/search-aliases.service";
import { seedSearchScenarios } from "./search-scenarios";

const NOTE = "estoque de teste da prévia (busca)";
const PRODUCTS: { sku: string; cents: number; attrs?: { pitch?: number; ambiente?: string } }[] = [
  { sku: "PIX-P39-OUT", cents: 4975, attrs: { pitch: 3.9, ambiente: "Outdoor" } },
  { sku: "PIX-P39-IN", cents: 4500, attrs: { pitch: 3.9, ambiente: "Indoor" } },
  { sku: "PIX-P29", cents: 5200, attrs: { pitch: 2.9 } },
  { sku: "RCV-MRV208N", cents: 30000 },
  { sku: "RCV-MRV412", cents: 42000 },
];

async function main() {
  assertNotProduction("scripts/e2e/prepare-search.ts");
  const dbName = new URL((process.env.DATABASE_URL ?? "").replace(/^postgres(ql)?:/, "http:")).pathname.slice(1);
  if (!dbName.endsWith("_test")) throw new Error(`Recusado: "${dbName}" não é um banco _test.`);
  const admin = { id: (await db.user.findFirstOrThrow({ where: { email: "admin@infinity.local" } })).id, email: "", name: "", roles: ["admin"], permissions: [...roles.admin] } as never;

  const ids: Record<string, string> = {};
  for (const p of PRODUCTS) {
    const prod = await db.product.findUniqueOrThrow({ where: { sku: p.sku }, include: { offers: true } });
    ids[p.sku] = prod.id;
    for (const [slug, v] of Object.entries(p.attrs ?? {})) {
      const a = await db.attribute.findUniqueOrThrow({ where: { slug } });
      const data = typeof v === "number" ? { valueNumber: v, valueText: null } : { valueText: v, valueNumber: null };
      await db.productAttributeValue.upsert({ where: { productId_attributeId: { productId: prod.id, attributeId: a.id } }, create: { productId: prod.id, attributeId: a.id, ...data }, update: data });
    }
    if (prod.status === "active") continue;
    await db.product.update({ where: { id: prod.id }, data: { needsReview: false, name: prod.name.replace("[TITULO_INCOMPLETO] ", "") } });
    for (const o of prod.offers) await setChannelPrice(admin, { channelCode: "site", offerId: o.id, regularPriceCents: p.cents });
    await updateProduct(admin, prod.id, { weightGrams: 50, heightMm: 20, widthMm: 90, lengthMm: 140 });
    if (!(await db.inventoryMovement.count({ where: { productId: prod.id, note: NOTE } }))) await recordMovement(admin, { productId: prod.id, type: "in_", quantity: 5000, note: NOTE });
    if (!(await db.productImage.count({ where: { productId: prod.id } }))) await addImage(admin, prod.id, { url: "/uploads/demo.jpg", alt: `${prod.name} (teste)` });
    await setProductStatus(admin, prod.id, "active");
  }
  ids["RCV-DH7508"] = (await db.product.findUniqueOrThrow({ where: { sku: "RCV-DH7508" } })).id;

  const rcv = (await db.category.findUniqueOrThrow({ where: { slug: "placas-receptoras" } })).id;
  const vocab: [string, string, object][] = [
    ["receptora", "synonym", { type: "category", categoryId: rcv }], ["placa receiver", "english_name", { type: "category", categoryId: rcv }],
    ["externo", "synonym", { type: "term", term: "outdoor" }], ["externa", "synonym", { type: "term", term: "outdoor" }],
    ["interno", "synonym", { type: "term", term: "indoor" }], ["interna", "synonym", { type: "term", term: "indoor" }],
  ];
  for (const [term, kind, target] of vocab) await addSearchAlias(admin, { term, kind, target }, { source: "test_fixture" });

  // 26A.7: os cenários usam janelas relativas ("7 dias × 28 anteriores"). Gravados uma vez só, envelheciam e o cenário L
  // deixava de valer dias depois. Agora cada preparação REANCORA a fixture em "agora": apaga SÓ os eventos fictícios
  // (meta.fx = 1, banco _test) e grava de novo. Ranking, algoritmo e limiares de produção não mudam.
  const removed = await db.analyticsEvent.deleteMany({ where: { meta: { path: ["fx"], equals: 1 } } });
  const r = await seedSearchScenarios(db, { mrv208: ids["RCV-MRV208N"], dh7508: ids["RCV-DH7508"], pixel: ids["PIX-P39-OUT"] });
  console.log(`eventos fictícios de busca reancorados em agora: ${removed.count} removidos, ${r.events} gravados`);
  console.log(`prévia da busca pronta em ${dbName}`);
  await db.$disconnect();
}
main().catch(async (e) => { console.error(e); await db.$disconnect(); process.exit(1); });
