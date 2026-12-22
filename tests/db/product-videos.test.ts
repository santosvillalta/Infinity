/**
 * VÍDEOS NA PÁGINA DO PRODUTO (Arq 52 — docs/03-funcionalidades/VIDEO_NO_PRODUTO.md) com o banco real:
 *  - serviço: enviar, teto por produto (3) e de espaço, nada órfão no disco, remover (arquivo + linha), ordem, descrição, permissão, auditoria;
 *  - leitura pública: só produto PUBLICADO (rascunho/arquivado = lista vazia e rota 404), cache e Range da rota;
 *  - rota de envio: defesas antes de ler o corpo e recusa de foto no lugar do vídeo;
 *  - PROVA DE IDENTIDADE: feed do Google, JSON-LD, metadados/OG, DTO da página, vitrine, início e relacionados saem BYTE A BYTE iguais antes e
 *    depois de o produto ganhar vídeo, e de novo depois de remover.
 */
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { env } from "@config/env";
import { db, truncateAll } from "./setup";
import { runSeed } from "../../prisma/seed/seed";
import { roles } from "@config/roles";
import { productVideoLimits } from "@config/product-videos";
import { ForbiddenError, type SessionUser } from "@/modules/auth/rbac";
import { NotFoundError } from "@/lib/errors";
import { setChannelPrice } from "@/modules/pricing/pricing.service";
import { addImage, setProductStatus, updateProduct } from "@/modules/products/products.service";
import { recordMovement } from "@/modules/inventory/inventory.service";
import { browseCatalog, getPublicProductPage, homeData, productPageView, publicGtin, relatedProducts } from "@/modules/catalog/catalog.service";
import { reviewsForJsonLd } from "@/modules/product-feedback/reviews.service";
import { jsonLdOffer } from "@/modules/seo/google-offer";
import { getMerchantFeedXml, resetMerchantFeedCache } from "@/modules/seo/merchant-feed";
import { productJsonLd, productMetadata, type PublicProductForSeo } from "@/modules/seo/seo.service";
import { setPrivateFileStorageForTests } from "@/modules/storage/storage.service";
import type { PrivateFileStorage } from "@/modules/storage/ports/private-file-storage";
import { validateProductVideo } from "@/modules/product-videos/product-video-validate";
import { addVideo, listVideosForAdmin, moveVideo, readVideoForAdmin, removeVideo, updateVideoAlt } from "@/modules/product-videos/product-videos.service";
import { publicProductVideos, readPublicProductVideo } from "@/modules/product-videos/product-videos.public-repo";
import { handleProductVideoUpload } from "@/lib/product-video-upload-route";
import { GET as publicVideoRoute } from "@/app/(storefront)/produto-video/[id]/route";
import { jpeg, phoneVideo } from "../../src/modules/portfolio/__tests__/mp4-fixture";

const admin: SessionUser = { id: "00000000-0000-4000-8000-0000000000e1", email: "a@x", name: "a", roles: ["admin"], permissions: [...roles.admin] };
const leitor: SessionUser = { ...admin, id: "00000000-0000-4000-8000-0000000000e2", roles: ["estoque"], permissions: [] };
const video = () => validateProductVideo({ bytes: phoneVideo(), name: "v.mp4", poster: jpeg(640, 360) });
let pix = ""; let pixSlug = ""; let draft = "";

/** armazenamento em memória que registra o que entrou e saiu (nada órfão = tudo o que entrou e não está na tabela, saiu) */
function mem(opts: { failRemove?: boolean } = {}) {
  const files = new Map<string, Buffer>(); const log = { put: [] as string[], removed: [] as string[] };
  const s: PrivateFileStorage = {
    id: "local-private",
    async put(k, b) { log.put.push(k); files.set(k, b); },
    async get(k) { return files.get(k) ?? null; },
    async delete(k) { log.removed.push(k); files.delete(k); },
    async remove(k) { if (opts.failRemove) throw new Error("EPERM (antivírus)"); log.removed.push(k); return files.delete(k) ? "deleted" : "absent"; },
    async size(k) { return files.get(k)?.length ?? null; },
    async readRange(k, a, b) { return files.get(k)!.subarray(a, b + 1); },
  };
  return { s, files, log };
}
let store = mem();
const clearVideos = async () => { await db.productVideo.deleteMany(); };

