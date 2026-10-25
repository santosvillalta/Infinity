/**
 * Trabalhos (portfólio) — docs/03-funcionalidades/TRABALHOS_E_MANUTENCAO.md §3–§4.7: permissão no SERVIÇO, duas abas, clique duplo,
 * concorrência, falha do disco (nunca apagar a linha e deixar o arquivo, nem deixar arquivo sem linha), limites e tetos.
 */
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { db, truncateAll } from "./setup";
import { roles } from "@config/roles";
import { portfolioLimits } from "@config/portfolio";
import { ForbiddenError, type SessionUser } from "@/modules/auth/rbac";
import { ConflictError, DomainError } from "@/lib/errors";
import { getPrivateFileStorage, setPrivateFileStorageForTests } from "@/modules/storage/storage.service";
import type { PrivateFileStorage } from "@/modules/storage/ports/private-file-storage";
import { validatePortfolioFile } from "@/modules/portfolio/media-validate";
import {
  addMedia, createCase, deleteCase, getCaseForAdmin, listCasesForAdmin, moveCase, moveMedia, publishCase, readMediaForAdmin, removeMedia,
  unpublishCase, updateCase, updateMedia,
} from "@/modules/portfolio/portfolio.service";
import { jpeg, phoneVideo } from "../../src/modules/portfolio/__tests__/mp4-fixture";

const admin: SessionUser = { id: "00000000-0000-4000-8000-0000000000f1", email: "adm@x", name: "Adm", roles: ["admin"], permissions: [...roles.admin] };
const others: SessionUser[] = (["estoque", "atendimento", "financeiro"] as const).map((r, i) =>
  ({ id: `00000000-0000-4000-8000-0000000000f${i + 2}`, email: `${r}@x`, name: r, roles: [r], permissions: [...roles[r]] }));
const text = { panelType: "Painel de fachada P10", kind: "repair" as const, problem: "Módulo central apagado.", solution: "Troca do módulo e revisão das conexões." };
const photo = () => validatePortfolioFile({ bytes: jpeg(), name: "foto.jpg" });
const video = () => validatePortfolioFile({ bytes: phoneVideo(), name: "v.mp4", poster: jpeg(640, 360) });

/** armazenamento que registra o que foi gravado e apagado (o de verdade embaixo) e pode falhar ao apagar */
function recording(opts: { failRemove?: boolean; failRemoveAfter?: number } = {}) {
  const real = getPrivateFileStorage();
  const log = { put: [] as string[], removed: [] as string[] };
  const s: PrivateFileStorage = {
    id: "local-private",
    async put(k, b) { log.put.push(k); await real.put(k, b); },
    get: (k) => real.get(k),
    async delete(k) { log.removed.push(k); await real.delete(k); },
    async remove(k) {
      if (opts.failRemove || (opts.failRemoveAfter !== undefined && log.removed.length >= opts.failRemoveAfter)) throw new Error("EPERM (antivírus)");
      log.removed.push(k); return real.remove(k);
    },
  };
  return { s, log };
}
const allKeys = async () => (await db.portfolioMedia.findMany({ select: { storageKey: true, posterKey: true } })).flatMap((m) => [m.storageKey, m.posterKey].filter(Boolean) as string[]);

beforeAll(async () => { await truncateAll(); });
afterEach(() => { setPrivateFileStorageForTests(null); });
afterAll(async () => {
  for (const k of await allKeys()) await getPrivateFileStorage().delete(k);
  await truncateAll(); await db.$disconnect();
});

describe("permissão: só quem tem portfolio.write (Administrador)", () => {
  it("Estoque, Atendimento e Financeiro são barrados no serviço, para ler e para escrever", async () => {
    const { id } = await createCase(admin, text);
    for (const u of others) {
      await expect(createCase(u, text)).rejects.toBeInstanceOf(ForbiddenError);
      await expect(listCasesForAdmin(u, "all")).rejects.toBeInstanceOf(ForbiddenError);
      await expect(getCaseForAdmin(u, id)).rejects.toBeInstanceOf(ForbiddenError);
      await expect(addMedia(u, id, { phase: "before", file: photo() })).rejects.toBeInstanceOf(ForbiddenError);
      await expect(publishCase(u, id, { confirmPrivacy: true })).rejects.toBeInstanceOf(ForbiddenError);
      await expect(deleteCase(u, id)).rejects.toBeInstanceOf(ForbiddenError);
    }
    expect(roles.admin).toContain("portfolio.write");
    for (const r of ["estoque", "atendimento", "financeiro"] as const) expect(roles[r]).not.toContain("portfolio.write");
  });
});

