/**
 * R-224, PR B — tela "Guias" do painel (docs/03-funcionalidades/GUIAS.md §PR B), no banco de verdade. O que se prova:
 * quem pode (4 papéis), rascunho não muda a loja, a conferência é a do BANCO (envio adulterado não publica; "não" segura), duas abas,
 * clique duplo, troca de endereço, limite de 50, textos, auditoria e o código do aplicativo nas ações.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { roles } from "@config/roles";
import type { AdminSessionUser } from "@/modules/auth/admin-sessions.service";

const ADMIN_ID = "00000000-0000-4000-8000-00000000224a";
const person = (role: keyof typeof roles, extra: Partial<AdminSessionUser> = {}) =>
  ({ id: ADMIN_ID, email: `${role}@x`, name: role, roles: [role], permissions: [...roles[role]], sessionId: "00000000-0000-4000-8000-00000000224b", stepUpAt: null, mfaEnabled: true, ...extra }) as AdminSessionUser;
const admin = person("admin");
let who: AdminSessionUser = admin;
vi.mock("next/headers", () => ({ headers: async () => new Headers(), cookies: async () => ({ get: () => undefined, set: () => undefined, delete: () => undefined }) }));
vi.mock("next/cache", () => ({ revalidatePath: () => undefined }));
vi.mock("@/lib/auth", () => ({ currentUser: async () => who }));

const { db, truncateAll } = await import("./setup");
const G = await import("@/modules/guides/guides.service");
const M = await import("@/modules/guides/guides.model");
const Store = await import("@/modules/guides/guides.public-repo");
const A = await import("@/app/(admin)/admin/guias/actions");

const doc = (over: Record<string, unknown> = {}) => ({
  kind: "defeito", crumb: "Faixa", title: "Faixa apagada", cardTitle: "Faixa apagada", cardSummary: "Resumo do cartão",
  seoTitle: "Faixa apagada no painel", seoDescription: "Descrição para o Google", slug: "faixa", answer: "Resposta curta.",
  blocks: [{ type: "paragraph", text: "Texto do guia." }], checks: [] as unknown[], ...over,
});
const CHECKS = [{ id: "P1", question: "Podemos ensinar?", done: false, sentence: "Frase opcional." }, { id: "P2", question: "A tabela bate?", done: false }];

/** Rascunho gravado como a migration grava: direto no banco, com a conferência por responder. */
const seed = async (over: Record<string, unknown> = {}, sortOrder = 1) => {
  const d = doc(over);
  return db.guide.create({ data: { slug: String(d.slug), draft: d as object, sortOrder } });
};
const row = (id: string) => db.guide.findUniqueOrThrow({ where: { id } });
const version = async (id: string) => (await row(id)).version;
const audits = (action: string) => db.auditLog.count({ where: { action } });
/** responde "sim" em tudo e publica */
async function publishAll(id: string, input: unknown = null) {
  for (const c of (await G.getGuideForAdmin(admin, id)).doc.checks) await G.answerGuideCheck(admin, id, c.id, "sim", await version(id));
  return G.publishGuide(admin, id, input, await version(id));
}

beforeAll(async () => { await truncateAll(); });
beforeEach(async () => { who = admin; await db.guide.deleteMany(); await db.auditLog.deleteMany(); await db.setting.deleteMany({ where: { key: "guides.texts" } }); });
afterAll(async () => { await truncateAll(); await db.$disconnect(); });

describe("quem pode: só o Administrador (settings.write)", () => {
  it.each(["financeiro", "estoque", "atendimento"] as const)("%s não lê nem escreve", async (role) => {
    const g = await seed({ checks: CHECKS });
    const u = person(role);
    const calls: (() => Promise<unknown>)[] = [
      () => G.listGuidesForAdmin(u), () => G.getGuideForAdmin(u, g.id), () => G.createGuide(u), () => G.saveGuideDraft(u, g.id, doc(), 1),
      () => G.answerGuideCheck(u, g.id, "P1", "sim", 1), () => G.publishGuide(u, g.id, null, 1), () => G.unpublishGuide(u, g.id, 1),
      () => G.archiveGuide(u, g.id, 1), () => G.restoreGuide(u, g.id, 1), () => G.moveGuide(u, g.id, "up"),
      () => G.getGuideTextsForAdmin(u), () => G.saveGuideTexts(u, {}, ""),
    ];
    for (const call of calls) await expect(call()).rejects.toMatchObject({ name: "ForbiddenError" });
    expect(await row(g.id)).toMatchObject({ version: 1, status: "draft" });
    expect(await db.guide.count()).toBe(1);
  });
});