beforeAll(async () => {
  process.env.SEED_ADMIN_PASSWORD = "dev-only-change-me";
  await truncateAll(); await runSeed();
  pix = (await db.product.findUniqueOrThrow({ where: { sku: "PIX-P39-OUT" } })).id;
  const offer = (await db.productOffer.findUniqueOrThrow({ where: { productId_packQty: { productId: pix, packQty: 100 } } })).id;
  await db.product.update({ where: { id: pix }, data: { needsReview: false, shortDescription: "Pixel para reposição em painéis P3.9 outdoor." } });
  await setChannelPrice(admin, { channelCode: "site", offerId: offer, regularPriceCents: 4975 });
  await addImage(admin, pix, { url: "/uploads/pixel.jpg", alt: "Pixel P3.9" });
  await updateProduct(admin, pix, { weightGrams: 200, heightMm: 50, widthMm: 100, lengthMm: 150 });
  await recordMovement(admin, { productId: pix, type: "in_", quantity: 5000 });
  await setProductStatus(admin, pix, "active");
  pixSlug = (await db.product.findUniqueOrThrow({ where: { id: pix } })).slug;
  draft = (await db.product.findUniqueOrThrow({ where: { sku: "PCB-P39" } })).id;
  await db.product.update({ where: { id: draft }, data: { status: "draft" } });
}, 120_000);
afterAll(async () => { setPrivateFileStorageForTests(null); await clearVideos(); await truncateAll(); await db.$disconnect(); });
const original = { url: env.NEXT_PUBLIC_SITE_URL, indexing: env.SEARCH_INDEXING };
beforeEach(async () => { store = mem(); setPrivateFileStorageForTests(store.s); await clearVideos(); env.NEXT_PUBLIC_SITE_URL = "https://loja.exemplo.com.br"; env.SEARCH_INDEXING = "on"; resetMerchantFeedCache(); });
afterEach(() => { setPrivateFileStorageForTests(null); env.NEXT_PUBLIC_SITE_URL = original.url; env.SEARCH_INDEXING = original.indexing; resetMerchantFeedCache(); });

