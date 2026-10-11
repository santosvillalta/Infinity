/**
 * Etapa 24B.2.5 — GOLDEN SET de relevância da busca (regressão). Banco `_test`, produtos do seed publicados com dados
 * de TESTE e vocabulário de fixture (source = test_fixture). Cada linha: consulta → o que precisa vir primeiro / o que
 * precisa estar / o que NÃO pode aparecer. Gera test-results/search-golden.json (v2 × busca antiga, tempos).
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { db, truncateAll } from "./setup";
import { runSeed } from "../../prisma/seed/seed";
import { roles } from "@config/roles";
import type { SessionUser } from "@/modules/auth/rbac";
import { setChannelPrice } from "@/modules/pricing/pricing.service";
import { addImage, updateProduct } from "@/modules/products/products.service";
import { publishAsLegacy } from "./helpers/legacy-publish";
import { recordMovement } from "@/modules/inventory/inventory.service";
import { searchProducts } from "@/modules/search/search.service";
import { legacySearchIds } from "@/modules/search/legacy-search";
import { explain } from "@/modules/search/rank";
import { addSearchAlias } from "@/modules/search/search-aliases.service";
import { loadCatalog } from "@/app/(storefront)/c/load-catalog";

const admin: SessionUser = { id: "00000000-0000-4000-8000-000000000251", email: "a@x", name: "a", roles: ["admin"], permissions: [...roles.admin] };
const id: Record<string, string> = {}; const sku: Record<string, string> = {};
const RCV = ["RCV-MRV208N", "RCV-MRV412", "RCV-DH7508", "RCV-DH7512"];

async function publish(s: string, attrs: { pitch?: number; ambiente?: string; tensao?: number } = {}) {
  const p = await db.product.findUniqueOrThrow({ where: { sku: s }, include: { offers: { orderBy: { packQty: "asc" } } } });
  await db.product.update({ where: { id: p.id }, data: { needsReview: false, name: p.name.replace("[TITULO_INCOMPLETO] ", "") } });
  for (const o of p.offers) await setChannelPrice(admin, { channelCode: "site", offerId: o.id, regularPriceCents: 1000 });
  await addImage(admin, p.id, { url: `/uploads/${p.id}.jpg`, alt: "foto" });
  await updateProduct(admin, p.id, { weightGrams: 10, heightMm: 10, widthMm: 10, lengthMm: 10 });
  await recordMovement(admin, { productId: p.id, type: "in_", quantity: 50 });
  await publishAsLegacy(admin, p.id);                                            // marca provisória = dado anterior à regra
  for (const [slug, v] of Object.entries(attrs)) {
    const a = await db.attribute.findUniqueOrThrow({ where: { slug } });
    await db.productAttributeValue.create({ data: { productId: p.id, attributeId: a.id, ...(typeof v === "number" ? { valueNumber: v } : { valueText: v }) } });
  }
  id[s] = p.id; sku[p.id] = s;
}
const cat = async (slug: string) => (await db.category.findUniqueOrThrow({ where: { slug } })).id;

beforeAll(async () => {
  process.env.SEED_ADMIN_PASSWORD = "dev-only-change-me";
  await truncateAll(); await runSeed();
  await publish("PIX-P39-OUT", { pitch: 3.9, ambiente: "Outdoor" });
  await publish("PIX-P39-IN", { pitch: 3.9, ambiente: "Indoor" });
  await publish("PIX-P29", { pitch: 2.9 });
  await publish("PCB-P39", { pitch: 3.9 });
  for (const s of RCV) await publish(s, s === "RCV-MRV208N" ? { tensao: 5 } : {});   // mesma tensão de teste do catalog-listing; MRV412 fica SEM (desconhecida)
  const rcv = await cat("placas-receptoras");
  const add = (term: string, kind: string, target: object) => addSearchAlias(admin, { term, kind, target }, { source: "test_fixture" });
  for (const t of ["receiver", "receiver card", "placa receiver", "receptora"]) await add(t, t.startsWith("receiver") ? "english_name" : "synonym", { type: "category", categoryId: rcv });
  for (const t of ["externo", "externa"]) await add(t, "synonym", { type: "term", term: "outdoor" });
  for (const t of ["interno", "interna"]) await add(t, "synonym", { type: "term", term: "indoor" });
}, 120_000);
afterAll(async () => { await truncateAll(); await db.$disconnect(); });

type Row = { q: string; first?: string | string[]; only?: string[]; has?: string[]; not?: string[]; none?: boolean; above?: [string, string][] };
const GOLDEN: Row[] = [
  // receptoras: nome técnico, popular, inglês, abreviação — só placas receptoras
  ...["receiver", "receiver card", "receiving card", "placa receiver", "placa receptora", "receptora", "Placas Receptoras"].map((q) => ({ q, only: RCV })),
  // modelo/código: exato em primeiro e sozinho
  ...["MRV208", "mrv208", "mrv 208", "MRV208N", "MRV-208-N", "RCV-MRV208N"].map((q) => ({ q, only: ["RCV-MRV208N"] })),
  { q: "DH7508", only: ["RCV-DH7508"] }, { q: "dh 7512", only: ["RCV-DH7512"] },
  // pitch: P3.9 em todas as grafias → produtos P3.9; P2.9 nunca
  ...["P3.9", "P39", "p3 9", "p 3.9", "p3,9"].map((q) => ({ q, has: ["PIX-P39-OUT", "PIX-P39-IN", "PCB-P39"], not: ["PIX-P29"] })),
  { q: "pixel p3.9", first: ["PIX-P39-OUT", "PIX-P39-IN"], not: ["PIX-P29"] },
  ...["módulo p3.9", "modulo p39", "MÓDULO   P3.9"].map((q) => ({ q, first: "PCB-P39", not: ["PIX-P29"] })),
  // ambiente: inglês e português
  ...["outdoor", "externo", "pixel externo"].map((q) => ({ q, first: "PIX-P39-OUT" })),
  ...["indoor", "interno", "pixel interna"].map((q) => ({ q, first: "PIX-P39-IN" })),
  // erros de digitação em TEXTO
  { q: "recptora", only: RCV }, { q: "receving card", only: RCV }, { q: "modlo p39", first: "PCB-P39" },
  // hardening: atributo explícito contraditório sai; pitch sozinho continua amplo; tipo de peça dito ordena
  { q: "pixel externo", first: "PIX-P39-OUT", not: ["PIX-P39-IN"] }, { q: "pixel interno", first: "PIX-P39-IN", not: ["PIX-P39-OUT"] },
  { q: "pixel outdoor", first: "PIX-P39-OUT", not: ["PIX-P39-IN"] }, { q: "pixel indoor", first: "PIX-P39-IN", not: ["PIX-P39-OUT"] },
  { q: "pixel p3.9", has: ["PCB-P39"], above: [["PIX-P39-OUT", "PCB-P39"], ["PIX-P39-IN", "PCB-P39"]], not: ["PIX-P29"] },
  { q: "pcb p3.9", first: "PCB-P39", above: [["PCB-P39", "PIX-P39-OUT"], ["PCB-P39", "PIX-P39-IN"]] },
  { q: "receiving card 12v", has: ["RCV-MRV412"], not: ["RCV-MRV208N"] }, { q: "receiving card 5v", has: ["RCV-MRV208N"] },
  { q: "receiving card novastar", has: ["RCV-MRV208N", "RCV-MRV412", "RCV-DH7508"], above: [["RCV-MRV208N", "RCV-DH7508"]] },
  // recall preservado: sem valor inequívoco nada é excluído; atributo desconhecido (PCB sem "ambiente") fica
  { q: "pixel", has: ["PIX-P39-OUT", "PIX-P39-IN", "PIX-P29"] }, { q: "pixel indoor outdoor", has: ["PIX-P39-OUT", "PIX-P39-IN"] },
  { q: "outdoor pcb", first: "PCB-P39" }, { q: "externo", has: ["PCB-P39"], not: ["PIX-P39-IN"] },
  // negativos: nada absurdo
  { q: "banana", none: true }, { q: "xpto", none: true }, { q: "controladora", none: true }, { q: "fonte chaveada", none: true },
  { q: "DH", only: ["RCV-DH7508"] },                                                   // alias real "DH" (identificador); nada de dezenas de "parecidos"
  { q: "mrv 280", none: true },                                                        // código errado: não corrige em silêncio
];

const report: { q: string; v2: string[]; legacy: string[]; ms: number; why: string[] }[] = [];

describe("24B.2.5 — golden set", () => {
  for (const row of GOLDEN) {
    it(row.q, async () => {
      const r = await searchProducts(row.q);
      const got = r.ids.map((i) => sku[i] ?? `?${i}`);
      report.push({ q: row.q, v2: got, legacy: (await legacySearchIds(row.q, 50)).map((i) => sku[i] ?? `?${i}`), ms: r.ms, why: r.hits.slice(0, 3).map((h) => `${sku[h.productId]} ${explain(h)}`) });
      if (row.none) expect(got, row.q).toEqual([]);
      if (row.only) expect([...got].sort(), row.q).toEqual([...row.only].sort());
      if (row.first) expect([row.first].flat(), `${row.q} → ${got.join(",")}`).toContain(got[0]);
      for (const h of row.has ?? []) expect(got, row.q).toContain(h);
      for (const n of row.not ?? []) expect(got, row.q).not.toContain(n);
      for (const [a, b] of row.above ?? []) expect(got.indexOf(a) >= 0 ? got.indexOf(a) : Infinity, `${row.q}: ${a} acima de ${b} → ${got.join(",")}`).toBeLessThan(got.indexOf(b) < 0 ? Infinity : got.indexOf(b));
      expect(new Set(got).size).toBe(got.length);                                      // produto uma vez só (packs não duplicam)
    });
  }
});

describe("24B.2.5 — comportamento", () => {
  it("explicação interna do ranking (nunca exposta na loja)", async () => {
    const r = await searchProducts("MRV208");
    expect(explain(r.hits[0])).toMatch(/model_prefix|code_exact/);
    const rc = await searchProducts("receiver");
    expect(rc.hits.every((h) => h.reasons.some((x) => x.code === "category_alias"))).toBe(true);
  });
  it("você quis dizer: código sugere o modelo, sem trocar o resultado; texto sugere a palavra do catálogo", async () => {
    const c = await searchProducts("mrv 280");
    expect(c.ids).toEqual([]); expect(c.didYouMean).toMatch(/MRV208/);
    expect((await searchProducts("MRV208")).didYouMean).toBeNull();
  });
  it("sem resultado: categorias relacionadas com produto publicado; frase de problema sinalizada", async () => {
    const z = await searchProducts("placas receptoras novastar vx9999");
    expect(z.ids.length + z.relatedCategories.length).toBeGreaterThan(0);
    expect((await searchProducts("painel não acende metade")).query.problemLike).toBe(true);
  });
  it("código de pack antigo leva à oferta do pack, com UM card", async () => {
    const r = await searchProducts("PIX-P39-1000");
    expect(r.ids.map((i) => sku[i])).toEqual(["PIX-P39-OUT"]);
    expect(r.offerByProduct[id["PIX-P39-OUT"]]).toBeTruthy();
  });
  it("filtros e paginação continuam: busca + categoria, busca + marca, páginas", async () => {
    const inCat = (await loadCatalog({ q: "receiver" }, "placas-receptoras")).result.items.map((i) => i.sku).sort();
    expect(inCat).toEqual([...RCV].sort());
    expect((await loadCatalog({ q: "receiver", marca: "novastar" })).result.items.map((i) => i.sku).sort()).toEqual(["RCV-MRV208N", "RCV-MRV412"]);
    const p1 = await loadCatalog({ q: "receptora" }); expect(p1.result.total).toBe(4);
    const pub = JSON.stringify(p1.result);
    expect(pub).not.toMatch(/reasons|code_exact|category_alias|termNormalized|costCents|stockOnHand/);   // nada interno no público
  });
  it("entradas hostis: vazia, enorme, HTML, SQL, controle, só espaços", async () => {
    for (const q of ["", "   ", "<script>alert(1)</script>", "'; DROP TABLE products; --", "\u0000\u0007", " ".repeat(3000), "x".repeat(5000), "%_%_", "(11) 98888-7777", "fulano@exemplo.com"]) {
      const r = await searchProducts(q);
      expect(Array.isArray(r.ids)).toBe(true);
    }
    expect(await db.product.count()).toBeGreaterThan(0);                               // nada foi apagado
  });
  it("rollback: search.engine = legacy volta à busca antiga sem deploy", async () => {
    const { resetSearchEngineCacheForTests } = await import("@/modules/search/search.service");
    await db.setting.upsert({ where: { key: "search.engine" }, create: { key: "search.engine", value: "legacy", type: "string", group: "busca", label: "Motor da busca" }, update: { value: "legacy" } });
    resetSearchEngineCacheForTests();
    try { expect((await searchProducts("MRV208")).engine).toBe("legacy"); }
    finally { await db.setting.delete({ where: { key: "search.engine" } }); resetSearchEngineCacheForTests(); }
    expect((await searchProducts("MRV208")).engine).toBe("v2");
  });
  it("desempenho: p50/p95 de 120 buscas variadas (grava no relatório)", async () => {
    const qs = GOLDEN.map((g) => g.q); const times: number[] = [];
    for (let k = 0; k < 120; k++) { const t0 = performance.now(); await searchProducts(qs[k % qs.length]); times.push(performance.now() - t0); }
    times.sort((a, b) => a - b);
    const p50 = times[Math.floor(times.length * 0.5)], p95 = times[Math.floor(times.length * 0.95)];
    mkdirSync("test-results", { recursive: true });
    writeFileSync("test-results/search-golden.json", JSON.stringify({ p50: Math.round(p50), p95: Math.round(p95), rows: report }, null, 2));
    expect(p95).toBeLessThan(500);
  });
});