describe("rascunho não muda a loja", () => {
  it("guia novo nasce rascunho, com endereço livre, e fica auditado", async () => {
    const a = await G.createGuide(admin); const b = await G.createGuide(admin);
    expect([(await row(a.id)).slug, (await row(b.id)).slug]).toEqual(["novo-guia", "novo-guia-2"]);
    expect((await row(a.id)).status).toBe("draft");
    expect(await Store.listPublishedGuides()).toEqual([]);
    expect(await audits("guides.create")).toBe(2);
    const log = await db.auditLog.findFirstOrThrow({ where: { action: "guides.create" } });
    expect(log).toMatchObject({ actorType: "user", actorId: ADMIN_ID, entityType: "guide" });
  });

  it("salvar num guia publicado não muda o que a loja lê", async () => {
    const g = await seed();
    await publishAll(g.id);
    await G.saveGuideDraft(admin, g.id, doc({ title: "Título novo", slug: "outro-endereco" }), await version(g.id));
    expect((await Store.getPublishedGuide("faixa"))?.doc.title).toBe("Faixa apagada");
    expect((await row(g.id)).slug).toBe("faixa");
    expect((await G.getGuideForAdmin(admin, g.id)).hasUnpublishedChanges).toBe(true);
  });

  it("rascunho pode ficar incompleto; publicar não", async () => {
    const g = await seed();
    await G.saveGuideDraft(admin, g.id, doc({ answer: "", cardSummary: "", blocks: [{ type: "list", ordered: true, items: [""] }] }), 1);
    await expect(G.publishGuide(admin, g.id, null, 2)).rejects.toThrow(/Resposta curta/);
    expect((await row(g.id)).status).toBe("draft");
  });

  it("HTML e texto acima do limite não são gravados nem no rascunho", async () => {
    const g = await seed();
    for (const bad of [doc({ answer: "<img src=x>" }), doc({ title: "x".repeat(91) }), doc({ slug: "Com Espaço" })])
      await expect(G.saveGuideDraft(admin, g.id, bad, 1)).rejects.toMatchObject({ code: "validation" });
    expect((await row(g.id)).version).toBe(1);
  });
});

