/**
 * Trabalhos na LOJA (PR 2 — docs/03-funcionalidades/TRABALHOS_E_MANUTENCAO.md §4.5 e §5.3–§5.4): só publicado aparece e só publicado tem
 * arquivo servido; tirar do ar some na hora; a tela nunca recebe chave de arquivo; o cache público é curto.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { db, truncateAll } from "./setup";
import { roles } from "@config/roles";
import type { SessionUser } from "@/modules/auth/rbac";
import { getPrivateFileStorage } from "@/modules/storage/storage.service";
import { validatePortfolioFile } from "@/modules/portfolio/media-validate";
import { addMedia, createCase, publishCase, unpublishCase } from "@/modules/portfolio/portfolio.service";
import { getPublishedCase, listPublishedCases, publishedCasesForSitemap } from "@/modules/portfolio/portfolio.public-repo";
import { GET } from "@/app/(storefront)/manutencao/trabalhos/midia/[id]/route";
import { jpeg, phoneVideo } from "../../src/modules/portfolio/__tests__/mp4-fixture";

const admin: SessionUser = { id: "00000000-0000-4000-8000-0000000000d1", email: "adm@x", name: "Adm", roles: ["admin"], permissions: [...roles.admin] };
const photo = () => validatePortfolioFile({ bytes: jpeg(), name: "f.jpg" });
const video = () => validatePortfolioFile({ bytes: phoneVideo(), name: "v.mp4", poster: jpeg(640, 360) });
const get = (id: string, q = "", range?: string) => GET(new Request(`http://loja.test/manutencao/trabalhos/midia/${id}${q}`, { headers: range ? { range } : {} }), { params: Promise.resolve({ id }) });
let pub = { id: "", slug: "" }; let draft = { id: "", slug: "" }; let draftMedia = ""; let videoId = "";

beforeAll(async () => {
  await truncateAll();
  pub = await createCase(admin, { panelType: "Painel de fachada P10", kind: "repair", problem: "Módulo apagado.", solution: "Troca do módulo." });
  await addMedia(admin, pub.id, { phase: "before", file: photo() });
  videoId = (await addMedia(admin, pub.id, { phase: "after", file: video() })).id;
  await addMedia(admin, pub.id, { phase: "after", file: photo() });
  await publishCase(admin, pub.id, { confirmPrivacy: true });
  draft = await createCase(admin, { panelType: "Totem", kind: "preventive", problem: "Cores.", solution: "Ajuste." });
  draftMedia = (await addMedia(admin, draft.id, { phase: "before", file: photo() })).id;
});
afterAll(async () => {
  for (const m of await db.portfolioMedia.findMany()) for (const k of [m.storageKey, m.posterKey]) if (k) await getPrivateFileStorage().delete(k);
  await truncateAll(); await db.$disconnect();
});

describe("leitura pública dos Trabalhos", () => {
  it("só os publicados, na ordem; capa de cada lado; contagens; nenhuma chave de arquivo", async () => {
    const list = await listPublishedCases();
    expect(list.map((c) => c.slug)).toEqual([pub.slug]);
    const c = list[0];
    expect(c).toMatchObject({ panelType: "Painel de fachada P10", kind: { code: "repair", name: "Reparo", maintenance: true }, photos: 2, videos: 1 });   // tipo da tabela editável (§12)
    expect(c.before?.src).toMatch(/^\/manutencao\/trabalhos\/midia\/[0-9a-f-]{36}$/);
    expect(c.after?.video).toBe(true);
    expect(c.after?.poster).toMatch(/\?v=capa&c=[0-9a-f]{10}$/);           // §12: a versão da capa no endereço (trocar a capa fura o cache)
    expect(JSON.stringify(list)).not.toMatch(/portfolio\/|storage|private/);
    expect(await listPublishedCases(0)).toEqual([]);
  });

  it("página do trabalho: publicado sim; rascunho e slug inventado não", async () => {
    const c = await getPublishedCase(pub.slug);
    expect(c?.media.map((m) => m.phase)).toEqual(["before", "after", "after"]);
    expect(JSON.stringify(c)).not.toMatch(/portfolio\/[0-9a-f]/);
    expect(await getPublishedCase(draft.slug)).toBeNull();
    expect(await getPublishedCase("../../etc/passwd")).toBeNull();
    expect((await publishedCasesForSitemap()).map((s) => s.slug)).toEqual([pub.slug]);
  });

  it("arquivo: publicado responde com o tipo do banco, nosniff, sandbox e cache curto; rascunho e id inválido = 404", async () => {
    const list = await listPublishedCases(); const beforeId = list[0].before!.src.split("/").pop()!;
    const ok = await get(beforeId);
    expect(ok.status).toBe(200);
    expect(ok.headers.get("content-type")).toBe("image/jpeg");
    expect(ok.headers.get("x-content-type-options")).toBe("nosniff");
    expect(ok.headers.get("content-security-policy")).toContain("sandbox");
    expect(ok.headers.get("cache-control")).toBe("public, max-age=3600");
    const capa = await get(videoId, "?v=capa");
    expect(capa.headers.get("content-type")).toBe("image/jpeg");
    const part = await get(videoId, "", "bytes=0-7");
    expect(part.status).toBe(206);
    expect(part.headers.get("content-type")).toBe("video/mp4");
    expect(Buffer.from(await part.arrayBuffer()).toString("latin1", 4, 8)).toBe("ftyp");
    expect((await get(draftMedia)).status).toBe(404);
    expect((await get("nao-e-uuid")).status).toBe(404);
    expect((await get(beforeId, "?v=capa")).status).toBe(404);              // foto não tem capa
  });

  it("tirar do ar: some da lista, da página e o arquivo deixa de ser servido na hora", async () => {
    const id = (await listPublishedCases())[0].before!.src.split("/").pop()!;
    await unpublishCase(admin, pub.id);
    expect(await listPublishedCases()).toEqual([]);
    expect(await getPublishedCase(pub.slug)).toBeNull();
    expect((await get(id)).status).toBe(404);
    await publishCase(admin, pub.id, { confirmPrivacy: true });
  });
});
