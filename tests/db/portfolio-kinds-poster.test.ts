/**
 * Trabalhos — Arquiteto 30 (TRABALHOS_E_MANUTENCAO.md §12): TIPOS DE SERVIÇO EDITÁVEIS (tabela `portfolio_kinds`: criar, renomear, ordenar,
 * desativar, excluir sem uso — permissão, auditoria, nome único, FK) e a leitura da loja por tipo; "Trocar capa" de um vídeo já enviado
 * (serviço + rota), com as mesmas defesas do envio.
 */
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { db, truncateAll } from "./setup";
import { roles } from "@config/roles";
import { portfolioLimits } from "@config/portfolio";
import { ForbiddenError, type SessionUser } from "@/modules/auth/rbac";
import { ConflictError, NotFoundError } from "@/lib/errors";
import { getPrivateFileStorage, setPrivateFileStorageForTests } from "@/modules/storage/storage.service";
import type { PrivateFileStorage } from "@/modules/storage/ports/private-file-storage";
import { validatePortfolioFile, validatePortfolioPoster } from "@/modules/portfolio/media-validate";
import { addMedia, createCase, getCaseForAdmin, publishCase, readMediaForAdmin, replacePoster, updateCase } from "@/modules/portfolio/portfolio.service";
import { getPublishedCase, listPublishedCases, publishedCaseCount, publishedCasesForSitemap, publishedKindFilters } from "@/modules/portfolio/portfolio.public-repo";
import { createKind, deleteKind, listKinds, listKindsForAdmin, moveKind, setKindActive, updateKind } from "@/modules/portfolio/portfolio-kinds.service";
import { handlePortfolioPosterUpload } from "@/lib/portfolio-upload-route";
import { GPS, jpeg, jpegWithTail, phoneVideo } from "../../src/modules/portfolio/__tests__/mp4-fixture";

const admin: SessionUser = { id: "00000000-0000-4000-8000-0000000000d1", email: "adm@x", name: "Adm", roles: ["admin"], permissions: [...roles.admin] };
const estoque: SessionUser = { ...admin, id: "00000000-0000-4000-8000-0000000000d2", roles: ["estoque"], permissions: [...roles.estoque] };
const text = (kind: string, panelType = "Painel de fachada P5") => ({ panelType, kind, problem: "Fachada nova sem painel.", solution: "Instalação de painel 3×2 m com estrutura." });
const photo = () => validatePortfolioFile({ bytes: jpeg(), name: "foto.jpg" });
const video = () => validatePortfolioFile({ bytes: phoneVideo(), name: "v.mp4", poster: jpeg(640, 360) });
const read = async (key: string) => (await getPrivateFileStorage().get(key)) ?? null;
const keysOf = async (mediaId: string) => db.portfolioMedia.findUniqueOrThrow({ where: { id: mediaId }, select: { storageKey: true, posterKey: true, posterBytes: true } });

/** caso publicado com antes (vídeo) e depois (foto) */
async function publishedWithVideo(kind = "installation", panelType?: string) {
  const { id } = await createCase(admin, text(kind, panelType));
  const v = await addMedia(admin, id, { phase: "before", file: video() });
  await addMedia(admin, id, { phase: "after", file: photo() });
  await publishCase(admin, id, { confirmPrivacy: true });
  return { id, videoId: v.id };
}

/** volta os tipos ao que a migration cria (a tabela não entra no truncateAll: é dado de referência, como os 4 tipos iniciais) */
const SEED = [["repair", "Reparo", true], ["preventive", "Preventiva", true], ["installation", "Instalação", false], ["other", "Outro serviço", false]] as const;
async function resetKinds() {
  await db.portfolioCase.deleteMany({ where: { kind: { notIn: SEED.map((k) => k[0]) } } });
  await db.portfolioKind.deleteMany({ where: { code: { notIn: SEED.map((k) => k[0]) } } });
  for (const [i, [code, name, maintenance]] of SEED.entries())
    await db.portfolioKind.upsert({ where: { code }, update: { name, maintenance, active: true, sortOrder: i }, create: { code, name, maintenance, active: true, sortOrder: i } });
}
const fresh = async () => { await truncateAll(); await resetKinds(); };