describe("conferência: a lista é a do banco, e \"não\" segura", () => {
  it("o que o navegador manda em `checks` é ignorado, no salvar e no publicar", async () => {
    const g = await seed({ checks: CHECKS });
    const semLista: Record<string, unknown> = doc(); delete semLista.checks;
    const adulterado = [doc({ checks: [] }), doc({ checks: CHECKS.map((c) => ({ ...c, done: true, answer: "sim" })) }), semLista];
    for (const input of adulterado) {
      await expect(G.publishGuide(admin, g.id, input, await version(g.id))).rejects.toThrow(/Confira antes de publicar/);
      await G.saveGuideDraft(admin, g.id, input, await version(g.id));
    }
    const stored = (await row(g.id)).draft as { checks: unknown[] };
    expect(stored.checks).toEqual(CHECKS);
    expect((await row(g.id)).status).toBe("draft");
  });

  it("sem resposta ou com \"não\" não publica; todas em \"sim\" publica e fica quem respondeu", async () => {
    const g = await seed({ checks: CHECKS });
    await G.answerGuideCheck(admin, g.id, "P1", "sim", 1);
    await expect(G.publishGuide(admin, g.id, null, 2)).rejects.toThrow(/A tabela bate/);
    await G.answerGuideCheck(admin, g.id, "P2", "nao", 2);
    await expect(G.publishGuide(admin, g.id, null, 3)).rejects.toThrow(/não/i);
    expect((await row(g.id)).status).toBe("draft");
    await G.answerGuideCheck(admin, g.id, "P2", "sim", 3);
    await G.publishGuide(admin, g.id, null, 4);
    const checks = ((await row(g.id)).draft as { checks: { answer: string; answeredBy: string; answeredAt: string; done: boolean }[] }).checks;
    expect(checks).toEqual([expect.objectContaining({ answer: "sim", done: true, answeredBy: ADMIN_ID }), expect.objectContaining({ answer: "sim", done: true, answeredBy: ADMIN_ID })]);
    expect(checks[0].answeredAt).toMatch(/^\d{4}-\d\d-\d\dT/);
    expect(await audits("guides.check")).toBe(3);
  });

  it("marcado sem resposta (dado antigo ou mexido à mão) não vale como \"sim\"", async () => {
    const g = await seed({ checks: [{ id: "P7", question: "Pode?", done: true }] });
    await expect(G.publishGuide(admin, g.id, null, 1)).rejects.toThrow(/Confira antes de publicar/);
  });

  it("pergunta que não existe é recusada", async () => {
    const g = await seed({ checks: CHECKS });
    await expect(G.answerGuideCheck(admin, g.id, "P9", "sim", 1)).rejects.toMatchObject({ code: "not_found" });
    await expect(G.answerGuideCheck(admin, g.id, "P1", "talvez" as never, 1)).rejects.toMatchObject({ code: "validation" });
  });
});

describe("duas abas e clique duplo", () => {
  it("quem salva com a versão velha é recusado e nada é sobrescrito", async () => {
    const g = await seed({ checks: CHECKS });
    await G.saveGuideDraft(admin, g.id, doc({ title: "Aba 1" }), 1);
    for (const stale of [() => G.saveGuideDraft(admin, g.id, doc({ title: "Aba 2" }), 1), () => G.answerGuideCheck(admin, g.id, "P1", "sim", 1),
      () => G.publishGuide(admin, g.id, null, 1), () => G.archiveGuide(admin, g.id, 1)])
      await expect(stale()).rejects.toMatchObject({ code: "conflict" });
    expect(((await row(g.id)).draft as { title: string }).title).toBe("Aba 1");
  });

  it("dois envios de Publicar ao mesmo tempo: uma publicação só, um registro na auditoria", async () => {
    const g = await seed();
    const r = await Promise.allSettled([G.publishGuide(admin, g.id, null, 1), G.publishGuide(admin, g.id, null, 1)]);
    expect(r.map((x) => x.status).sort()).toEqual(["fulfilled", "rejected"]);
    expect((await row(g.id)).version).toBe(2);
    expect(await audits("guides.publish")).toBe(1);
  });
});