describe("serviço (product-videos.service)", () => {
  it("envia: arquivo e capa no armazenamento privado com chave do servidor, linha com medidas, descrição padrão e auditoria", async () => {
    const { id } = await addVideo(admin, pix, { file: video() });
    const row = await db.productVideo.findUniqueOrThrow({ where: { id } });
    expect(row.storageKey).toMatch(new RegExp(`^product-videos/${pix}/[0-9a-f-]{36}\\.mp4$`));
    expect(row.posterKey).toMatch(new RegExp(`^product-videos/${pix}/[0-9a-f-]{36}\\.jpg$`));
    expect(store.files.has(row.storageKey) && store.files.has(row.posterKey)).toBe(true);
    expect(row).toMatchObject({ productId: pix, sortOrder: 0, width: expect.any(Number), durationMs: expect.any(Number) });
    expect(row.alt).toMatch(/^Vídeo do produto: /);
    expect((await db.auditLog.findFirst({ where: { action: "product.video.add", entityId: pix } }))?.after).toMatchObject({ videoId: id });
    expect((await listVideosForAdmin(admin, pix)).map((v) => v.id)).toEqual([id]);
  });
  it("só `products.write`; produto inexistente, excluído ou com id estranho = não encontrado, e nada fica no disco", async () => {
    await expect(addVideo(leitor, pix, { file: video() })).rejects.toBeInstanceOf(ForbiddenError);
    await expect(listVideosForAdmin(leitor, pix)).rejects.toBeInstanceOf(ForbiddenError);
    await expect(addVideo(admin, "00000000-0000-4000-8000-00000000abcd", { file: video() })).rejects.toBeInstanceOf(NotFoundError);
    await expect(addVideo(admin, "nao-e-uuid", { file: video() })).rejects.toBeInstanceOf(NotFoundError);
    expect(store.files.size).toBe(0);                                                       // o que chegou a ser gravado saiu (nada órfão)
  });
  it("teto de 3 por produto: o 4º é recusado e NÃO deixa arquivo; a tela de outro produto não é afetada", async () => {
    for (let i = 0; i < productVideoLimits.maxPerProduct; i++) await addVideo(admin, pix, { file: video() });
    const filesBefore = store.files.size;
    await expect(addVideo(admin, pix, { file: video() })).rejects.toThrow(/até 3 vídeos/);
    expect(store.files.size).toBe(filesBefore);
    await addVideo(admin, draft, { file: video() });                                       // outro produto: livre (rascunho também recebe)
    expect(await db.productVideo.count({ where: { productId: pix } })).toBe(3);
  });
  it("teto total de espaço", async () => {
    const old = productVideoLimits.totalMaxBytes;
    try { productVideoLimits.totalMaxBytes = 10; await expect(addVideo(admin, pix, { file: video() })).rejects.toThrow(/espaço/); }
    finally { productVideoLimits.totalMaxBytes = old; }
    expect(store.files.size).toBe(0);
  });
  it("descrição: troca com limite; ordem sobe/desce; auditoria; vídeo de OUTRO produto (endereço trocado à mão) = não encontrado", async () => {
    const a = await addVideo(admin, pix, { file: video(), alt: "Primeiro" }); const b = await addVideo(admin, pix, { file: video() });
    await updateVideoAlt(admin, a.id, { alt: "  Novo texto  " }, { productId: pix });
    expect((await db.productVideo.findUniqueOrThrow({ where: { id: a.id } })).alt).toBe("Novo texto");
    await expect(updateVideoAlt(admin, a.id, { alt: "x".repeat(161) })).rejects.toThrow(/até 160/);
    await expect(updateVideoAlt(admin, a.id, { alt: "   " })).rejects.toThrow(/descrição/);
    await expect(updateVideoAlt(admin, a.id, { alt: "ok" }, { productId: draft })).rejects.toBeInstanceOf(NotFoundError);
    await moveVideo(admin, b.id, "up", { productId: pix });
    expect((await listVideosForAdmin(admin, pix)).map((v) => v.id)).toEqual([b.id, a.id]);
    await moveVideo(admin, b.id, "up");                                                     // já é o primeiro: nada muda, sem erro
    expect((await listVideosForAdmin(admin, pix)).map((v) => v.id)).toEqual([b.id, a.id]);
    await expect(removeVideo(admin, a.id, { productId: draft })).rejects.toBeInstanceOf(NotFoundError);
  });
  it("remover apaga a linha e SÓ DEPOIS do commit o vídeo e a capa; as chaves ficam na auditoria", async () => {
    const { id } = await addVideo(admin, pix, { file: video() });
    const { storageKey, posterKey } = await db.productVideo.findUniqueOrThrow({ where: { id } });
    const rowsWhenRemoving: number[] = []; const remove = store.s.remove.bind(store.s);
    store.s.remove = async (k) => { rowsWhenRemoving.push(await db.productVideo.count({ where: { id } })); return remove(k); };   // outra conexão: só vê o que já foi confirmado
    await removeVideo(admin, id);
    expect(rowsWhenRemoving).toEqual([0, 0]);
    expect(store.files.has(storageKey) || store.files.has(posterKey)).toBe(false);
    const log = await db.auditLog.findFirstOrThrow({ where: { action: "product.video.remove", entityId: pix }, orderBy: { createdAt: "desc" } });
    expect(log.before).toEqual({ videoId: id, storageKey, posterKey });
    await expect(removeVideo(admin, id)).rejects.toBeInstanceOf(NotFoundError);
  });
  it("se o banco falhar (auditoria), NADA muda: a linha fica e os arquivos continuam no disco", async () => {
    const { id } = await addVideo(admin, pix, { file: video() });
    const { storageKey, posterKey } = await db.productVideo.findUniqueOrThrow({ where: { id } });
    await db.$executeRawUnsafe("CREATE OR REPLACE FUNCTION arq52_falha() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'auditoria fora (teste)'; END $$");
    await db.$executeRawUnsafe("CREATE TRIGGER arq52_falha BEFORE INSERT ON audit_logs FOR EACH ROW WHEN (NEW.action = 'product.video.remove') EXECUTE FUNCTION arq52_falha()");
    try {
      await expect(removeVideo(admin, id)).rejects.toThrow();
    } finally {
      await db.$executeRawUnsafe("DROP TRIGGER arq52_falha ON audit_logs");
      await db.$executeRawUnsafe("DROP FUNCTION arq52_falha()");
    }
    expect(await db.productVideo.count({ where: { id } })).toBe(1);
    expect(store.files.has(storageKey) && store.files.has(posterKey)).toBe(true);
    expect(store.log.removed).toEqual([]);
  });
  it("se o disco recusar apagar, a linha sai e cada arquivo que sobrou fica anotado (file_pending) e o painel avisa", async () => {
    const { id } = await addVideo(admin, pix, { file: video() });
    const { storageKey, posterKey } = await db.productVideo.findUniqueOrThrow({ where: { id } });
    const bad = mem({ failRemove: true }); setPrivateFileStorageForTests(bad.s);
    await expect(removeVideo(admin, id)).rejects.toThrow(/não pôde ser apagado/);
    expect(await db.productVideo.count({ where: { id } })).toBe(0);
    const pending = await db.auditLog.findMany({ where: { action: "product.video.file_pending", entityId: pix } });
    expect(pending.map((p) => (p.after as { key: string }).key)).toEqual(expect.arrayContaining([storageKey, posterKey]));
  });
  it("FK RESTRICT: apagar o produto à mão com vídeo falha (nunca larga arquivo para trás)", async () => {
    await addVideo(admin, draft, { file: video() });
    await expect(db.$executeRawUnsafe(`DELETE FROM products WHERE id = '${draft}'::uuid`)).rejects.toThrow();
    expect(await db.productVideo.count({ where: { productId: draft } })).toBe(1);
  });
  it("o banco recusa dado fora dos tetos (2ª barreira): vídeo acima de 20 MB, duração zero, chave fora do molde", async () => {
    const base = { productId: pix, storageKey: `product-videos/${pix}/${crypto.randomUUID()}.mp4`, posterKey: `product-videos/${pix}/${crypto.randomUUID()}.jpg`, bytes: 100, posterBytes: 10, width: 540, height: 960, durationMs: 5000, alt: "x" };
    await expect(db.productVideo.create({ data: { ...base, bytes: 20 * 1024 * 1024 + 1 } })).rejects.toThrow();
    await expect(db.productVideo.create({ data: { ...base, durationMs: 0 } })).rejects.toThrow();
    await expect(db.productVideo.create({ data: { ...base, storageKey: "../../etc/passwd.mp4" } })).rejects.toThrow();
    await expect(db.productVideo.create({ data: { ...base, alt: "   " } })).rejects.toThrow();
  });
});