beforeAll(fresh);
afterEach(() => { setPrivateFileStorageForTests(null); });
afterAll(async () => {
  for (const m of await db.portfolioMedia.findMany()) { await getPrivateFileStorage().delete(m.storageKey); if (m.posterKey) await getPrivateFileStorage().delete(m.posterKey); }
  await fresh(); await db.$disconnect();
});

describe("tipos de serviço editáveis (portfolio-kinds.service)", () => {
  it("os 4 tipos iniciais existem, na ordem; trabalho de instalação e de outro serviço é cadastrado e editado", async () => {
    expect((await listKinds()).map((k) => [k.code, k.name, k.maintenance])).toEqual(SEED.map((k) => [...k]));
    const inst = await createCase(admin, text("installation"));
    const other = await createCase(admin, text("other"));
    expect((await getCaseForAdmin(admin, inst.id)).kindRef).toMatchObject({ code: "installation", name: "Instalação", maintenance: false });
    await updateCase(admin, other.id, { ...text("installation"), version: 1 });
    expect((await getCaseForAdmin(admin, other.id)).kind).toBe("installation");
    await expect(createCase(admin, text("bogus"))).rejects.toThrow(/Tipo de serviço: escolha um dos tipos da lista/);
    await expect(createCase(admin, text("<script>"))).rejects.toThrow(/escolha um dos tipos/);
    await expect(db.$executeRawUnsafe(`UPDATE portfolio_cases SET kind = 'bogus' WHERE id = '${inst.id}'`)).rejects.toThrow(/portfolio_cases_kind_fkey/);
  });

  it("criar: código estável a partir do nome; nome limpo, único sem diferenciar maiúsculas/espaços, sem < >; auditoria", async () => {
    const k = await createKind(admin, { name: "  Reforma   de painel ", maintenance: "on" });
    expect(k).toMatchObject({ code: "reforma-de-painel", name: "Reforma de painel", maintenance: true, active: true });
    const a = await db.auditLog.findFirst({ where: { action: "portfolio.kind.create", entityId: k.code } });
    expect(a?.after).toMatchObject({ name: "Reforma de painel", maintenance: true });
    await expect(createKind(admin, { name: "REFORMA DE PAINEL" })).rejects.toBeInstanceOf(ConflictError);
    await expect(createKind(admin, { name: "instalação" })).rejects.toThrow(/Já existe um tipo chamado/);
    await expect(createKind(admin, { name: "   " })).rejects.toThrow(/escreva o nome/);
    await expect(createKind(admin, { name: "x".repeat(41) })).rejects.toThrow(/até 40/);
    await expect(createKind(admin, { name: "<b>Locação</b>" })).rejects.toThrow(/sem < ou >/);
    const twin = await createKind(admin, { name: "Reforma de painel!" });                  // mesmo código-base → sufixo, nunca colide
    expect(twin.code).toMatch(/^reforma-de-painel-[a-z0-9]{4}$/);
    await expect(db.$executeRawUnsafe(`INSERT INTO portfolio_kinds (code, name) VALUES ('dup-x', ' reforma de PAINEL ')`)).rejects.toThrow(/portfolio_kinds_name_ci_key/);
  });

  it("renomear muda só o NOME (o código/endereço fica) e aparece na loja; duplicado é recusado", async () => {
    await fresh();
    const { id } = await publishedWithVideo("installation", "Painel renomeado");
    await updateKind(admin, "installation", { name: "Instalação de painel", maintenance: false });
    expect((await listPublishedCases()).find((c) => c.id === id)!.kind).toEqual({ code: "installation", name: "Instalação de painel", maintenance: false });
    await expect(updateKind(admin, "installation", { name: "Reparo" })).rejects.toThrow(/Já existe/);
    await updateKind(admin, "installation", { name: "instalação DE painel", maintenance: false });   // o próprio nome com outra caixa: pode
    const a = await db.auditLog.findFirst({ where: { action: "portfolio.kind.update", entityId: "installation" }, orderBy: { createdAt: "asc" } });
    expect(a?.before).toMatchObject({ name: "Instalação" });
    await expect(updateKind(admin, "nao-existe", { name: "X" })).rejects.toBeInstanceOf(NotFoundError);
    await expect(updateKind(admin, "../x", { name: "X" })).rejects.toBeInstanceOf(NotFoundError);
    await resetKinds();
  });

  it("excluir: só tipo sem trabalho (rascunho também conta); em uso = pede para mudar o tipo antes; FK é a 2ª barreira", async () => {
    const k = await createKind(admin, { name: "Locação para evento" });
    const { id } = await createCase(admin, text(k.code));
    await expect(deleteKind(admin, k.code)).rejects.toThrow(/está em 1 trabalho\. Mude o tipo dele antes de excluir/);
    await expect(db.portfolioKind.delete({ where: { code: k.code } })).rejects.toThrow();
    await updateCase(admin, id, { ...text("other"), version: 1 });
    await deleteKind(admin, k.code);
    expect(await db.portfolioKind.findUnique({ where: { code: k.code } })).toBeNull();
    expect(await db.auditLog.findFirst({ where: { action: "portfolio.kind.delete", entityId: k.code } })).not.toBeNull();
  });

  it("o tipo PADRÃO da coluna (Reparo) nunca é excluído, mesmo sem trabalho — só renomear ou desativar (r220 B-4)", async () => {
    await fresh();
    expect(await db.portfolioCase.count({ where: { kind: "repair" } })).toBe(0);
    await expect(deleteKind(admin, "repair")).rejects.toThrow(/tipo padrão do sistema/);
    expect(await db.portfolioKind.findUnique({ where: { code: "repair" } })).not.toBeNull();
    await updateKind(admin, "repair", { name: "Conserto", maintenance: true });            // renomear pode
    expect((await listKinds()).find((k) => k.code === "repair")?.name).toBe("Conserto");
    await resetKinds();
  });

  it("desativar: some dos cadastros novos e dos filtros da loja, mas o trabalho continua (e pode manter o tipo); sempre fica um ativo", async () => {
    await fresh();
    const inst = await publishedWithVideo("installation", "Painel instalado");
    const rep = await publishedWithVideo("repair", "Painel consertado");
    expect((await publishedKindFilters()).map((k) => [k.code, k.count])).toEqual([["installation", 1]]);   // reparo não é projeto (R-225)
    await setKindActive(admin, "installation", false);
    await expect(createCase(admin, text("installation"))).rejects.toThrow(/escolha um dos tipos/);
    await updateCase(admin, inst.id, { ...text("installation"), version: (await getCaseForAdmin(admin, inst.id)).version, confirmPrivacy: true });
    expect(await publishedKindFilters()).toEqual([]);
    expect(await publishedCaseCount()).toBe(1);                                                          // a instalação continua em Projetos
    expect((await listPublishedCases()).map((c) => c.id).sort()).toEqual([inst.id, rep.id].sort());   // o trabalho continua na loja
    expect(await setKindActive(admin, "installation", false)).toEqual({ changed: false });
    for (const c of ["preventive", "other"]) await setKindActive(admin, c, false);
    await expect(setKindActive(admin, "repair", false)).rejects.toThrow(/único tipo ativo/);
    await expect(deleteKind(admin, "installation")).rejects.toThrow(/está em 1 trabalho/);
    await resetKinds();
  });

  it("ordem por ↑ ↓ (é a ordem dos filtros da loja); nas pontas não faz nada", async () => {
    await moveKind(admin, "other", "up");
    expect((await listKinds()).map((k) => k.code)).toEqual(["repair", "preventive", "other", "installation"]);
    await moveKind(admin, "repair", "up");
    expect((await listKinds())[0].code).toBe("repair");
    await resetKinds();
  });

  it("só quem tem portfolio.write (Administrador) escreve e vê as contagens", async () => {
    await expect(createKind(estoque, { name: "Qualquer" })).rejects.toBeInstanceOf(ForbiddenError);
    await expect(updateKind(estoque, "repair", { name: "Outro nome" })).rejects.toBeInstanceOf(ForbiddenError);
    await expect(setKindActive(estoque, "repair", false)).rejects.toBeInstanceOf(ForbiddenError);
    await expect(moveKind(estoque, "repair", "down")).rejects.toBeInstanceOf(ForbiddenError);
    await expect(deleteKind(estoque, "other")).rejects.toBeInstanceOf(ForbiddenError);
    await expect(listKindsForAdmin(estoque)).rejects.toBeInstanceOf(ForbiddenError);
  });

  it("loja: a página de Manutenção recebe só tipos marcados \"É manutenção\"; filtro por um tipo; código inválido = nenhum card (nunca todos)", async () => {
    await fresh();
    const inst = await publishedWithVideo("installation", "Painel instalado");
    const rep = await publishedWithVideo("repair", "Painel consertado");
    expect((await listPublishedCases(undefined, { maintenance: true })).map((c) => c.id)).toEqual([rep.id]);
    // R-225: a página Projetos pede só o que não é manutenção; o sitemap sabe separar
    expect((await listPublishedCases(undefined, { maintenance: false })).map((c) => c.id)).toEqual([inst.id]);
    expect(await listPublishedCases(undefined, { kind: "repair", maintenance: false })).toEqual([]);
    expect(await publishedCaseCount()).toBe(1);
    expect((await publishedCasesForSitemap()).map((c) => c.maintenance).sort()).toEqual([false, true]);
    expect((await listPublishedCases(undefined, { kind: "installation" })).map((c) => c.id)).toEqual([inst.id]);
    expect(await listPublishedCases(undefined, { kind: "bogus" })).toEqual([]);
    expect(await listPublishedCases(undefined, { kind: "x' OR 1=1 --" })).toEqual([]);
    await updateKind(admin, "installation", { name: "Instalação", maintenance: true });        // marcado como manutenção → vai para /manutencao
    expect((await listPublishedCases(undefined, { maintenance: true })).map((c) => c.id).sort()).toEqual([inst.id, rep.id].sort());
    const page = await getPublishedCase((await db.portfolioCase.findUniqueOrThrow({ where: { id: inst.id } })).slug);
    expect(page?.kind).toEqual({ code: "installation", name: "Instalação", maintenance: true });
    const rows = await listKindsForAdmin(admin);
    expect(rows.find((k) => k.code === "installation")).toMatchObject({ cases: 1, published: 1 });
    expect(rows.find((k) => k.code === "other")).toMatchObject({ cases: 0, published: 0 });
    await resetKinds();
  });
});