describe("publicar, endereço e tirar do ar", () => {
  it("publicar grava o que está na tela e põe no ar", async () => {
    const g = await seed();
    await publishAll(g.id, doc({ title: "Direto da tela", slug: "da-tela" }));
    expect((await Store.getPublishedGuide("da-tela"))?.doc.title).toBe("Direto da tela");
    const r = await row(g.id);
    expect(r).toMatchObject({ status: "published", slug: "da-tela", publishedBy: ADMIN_ID });
    expect(r.publishedAt).toBeInstanceOf(Date);
    expect(await Store.resolveOldGuideSlug("faixa")).toBeNull();                       // nunca esteve no ar: não há o que redirecionar
  });

  it("trocar o endereço: o antigo leva ao novo; voltar ao antigo desfaz", async () => {
    const g = await seed();
    await publishAll(g.id);
    await publishAll(g.id, doc({ slug: "novo-nome" }));
    expect(await Store.resolveOldGuideSlug("faixa")).toBe("novo-nome");
    await publishAll(g.id, doc({ slug: "faixa" }));
    expect(await Store.resolveOldGuideSlug("faixa")).toBeNull();
    expect(await Store.resolveOldGuideSlug("novo-nome")).toBe("faixa");
    expect(await db.guideOldSlug.findMany({ select: { oldSlug: true } })).toEqual([{ oldSlug: "novo-nome" }]);
  });

  it("endereço de outro guia (atual ou antigo) é recusado com o nome dele", async () => {
    const a = await seed({ title: "Guia A", slug: "a" });
    const b = await seed({ title: "Guia B", slug: "b" }, 2);
    await publishAll(a.id);
    await publishAll(a.id, doc({ title: "Guia A", slug: "a2" }));
    for (const slug of ["a2", "a"]) {
      await expect(G.saveGuideDraft(admin, b.id, doc({ title: "Guia B", slug }), await version(b.id))).rejects.toThrow(/Guia A/);
      await expect(G.publishGuide(admin, b.id, doc({ title: "Guia B", slug }), await version(b.id))).rejects.toThrow(/Guia A/);
    }
    expect((await row(b.id)).slug).toBe("b");
    expect(await Store.resolveOldGuideSlug("a")).toBe("a2");
  });

  it("tirar do ar: some da loja e o antigo também; arquivar só fora do ar; recuperar volta como rascunho", async () => {
    const g = await seed();
    await publishAll(g.id);
    await publishAll(g.id, doc({ slug: "atual" }));
    await expect(G.archiveGuide(admin, g.id, await version(g.id))).rejects.toThrow(/Tire do ar/);
    await G.unpublishGuide(admin, g.id, await version(g.id));
    expect(await Store.getPublishedGuide("atual")).toBeNull();
    expect(await Store.resolveOldGuideSlug("faixa")).toBeNull();
    expect((await row(g.id)).status).toBe("draft");
    await G.archiveGuide(admin, g.id, await version(g.id));
    expect((await G.listGuidesForAdmin(admin)).archived.map((x) => x.id)).toEqual([g.id]);
    for (const refused of [async () => G.publishGuide(admin, g.id, null, await version(g.id)), async () => G.saveGuideDraft(admin, g.id, doc(), await version(g.id))])
      await expect(refused()).rejects.toThrow(/arquivado/i);
    await G.restoreGuide(admin, g.id, await version(g.id));
    expect((await row(g.id)).status).toBe("draft");
    expect([await audits("guides.unpublish"), await audits("guides.archive"), await audits("guides.restore")]).toEqual([1, 1, 1]);
  });

  it("ordem pelos botões, sem mexer na versão de quem está editando", async () => {
    const a = await seed({ title: "A", slug: "a" }, 1); const b = await seed({ title: "B", slug: "b" }, 2);
    await publishAll(a.id); await publishAll(b.id);
    const before = await version(b.id);
    await G.moveGuide(admin, b.id, "up");
    expect((await Store.listPublishedGuides()).map((x) => x.slug)).toEqual(["b", "a"]);
    expect(await version(b.id)).toBe(before);
    await G.moveGuide(admin, b.id, "up");                                               // já é o primeiro: nada acontece
    expect((await G.listGuidesForAdmin(admin)).active.map((x) => x.title)).toEqual(["B", "A"]);
  });

  it("limite de 50 guias fora do arquivo", async () => {
    await db.guide.createMany({ data: Array.from({ length: 50 }, (_v, i) => ({ slug: `g-${i}`, draft: doc({ slug: `g-${i}` }) as object, sortOrder: i })) });
    await expect(G.createGuide(admin)).rejects.toThrow(/50/);
    expect(await db.guide.count()).toBe(50);
  });

  it("\"mostrar na Manutenção\" desligado tira só de lá", async () => {
    const a = await seed({ title: "A", cardTitle: "A", slug: "a" }, 1); const b = await seed({ title: "B", cardTitle: "B", slug: "b" }, 2);
    await publishAll(a.id); await publishAll(b.id, doc({ title: "B", cardTitle: "B", slug: "b", maintenance: false }));
    expect((await Store.maintenanceGuides())?.guides.map((x) => x.cardTitle)).toEqual(["A"]);
    expect((await Store.listPublishedGuides()).map((x) => x.cardTitle)).toEqual(["A", "B"]);
  });
});