describe("leitura pública (só produto publicado)", () => {
  it("produto ativo: lista com endereços da rota pública (sem chave de arquivo), na ordem; capa com versão", async () => {
    const a = await addVideo(admin, pix, { file: video(), alt: "Instalação" }); const b = await addVideo(admin, pix, { file: video() });
    const list = await publicProductVideos(pixSlug);
    expect(list.map((v) => v.id)).toEqual([a.id, b.id]);
    expect(list[0]).toMatchObject({ src: `/produto-video/${a.id}`, alt: "Instalação", width: expect.any(Number), durationMs: expect.any(Number) });
    expect(list[0].poster).toMatch(new RegExp(`^/produto-video/${a.id}\\?v=capa&c=[0-9a-f]{10}$`));
    expect(JSON.stringify(list)).not.toContain("product-videos/");                         // a chave nunca vai à tela
  });
  it("rascunho, arquivado, slug inventado e id estranho: nada aparece e a rota dá 404", async () => {
    const v = await addVideo(admin, draft, { file: video() });
    const slugDraft = (await db.product.findUniqueOrThrow({ where: { id: draft } })).slug;
    expect(await publicProductVideos(slugDraft)).toEqual([]);
    expect(await readPublicProductVideo(v.id, "file")).toBeNull();
    const own = await addVideo(admin, pix, { file: video() });
    await db.product.update({ where: { id: pix }, data: { status: "archived" } });
    try {
      expect(await publicProductVideos(pixSlug)).toEqual([]);
      expect(await readPublicProductVideo(own.id, "file")).toBeNull();
      expect((await publicVideoRoute(new Request(`http://x/produto-video/${own.id}`), { params: Promise.resolve({ id: own.id }) })).status).toBe(404);
    } finally { await db.product.update({ where: { id: pix }, data: { status: "active" } }); }
    expect(await publicProductVideos("../etc/passwd")).toEqual([]);
    expect(await publicProductVideos("nao-existe")).toEqual([]);
    expect(await readPublicProductVideo("nao-e-uuid", "file")).toBeNull();
  });
  it("rota: vídeo com Range = 206 e cache de 1 dia; capa = foto com cache de 1 hora; cabeçalhos de proteção; admin lê pela rota do painel", async () => {
    const { id } = await addVideo(admin, pix, { file: video() });
    const file = await publicVideoRoute(new Request(`http://x/produto-video/${id}`, { headers: { range: "bytes=0-9" } }), { params: Promise.resolve({ id }) });
    expect(file.status).toBe(206);
    expect(file.headers.get("content-type")).toBe("video/mp4");
    expect(file.headers.get("cache-control")).toBe("public, max-age=86400");
    expect(file.headers.get("x-content-type-options")).toBe("nosniff");
    expect(file.headers.get("content-security-policy")).toContain("sandbox");
    expect((await file.arrayBuffer()).byteLength).toBe(10);
    const cover = await publicVideoRoute(new Request(`http://x/produto-video/${id}?v=capa`), { params: Promise.resolve({ id }) });
    expect(cover.status).toBe(200); expect(cover.headers.get("content-type")).toBe("image/jpeg"); expect(cover.headers.get("cache-control")).toBe("public, max-age=3600");
    const adm = await readVideoForAdmin(admin, id, "file");
    expect(adm.contentType).toBe("video/mp4"); expect((await adm.source())!.size).toBeGreaterThan(0);
    await expect(readVideoForAdmin(leitor, id, "file")).rejects.toBeInstanceOf(ForbiddenError);
  });
});