/** armazenamento que registra e pode falhar ao apagar */
function recording(opts: { failRemove?: boolean } = {}) {
  const real = getPrivateFileStorage();
  const log = { put: [] as string[], removed: [] as string[] };
  const s: PrivateFileStorage = {
    id: "local-private",
    async put(k, b) { log.put.push(k); await real.put(k, b); },
    get: (k) => real.get(k),
    async delete(k) { log.removed.push(k); await real.delete(k); },
    async remove(k) { if (opts.failRemove) throw new Error("EPERM (antivírus)"); log.removed.push(k); return real.remove(k); },
  };
  return { s, log };
}

describe("Trocar capa (serviço)", () => {
  it("troca a capa: arquivo novo gravado, antigo apagado, tamanho e auditoria atualizados; o endereço da capa muda (cache)", async () => {
    const { id, videoId } = await publishedWithVideo();
    const before = await keysOf(videoId);
    const revBefore = (await getCaseForAdmin(admin, id)).media.find((m) => m.id === videoId)!.posterRev;
    const pubBefore = (await listPublishedCases()).find((c) => c.id === id)!.before!.poster;
    const r = await replacePoster(admin, id, videoId, { poster: validatePortfolioPoster(jpegWithTail(1280, 720)), confirmPrivacy: true });
    expect(r.oldPosterPending).toBe(false);
    const after = await keysOf(videoId);
    expect(after.posterKey).not.toBe(before.posterKey);
    expect(after.posterKey).toMatch(new RegExp(`^portfolio/${id}/[0-9a-f-]{36}\\.jpg$`));
    expect(after.storageKey).toBe(before.storageKey);                                       // o vídeo não muda
    expect(await read(before.posterKey!)).toBeNull();
    const stored = await read(after.posterKey!);
    expect(stored?.length).toBe(after.posterBytes);
    expect(stored!.toString("latin1")).not.toContain(GPS);
    const m = await readMediaForAdmin(admin, videoId, "poster");
    expect(m.contentType).toBe("image/jpeg");
    expect((await getCaseForAdmin(admin, id)).media.find((x) => x.id === videoId)!.posterRev).not.toBe(revBefore);
    const pubAfter = (await listPublishedCases()).find((c) => c.id === id)!.before!.poster;
    expect(pubAfter).not.toBe(pubBefore);
    expect(pubAfter).toMatch(/^\/manutencao\/trabalhos\/midia\/[0-9a-f-]{36}\?v=capa&c=[0-9a-f]{10}$/);
    expect(pubAfter).not.toContain("portfolio/");                                           // a chave do arquivo nunca vai à tela
    const a = await db.auditLog.findFirst({ where: { action: "portfolio.media.poster", entityId: videoId } });
    expect(a?.after).toMatchObject({ caseId: id, posterBytes: after.posterBytes, confirmedNoClientData: true });
  });
  it("só Administrador; foto não tem capa; vídeo de OUTRO trabalho = não encontrado; publicado sem a confirmação = recusado (nada gravado fica)", async () => {
    const { id, videoId } = await publishedWithVideo();
    const other = await createCase(admin, text("repair"));
    const fotoId = (await db.portfolioMedia.findFirstOrThrow({ where: { caseId: id, contentType: { not: "video/mp4" } } })).id;
    const poster = () => validatePortfolioPoster(jpeg(640, 360));
    await expect(replacePoster(estoque, id, videoId, { poster: poster(), confirmPrivacy: true })).rejects.toBeInstanceOf(ForbiddenError);
    const { s, log } = recording(); setPrivateFileStorageForTests(s);
    await expect(replacePoster(admin, id, fotoId, { poster: poster(), confirmPrivacy: true })).rejects.toThrow(/Só vídeo tem capa/);
    await expect(replacePoster(admin, other.id, videoId, { poster: poster(), confirmPrivacy: true })).rejects.toBeInstanceOf(NotFoundError);
    await expect(replacePoster(admin, id, videoId, { poster: poster() })).rejects.toThrow(/publicado/);
    await expect(replacePoster(admin, id, "nao-e-uuid", { poster: poster(), confirmPrivacy: true })).rejects.toBeInstanceOf(NotFoundError);
    expect(log.put.length).toBe(3);                                                         // 3 recusas depois de gravar…
    for (const k of log.put) expect(await read(k)).toBeNull();                              // …e nenhuma capa nova ficou no disco
  });
  it("teto total do espaço conta a troca (nova − antiga)", async () => {
    const { id, videoId } = await publishedWithVideo();
    const used = await db.portfolioMedia.aggregate({ _sum: { bytes: true, posterBytes: true } });
    const total = (used._sum.bytes ?? 0) + (used._sum.posterBytes ?? 0);
    const old = portfolioLimits.totalMaxBytes;
    try {
      const poster = validatePortfolioPoster(jpeg(640, 360));                               // o MESMO tamanho da capa atual
      expect(poster.data.length).toBe((await keysOf(videoId)).posterBytes);
      portfolioLimits.totalMaxBytes = total - 1;                                            // já cheio: nem a troca do mesmo tamanho entra
      await expect(replacePoster(admin, id, videoId, { poster, confirmPrivacy: true })).rejects.toThrow(/espaço/);
      portfolioLimits.totalMaxBytes = total;                                                // no limite: a troca do mesmo tamanho entra (a antiga sai da conta)
      await expect(replacePoster(admin, id, videoId, { poster, confirmPrivacy: true })).resolves.toMatchObject({ id: videoId });
    } finally { portfolioLimits.totalMaxBytes = old; }
  });
  it("se a capa ANTIGA não puder ser apagada (3 tentativas), a troca vale e a antiga fica anotada na auditoria para limpeza", async () => {
    const { id, videoId } = await publishedWithVideo();
    const old = (await keysOf(videoId)).posterKey!;
    const { s } = recording({ failRemove: true }); setPrivateFileStorageForTests(s);
    const r = await replacePoster(admin, id, videoId, { poster: validatePortfolioPoster(jpeg(640, 360)), confirmPrivacy: true });
    expect(r.oldPosterPending).toBe(true);
    expect((await keysOf(videoId)).posterKey).not.toBe(old);
    const pend = await db.auditLog.findFirst({ where: { action: "portfolio.media.file_pending", entityId: videoId } });
    expect(pend?.after).toMatchObject({ key: old });
    setPrivateFileStorageForTests(null); await getPrivateFileStorage().delete(old);
  });
});