describe("cadastro", () => {
  beforeEach(async () => { await db.portfolioMedia.deleteMany(); await db.portfolioCase.deleteMany(); });

  it("cria rascunho com slug próprio, no fim da fila, e grava na auditoria", async () => {
    const a = await createCase(admin, text); const b = await createCase(admin, text);
    const [ra, rb] = await Promise.all([getCaseForAdmin(admin, a.id), getCaseForAdmin(admin, b.id)]);
    expect(ra.status).toBe("draft");
    expect(ra.slug).toMatch(/^painel-de-fachada-p10-modulo-central-apagado-[a-z0-9]{6}$/);
    expect(rb.slug).not.toBe(ra.slug);
    expect(rb.sortOrder).toBeGreaterThan(ra.sortOrder);
    expect(await db.auditLog.count({ where: { action: "portfolio.case.create", entityId: a.id, actorId: admin.id } })).toBe(1);
  });

  it("recusa texto vazio ou longo demais", async () => {
    await expect(createCase(admin, { ...text, problem: "  " })).rejects.toThrow();
    await expect(createCase(admin, { ...text, solution: "x".repeat(portfolioLimits.text.solution + 1) })).rejects.toThrow();
    await expect(createCase(admin, { ...text, kind: "outro" as never })).rejects.toThrow();
  });

  it("duas abas: salvar com a versão antiga não sobrescreve", async () => {
    const { id } = await createCase(admin, text);
    await updateCase(admin, id, { ...text, problem: "Primeira aba.", version: 1 });
    await expect(updateCase(admin, id, { ...text, problem: "Segunda aba.", version: 1 })).rejects.toBeInstanceOf(ConflictError);
    const c = await getCaseForAdmin(admin, id);
    expect(c).toMatchObject({ problem: "Primeira aba.", version: 2 });
  });
});