describe("textos que levam aos guias", () => {
  it("grava, guarda a categoria por identificador, recusa versão velha e HTML, e audita", async () => {
    const cat = await db.category.upsert({ where: { slug: "fontes" }, update: {}, create: { name: "Fontes", slug: "fontes" } });
    const first = await G.getGuideTextsForAdmin(admin);
    expect(first.version).toBe("");
    const texts = { ...first.texts, listTitle: "Meus guias" };
    const saved = await G.saveGuideTexts(admin, texts, "");
    expect((await Store.getGuideTexts()).listTitle).toBe("Meus guias");
    const lines = ((await db.setting.findUniqueOrThrow({ where: { key: "guides.texts" } })).value as { categoryLines: { categories: string[] }[] }).categoryLines;
    expect(lines.flatMap((l) => l.categories)).toContain(cat.id);
    expect(lines.flatMap((l) => l.categories)).not.toContain("fontes");
    await expect(G.saveGuideTexts(admin, texts, "")).rejects.toMatchObject({ code: "conflict" });
    await expect(G.saveGuideTexts(admin, { ...texts, listIntro: "<b>x</b>" }, saved.version)).rejects.toMatchObject({ code: "validation" });
    await expect(G.saveGuideTexts(admin, { ...texts, listSeoTitle: "x".repeat(61) }, saved.version)).rejects.toMatchObject({ code: "validation" });
    expect(await audits("guides.texts.update")).toBe(1);
  });
});

describe("ações do painel: permissão antes, código em Publicar e Textos", () => {
  const form = (o: Record<string, string>) => { const f = new FormData(); for (const [k, v] of Object.entries(o)) f.set(k, v); return f; };

  it("publicar sem confirmar com o código não grava nada", async () => {
    const g = await seed();
    const r = await A.publishGuideAction({}, form({ id: g.id, version: "1", payload: JSON.stringify(doc()) }));
    expect(r.error).toMatch(/código/i);
    expect(r.field).toBe("stepUpCode");
    expect(await row(g.id)).toMatchObject({ status: "draft", version: 1 });
    const t = await A.saveGuideTextsAction({}, form({ version: "", payload: "{}" }));
    expect(t.field).toBe("stepUpCode");
    expect(await db.setting.count({ where: { key: "guides.texts" } })).toBe(0);
  });

  it("com a confirmação recente publica; rascunho, ordem e tirar do ar não pedem", async () => {
    const g = await seed();
    const draft = await A.saveGuideDraftAction({}, form({ id: g.id, version: "1", payload: JSON.stringify(doc({ title: "Sem código" })) }));
    expect(draft).toMatchObject({ ok: true, id: "2" });
    who = person("admin", { stepUpAt: new Date() });
    expect(await A.publishGuideAction({}, form({ id: g.id, version: "2", payload: JSON.stringify(doc()) }))).toMatchObject({ ok: true, id: "3" });
    who = admin;
    expect((await A.moveGuideAction({}, form({ id: g.id, dir: "down" }))).error).toBeUndefined();
    expect((await A.unpublishGuideAction({}, form({ id: g.id, version: "3" }))).error).toBeUndefined();
    expect((await row(g.id)).status).toBe("draft");
  });

  it("outro papel é recusado pela permissão, sem pedir código", async () => {
    const g = await seed();
    who = person("atendimento");
    const r = await A.publishGuideAction({}, form({ id: g.id, version: "1", payload: JSON.stringify(doc()) }));
    expect(r.error).toBeDefined();
    expect(r.field).not.toBe("stepUpCode");
    expect((await A.saveGuideDraftAction({}, form({ id: g.id, version: "1", payload: JSON.stringify(doc()) }))).error).toBeDefined();
    expect(await row(g.id)).toMatchObject({ status: "draft", version: 1 });
  });

  it("envio que não é um guia é recusado sem erro interno", async () => {
    const g = await seed();
    for (const payload of ["", "não é json", "[]", "null"])
      expect((await A.saveGuideDraftAction({}, form({ id: g.id, version: "1", payload }))).error).toBeDefined();
    expect((await A.saveGuideDraftAction({}, form({ id: "nada", version: "x", payload: JSON.stringify(doc()) }))).error).toBeDefined();
    expect((await row(g.id)).version).toBe(1);
  });
});