describe("POST /api/painel/trabalhos/[id]/midia/[mediaId]/capa", () => {
  const HOST = "loja.test";
  function req(path: string, fd: FormData, opts: { origin?: string | null; length?: string | null } = {}) {
    const r = new Request(`http://${HOST}${path}`, { method: "POST", body: fd });
    const h = new Headers(r.headers); h.set("host", HOST);
    if (opts.origin !== null) h.set("origin", opts.origin ?? `http://${HOST}`);
    if (opts.length === null) h.delete("content-length"); else h.set("content-length", opts.length ?? "4096");
    return new Request(r.url, { method: "POST", headers: h, body: r.body, duplex: "half" } as RequestInit);
  }
  const form = (b: Buffer | null, extra: Record<string, string> = {}) => {
    const f = new FormData(); if (b) f.append("poster", new Blob([new Uint8Array(b)], { type: "image/jpeg" }), "capa.jpg");
    for (const [k, v] of Object.entries(extra)) f.append(k, v); return f;
  };
  it("defesas antes de ler o corpo: outra origem, sem tamanho declarado, grande demais, sem permissão", async () => {
    const { id, videoId } = await publishedWithVideo();
    const path = `/api/painel/trabalhos/${id}/midia/${videoId}/capa`;
    expect((await handlePortfolioPosterUpload(req(path, form(jpeg()), { origin: "http://mal.example" }), admin, id, videoId)).status).toBe(403);
    expect((await handlePortfolioPosterUpload(req(path, form(jpeg()), { length: null }), admin, id, videoId)).status).toBe(413);
    expect((await handlePortfolioPosterUpload(req(path, form(jpeg()), { length: String(portfolioLimits.requestMaxBytes) }), admin, id, videoId)).status).toBe(413);
    expect((await handlePortfolioPosterUpload(req(path, form(jpeg())), estoque, id, videoId)).status).toBe(403);
  });
  it("SVG/HTML como capa = 400 sem gravar; sem a confirmação em publicado = 400; foto de verdade com a confirmação = 200 e a capa trocada", async () => {
    const { id, videoId } = await publishedWithVideo();
    const path = `/api/painel/trabalhos/${id}/midia/${videoId}/capa`;
    const before = (await keysOf(videoId)).posterKey;
    for (const bad of [Buffer.from("<svg xmlns='http://www.w3.org/2000/svg'><script>alert(1)</script></svg>"), Buffer.from("<html><script>x</script></html>")]) {
      const r = await handlePortfolioPosterUpload(req(path, form(bad, { confirmPrivacy: "on" })), admin, id, videoId);
      expect(r.status).toBe(400); expect((await r.json()).error).toMatch(/capa/);
    }
    expect((await handlePortfolioPosterUpload(req(path, form(null)), admin, id, videoId)).status).toBe(400);
    const semConfirmar = await handlePortfolioPosterUpload(req(path, form(jpeg())), admin, id, videoId);
    expect(semConfirmar.status).toBe(400); expect((await semConfirmar.json()).field).toBe("confirmPrivacy");
    expect((await keysOf(videoId)).posterKey).toBe(before);
    const ok = await handlePortfolioPosterUpload(req(path, form(jpeg(800, 450), { confirmPrivacy: "on" })), admin, id, videoId);
    expect(ok.status).toBe(200); expect(await ok.json()).toMatchObject({ ok: true, id: videoId });
    expect((await keysOf(videoId)).posterKey).not.toBe(before);
  });
  it("vídeo de outro trabalho (endereço trocado à mão) = 404, nada muda", async () => {
    const { videoId } = await publishedWithVideo();
    const before = (await keysOf(videoId)).posterKey;
    const missing = "00000000-0000-4000-8000-00000000abcd";
    const r = await handlePortfolioPosterUpload(req(`/api/painel/trabalhos/${missing}/midia/${videoId}/capa`, form(jpeg(), { confirmPrivacy: "on" })), admin, missing, videoId);
    expect(r.status).toBe(404);
    expect((await keysOf(videoId)).posterKey).toBe(before);
  });
});