describe("POST /api/painel/produtos/[id]/videos", () => {
  const HOST = "loja.test";
  function req(fd: FormData, opts: { origin?: string | null; length?: string | null } = {}) {
    const r = new Request(`http://${HOST}/api/painel/produtos/${pix}/videos`, { method: "POST", body: fd });
    const h = new Headers(r.headers); h.set("host", HOST);
    if (opts.origin !== null) h.set("origin", opts.origin ?? `http://${HOST}`);
    if (opts.length === null) h.delete("content-length"); else h.set("content-length", opts.length ?? "4096");
    return new Request(r.url, { method: "POST", headers: h, body: r.body, duplex: "half" } as RequestInit);
  }
  const form = (file: Buffer | null, poster: Buffer | null, name = "v.mp4", type = "video/mp4") => {
    const f = new FormData();
    if (file) f.append("file", new Blob([new Uint8Array(file)], { type }), name);
    if (poster) f.append("poster", new Blob([new Uint8Array(poster)], { type: "image/jpeg" }), "capa.jpg");
    return f;
  };
  it("defesas antes de ler o corpo: outra origem, sem tamanho declarado, grande demais, sem permissão, produto inexistente", async () => {
    expect((await handleProductVideoUpload(req(form(phoneVideo(), jpeg()), { origin: "http://mal.example" }), admin, pix)).status).toBe(403);
    expect((await handleProductVideoUpload(req(form(phoneVideo(), jpeg()), { length: null }), admin, pix)).status).toBe(413);
    expect((await handleProductVideoUpload(req(form(phoneVideo(), jpeg()), { length: String(productVideoLimits.requestMaxBytes + 1) }), admin, pix)).status).toBe(413);
    expect((await handleProductVideoUpload(req(form(phoneVideo(), jpeg())), leitor, pix)).status).toBe(403);
    expect((await handleProductVideoUpload(req(form(phoneVideo(), jpeg())), admin, "00000000-0000-4000-8000-00000000abcd")).status).toBe(404);
    expect(store.files.size).toBe(0);
  });
  it("vídeo de verdade com capa = 200 e o vídeo aparece; FOTO no lugar do vídeo, vídeo sem capa, capa SVG e arquivo de outro tipo = 400 sem gravar nada", async () => {
    const bad = [form(jpeg(), null, "foto.jpg", "image/jpeg"), form(phoneVideo(), null), form(phoneVideo(), Buffer.from("<svg xmlns='http://www.w3.org/2000/svg'><script>1</script></svg>")),
      form(Buffer.from("%PDF-1.4 x"), jpeg(), "x.pdf", "application/pdf"), form(null, jpeg())];
    for (const f of bad) expect((await handleProductVideoUpload(req(f), admin, pix)).status).toBe(400);
    expect(store.files.size).toBe(0); expect(await db.productVideo.count()).toBe(0);
    const ok = await handleProductVideoUpload(req(form(phoneVideo(), jpeg(640, 360))), admin, pix);
    expect(ok.status).toBe(200); expect(await ok.json()).toMatchObject({ ok: true });
    expect((await publicProductVideos(pixSlug)).length).toBe(1);
  });
});

describe("PROVA DE IDENTIDADE — o vídeo não muda feed, JSON-LD, OG, preço, vitrine, início nem relacionados", () => {
  async function snapshot() {
    resetMerchantFeedCache();
    const seo = (await getPublicProductPage(pixSlug))!; const view = (await productPageView(pixSlug))!;
    return JSON.stringify({
      feed: await getMerchantFeedXml(),
      jsonld: productJsonLd(seo as unknown as PublicProductForSeo, jsonLdOffer(view), await publicGtin(pixSlug), await reviewsForJsonLd(pixSlug)),
      metadata: await productMetadata(seo as unknown as PublicProductForSeo),
      view, listing: await browseCatalog({}), home: await homeData(), related: await relatedProducts(pixSlug),
    });
  }
  it("antes = com 3 vídeos = depois de remover, byte a byte", async () => {
    const before = await snapshot();
    expect(before.length).toBeGreaterThan(2000);
    const ids: string[] = [];
    for (let i = 0; i < 3; i++) ids.push((await addVideo(admin, pix, { file: video() })).id);
    expect(await snapshot()).toBe(before);
    for (const id of ids) await removeVideo(admin, id);
    expect(await snapshot()).toBe(before);
  });
});