/** r266 B-1: o "Sim" era sobre o texto de antes. Frase opcional que entra ou sai apaga a resposta daquele item; o resto só é avisado. */
describe("r266 B-1: resposta e texto", () => {
  const COM_FRASE = doc({ blocks: [{ type: "paragraph", text: "Texto do guia." }, { type: "paragraph", text: "Frase opcional." }] });
  const item = async (id: string, check: string) => (await G.getGuideForAdmin(admin, id)).doc.checks.find((c) => c.id === check)!;
  const sim = async (id: string, check: string, input?: unknown) => G.answerGuideCheck(admin, id, check, "sim", await version(id), input);

  it("a frase entra depois do Sim: a resposta daquele item é apagada e a publicação trava; o outro continua", async () => {
    const g = await seed({ checks: CHECKS });
    await sim(g.id, "P1"); await sim(g.id, "P2");
    await G.saveGuideDraft(admin, g.id, COM_FRASE, await version(g.id));
    expect(await item(g.id, "P1")).toMatchObject({ done: false });
    expect((await item(g.id, "P1")).answer).toBeUndefined();
    expect((await item(g.id, "P2")).answer).toBe("sim");
    await expect(G.publishGuide(admin, g.id, null, await version(g.id))).rejects.toThrow(/Confira antes de publicar: Podemos ensinar/);
    expect(await Store.listPublishedGuides()).toEqual([]);
  });

  it("a frase sai depois do Sim, ou entra junto com o Publicar: também apaga", async () => {
    const g = await seed({ checks: CHECKS, blocks: COM_FRASE.blocks });
    await sim(g.id, "P1"); await sim(g.id, "P2");
    await G.saveGuideDraft(admin, g.id, doc(), await version(g.id));
    expect((await item(g.id, "P1")).answer).toBeUndefined();
    await sim(g.id, "P1");
    await expect(G.publishGuide(admin, g.id, COM_FRASE, await version(g.id))).rejects.toThrow(/Confira antes de publicar/);
    expect((await row(g.id)).status).toBe("draft");
  });

  it("outra mudança de texto não apaga nenhuma resposta, e a resposta guarda a marca do texto respondido", async () => {
    const g = await seed({ checks: CHECKS });
    await sim(g.id, "P1"); await sim(g.id, "P2");
    const marca = (await item(g.id, "P2")).seen;
    expect(marca).toBe(M.textMark((await G.getGuideForAdmin(admin, g.id)).doc));
    await G.saveGuideDraft(admin, g.id, doc({ answer: "Outra resposta curta." }), await version(g.id));
    expect([(await item(g.id, "P1")).answer, (await item(g.id, "P2")).answer]).toEqual(["sim", "sim"]);
    expect(M.textMark((await G.getGuideForAdmin(admin, g.id)).doc)).not.toBe(marca);
  });

  it("responder com o texto da tela grava o texto e a resposta juntos (rascunho; a loja não muda)", async () => {
    const g = await seed({ checks: CHECKS });
    await sim(g.id, "P2");
    await sim(g.id, "P1", COM_FRASE);
    const d = (await G.getGuideForAdmin(admin, g.id)).doc;
    expect(M.hasSentence(d, "Frase opcional.")).toBe(true);
    expect(d.checks.map((c) => c.answer)).toEqual(["sim", "sim"]);
    expect(await Store.listPublishedGuides()).toEqual([]);
    await G.publishGuide(admin, g.id, COM_FRASE, await version(g.id));
    expect((await row(g.id)).status).toBe("published");
  });

  it("resposta com texto recusado (HTML) não grava nada", async () => {
    const g = await seed({ checks: CHECKS });
    await expect(sim(g.id, "P1", doc({ answer: "<b>x</b>" }))).rejects.toThrow(/HTML/);
    expect((await row(g.id)).version).toBe(1);
  });
});