describe("mídias e publicação", () => {
  beforeEach(async () => { for (const k of await allKeys()) await getPrivateFileStorage().delete(k); await db.portfolioMedia.deleteMany(); await db.portfolioCase.deleteMany(); });

  it("foto e vídeo vão para o armazenamento privado com chave gerada no servidor; capa à parte; leitura pelo painel com o tipo do banco", async () => {
    const { id } = await createCase(admin, text);
    const f = await addMedia(admin, id, { phase: "before", file: photo() });
    const v = await addMedia(admin, id, { phase: "after", file: video(), alt: "Vídeo do painel aceso." });
    const c = await getCaseForAdmin(admin, id);
    expect(c.media.map((m) => [m.phase, m.contentType])).toEqual([["before", "image/jpeg"], ["after", "video/mp4"]]);
    expect(c.media[0].alt).toBe("Antes — Painel de fachada P10");
    const row = await db.portfolioMedia.findUniqueOrThrow({ where: { id: v.id } });
    expect(row.storageKey).toMatch(new RegExp(`^portfolio/${id}/[0-9a-f-]{36}\\.mp4$`));
    expect(row.posterKey).toMatch(/\.jpg$/);
    expect(row.durationMs).toBe(12_000);
    expect(await readMediaForAdmin(admin, f.id, "file")).toMatchObject({ contentType: "image/jpeg" });
    expect(await readMediaForAdmin(admin, v.id, "poster")).toMatchObject({ contentType: "image/jpeg", key: row.posterKey });
    await expect(readMediaForAdmin(admin, f.id, "poster")).rejects.toThrow();     // foto não tem capa
    expect(await getPrivateFileStorage().get(row.storageKey)).not.toBeNull();
  });

  it("publicar exige antes + depois + a confirmação; clique duplo publica uma vez só", async () => {
    const { id } = await createCase(admin, text);
    await addMedia(admin, id, { phase: "before", file: photo() });
    await expect(publishCase(admin, id, { confirmPrivacy: true })).rejects.toThrow(/depois/);
    await addMedia(admin, id, { phase: "after", file: photo() });
    await expect(publishCase(admin, id, { confirmPrivacy: false })).rejects.toThrow(/Confirme/);
    const r = await Promise.all([publishCase(admin, id, { confirmPrivacy: true }), publishCase(admin, id, { confirmPrivacy: true })]);
    expect(r.map((x) => x.changed).sort()).toEqual([false, true]);
    expect(await db.auditLog.count({ where: { action: "portfolio.case.publish", entityId: id } })).toBe(1);
    const c = await getCaseForAdmin(admin, id);
    expect(c.status).toBe("published"); expect(c.publishedAt).toBeInstanceOf(Date);
  });

  it("publicado: tirar a última mídia de um lado é recusado; tirar do ar volta a rascunho", async () => {
    const { id } = await createCase(admin, text);
    const before = await addMedia(admin, id, { phase: "before", file: photo() });
    await addMedia(admin, id, { phase: "after", file: photo() });
    await publishCase(admin, id, { confirmPrivacy: true });
    await expect(removeMedia(admin, before.id)).rejects.toThrow(/Tire do ar/);
    expect((await unpublishCase(admin, id)).changed).toBe(true);
    expect((await unpublishCase(admin, id)).changed).toBe(false);
    expect(await getCaseForAdmin(admin, id)).toMatchObject({ status: "draft", publishedAt: null });
    const key = (await db.portfolioMedia.findUniqueOrThrow({ where: { id: before.id } })).storageKey;
    await removeMedia(admin, before.id);
    expect(await getPrivateFileStorage().get(key)).toBeNull();
    expect(await db.auditLog.count({ where: { action: "portfolio.media.remove", entityId: before.id } })).toBe(1);
  });

  it("limite por trabalho: o arquivo gravado é apagado quando o banco recusa (nada órfão)", async () => {
    const { id } = await createCase(admin, text);
    const keep = portfolioLimits.maxPhotosPerCase;
    for (let i = 0; i < keep; i++) await addMedia(admin, id, { phase: i % 2 ? "after" : "before", file: photo() });
    const { s, log } = recording(); setPrivateFileStorageForTests(s);
    await expect(addMedia(admin, id, { phase: "before", file: photo() })).rejects.toThrow(/10 fotos/);
    expect(log.put).toHaveLength(1); expect(log.removed).toEqual(log.put);
    expect(await getPrivateFileStorage().get(log.put[0])).toBeNull();
  });

  it("concorrência: dois envios ao mesmo tempo com 1 vaga → só um entra", async () => {
    const { id } = await createCase(admin, text);
    for (let i = 0; i < portfolioLimits.maxPhotosPerCase - 1; i++) await addMedia(admin, id, { phase: "before", file: photo() });
    const r = await Promise.allSettled([addMedia(admin, id, { phase: "after", file: photo() }), addMedia(admin, id, { phase: "after", file: photo() })]);
    expect(r.filter((x) => x.status === "fulfilled")).toHaveLength(1);
    expect(await db.portfolioMedia.count({ where: { caseId: id } })).toBe(portfolioLimits.maxPhotosPerCase);
  });

  it("teto total do espaço: recusa com a mensagem do espaço", async () => {
    const { id } = await createCase(admin, text);
    const old = portfolioLimits.totalMaxBytes;
    try {
      portfolioLimits.totalMaxBytes = 10;
      await expect(addMedia(admin, id, { phase: "before", file: photo() })).rejects.toThrow(/espaço/);
    } finally { portfolioLimits.totalMaxBytes = old; }
  });

  it("excluir: apaga os arquivos e depois as linhas; se o disco falhar, nada sai do banco", async () => {
    const { id } = await createCase(admin, text);
    await addMedia(admin, id, { phase: "before", file: photo() });
    await addMedia(admin, id, { phase: "after", file: video() });
    const keys = await allKeys();
    expect(keys).toHaveLength(3);                                       // foto + vídeo + capa
    setPrivateFileStorageForTests(recording({ failRemove: true }).s);
    await expect(deleteCase(admin, id)).rejects.toThrow();
    expect(await db.portfolioMedia.count({ where: { caseId: id } })).toBe(2);
    setPrivateFileStorageForTests(null);
    await deleteCase(admin, id);
    expect(await db.portfolioCase.count({ where: { id } })).toBe(0);
    for (const k of keys) expect(await getPrivateFileStorage().get(k)).toBeNull();
    expect(await db.auditLog.count({ where: { action: "portfolio.case.delete", entityId: id } })).toBe(1);
  });

  it("texto de trabalho PUBLICADO: editar pede a confirmação de LGPD (revisão do #128)", async () => {
    const { id } = await createCase(admin, text);
    await addMedia(admin, id, { phase: "before", file: photo() }); await addMedia(admin, id, { phase: "after", file: photo() });
    await publishCase(admin, id, { confirmPrivacy: true });
    const v = (await getCaseForAdmin(admin, id)).version;
    await expect(updateCase(admin, id, { ...text, problem: "Novo.", version: v })).rejects.toThrow(/está publicado/);
    await updateCase(admin, id, { ...text, problem: "Novo.", version: v, confirmPrivacy: true });
    expect((await getCaseForAdmin(admin, id)).problem).toBe("Novo.");
  });

  it("remover: se o disco falhar no arquivo principal, nada muda (a linha volta, os arquivos ficam)", async () => {
    const { id } = await createCase(admin, text);
    const v = await addMedia(admin, id, { phase: "before", file: video() });
    const row = await db.portfolioMedia.findUniqueOrThrow({ where: { id: v.id } });
    setPrivateFileStorageForTests(recording({ failRemove: true }).s);
    await expect(removeMedia(admin, v.id)).rejects.toThrow(/EPERM/);
    expect(await db.portfolioMedia.count({ where: { id: v.id } })).toBe(1);
    for (const k of [row.storageKey, row.posterKey!]) expect(await getPrivateFileStorage().get(k)).not.toBeNull();
    setPrivateFileStorageForTests(null);
    await removeMedia(admin, v.id);
    expect(await db.portfolioMedia.count({ where: { id: v.id } })).toBe(0);
  });

  it("remover: se só a capa falhar (3 tentativas), a linha sai de vez e a capa fica anotada na auditoria — nunca linha sem arquivo", async () => {
    const { id } = await createCase(admin, text);
    const v = await addMedia(admin, id, { phase: "before", file: video() });
    const row = await db.portfolioMedia.findUniqueOrThrow({ where: { id: v.id } });
    setPrivateFileStorageForTests(recording({ failRemoveAfter: 1 }).s);         // o 1º (vídeo) sai; a capa falha sempre
    await expect(removeMedia(admin, v.id)).rejects.toThrow(/capa/);
    expect(await db.portfolioMedia.count({ where: { id: v.id } })).toBe(0);
    const p = await db.auditLog.findFirstOrThrow({ where: { action: "portfolio.media.file_pending", entityId: v.id } });
    expect(p.after).toEqual({ key: row.posterKey });
    setPrivateFileStorageForTests(null);
    await getPrivateFileStorage().delete(row.posterKey!);
  });

  it("envio em trabalho PUBLICADO vai à loja na hora: exige a confirmação (D-3) e ela fica na auditoria", async () => {
    const { id } = await createCase(admin, text);
    await addMedia(admin, id, { phase: "before", file: photo() }); await addMedia(admin, id, { phase: "after", file: photo() });
    await publishCase(admin, id, { confirmPrivacy: true });
    const { s, log } = recording(); setPrivateFileStorageForTests(s);
    await expect(addMedia(admin, id, { phase: "after", file: photo() })).rejects.toThrow(/está publicado/);
    expect(log.removed).toEqual(log.put);                                       // o arquivo gravado saiu
    setPrivateFileStorageForTests(null);
    const ok = await addMedia(admin, id, { phase: "after", file: photo(), confirmPrivacy: true });
    const a = await db.auditLog.findFirstOrThrow({ where: { action: "portfolio.media.add", entityId: ok.id } });
    expect(a.after).toMatchObject({ confirmedNoClientData: true });
  });

  it("excluir publicado com falha no 2º arquivo: já saiu do ar, as linhas ficam e repetir termina o serviço", async () => {
    const { id } = await createCase(admin, text);
    await addMedia(admin, id, { phase: "before", file: photo() }); await addMedia(admin, id, { phase: "after", file: video() });
    await publishCase(admin, id, { confirmPrivacy: true });
    setPrivateFileStorageForTests(recording({ failRemoveAfter: 1 }).s);
    await expect(deleteCase(admin, id)).rejects.toThrow(/EPERM/);
    expect(await getCaseForAdmin(admin, id)).toMatchObject({ status: "draft", publishedAt: null });
    expect(await db.portfolioMedia.count({ where: { caseId: id } })).toBe(2);
    setPrivateFileStorageForTests(null);
    await deleteCase(admin, id);                                                // "absent" para o que já tinha saído
    expect(await db.portfolioCase.count({ where: { id } })).toBe(0);
  });

  it("id com letras maiúsculas funciona (nunca erro de armazenamento)", async () => {
    const { id } = await createCase(admin, text);
    await expect(getCaseForAdmin(admin, id.toUpperCase())).resolves.toMatchObject({ id });
    await expect(addMedia(admin, id.toUpperCase(), { phase: "before", file: photo() })).resolves.toBeTruthy();
  });

  it("ordem dos trabalhos e das mídias por botões ↑ ↓; texto alternativo editável", async () => {
    const a = await createCase(admin, text); const b = await createCase(admin, text); const c = await createCase(admin, text);
    await moveCase(admin, c.id, "up");
    expect((await listCasesForAdmin(admin, "all")).map((x) => x.id)).toEqual([a.id, c.id, b.id]);
    await moveCase(admin, a.id, "up");                                   // já é o primeiro: nada muda
    expect((await listCasesForAdmin(admin, "all")).map((x) => x.id)).toEqual([a.id, c.id, b.id]);
    const m1 = await addMedia(admin, a.id, { phase: "before", file: photo() });
    const m2 = await addMedia(admin, a.id, { phase: "before", file: photo() });
    await moveMedia(admin, m2.id, "up");
    expect((await getCaseForAdmin(admin, a.id)).media.map((m) => m.id)).toEqual([m2.id, m1.id]);
    await updateMedia(admin, m1.id, { alt: "Antes — detalhe do módulo." });
    expect((await db.portfolioMedia.findUniqueOrThrow({ where: { id: m1.id } })).alt).toBe("Antes — detalhe do módulo.");
    await expect(updateMedia(admin, m1.id, { alt: "x".repeat(portfolioLimits.text.alt + 1) })).rejects.toThrow();
  });

  it("filtro da lista e contagens", async () => {
    const a = await createCase(admin, text); await createCase(admin, text);
    await addMedia(admin, a.id, { phase: "before", file: photo() }); await addMedia(admin, a.id, { phase: "after", file: video() });
    await publishCase(admin, a.id, { confirmPrivacy: true });
    const pub = await listCasesForAdmin(admin, "published");
    expect(pub).toHaveLength(1);
    expect(pub[0]).toMatchObject({ id: a.id, photos: 1, videos: 1 });
    expect(await listCasesForAdmin(admin, "draft")).toHaveLength(1);
  });

  it("id inválido ou inexistente = não encontrado (nunca erro de banco)", async () => {
    await expect(getCaseForAdmin(admin, "../../etc")).rejects.toBeInstanceOf(DomainError);
    await expect(readMediaForAdmin(admin, "00000000-0000-4000-8000-000000000000", "file")).rejects.toBeInstanceOf(DomainError);
  });
});
