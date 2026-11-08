/**
 * TIPOS DE SERVIÇO dos Trabalhos — editáveis no painel (TRABALHOS_E_MANUTENCAO.md §12; pedido do dono, 06/11: "deixa eu poder escrever
 * novos tipos ou modificar os existentes por nome"). Tabela `portfolio_kinds` (migration 20261106120000_portfolio_kinds).
 *  - `portfolio.write` checada AQUI em toda escrita (a mesma de editar Trabalhos; só o Administrador tem) e auditoria em todas;
 *  - `code` nasce do nome e NUNCA muda (endereço do filtro `/trabalhos?tipo=` e chave gravada nos trabalhos — links e SEO não quebram);
 *    o dono muda só o NOME, a opção "É manutenção", a ordem e se está ativo;
 *  - nome obrigatório, até 40 caracteres, texto puro (sem `<`, `>` nem caracteres de controle) e ÚNICO sem diferenciar maiúsculas
 *    (o índice do banco é a 2ª barreira — corrida entre duas abas vira a mesma mensagem);
 *  - tipo EM USO não sai (pede para mudar o tipo dos trabalhos antes — a FK RESTRICT é a 2ª barreira); sempre fica ao menos um tipo ATIVO;
 *    o tipo PADRÃO da coluna (`PORTFOLIO_DEFAULT_KIND`, "Reparo") nunca sai — só renomear ou desativar (r220 B-4).
 * Leitura sem permissão (`listKinds`) só devolve nome/código/opções — é o que a loja e os filtros mostram.
 */
import { randomInt } from "node:crypto";
import { z } from "zod";
import { db } from "@/lib/db";
import { ConflictError, NotFoundError, ValidationError } from "@/lib/errors";
import { slugify } from "@/lib/slug";
import { audit } from "@/modules/audit/audit.service";
import { requirePermission, type SessionUser } from "@/modules/auth/rbac";
import { PORTFOLIO_DEFAULT_KIND, PORTFOLIO_KIND_CODE_RE, portfolioKindLimits as K, type PortfolioKindView } from "@config/portfolio";

type Tx = Parameters<Parameters<typeof db.$transaction>[0]>[0];
const PERM = "portfolio.write" as const;
const SELECT = { code: true, name: true, maintenance: true, active: true } as const;
const ORDER = [{ sortOrder: "asc" as const }, { createdAt: "asc" as const }, { code: "asc" as const }];

const nameSchema = z.string({ message: "Nome: escreva o nome do tipo." }).transform((s) => s.replace(/\s+/g, " ").trim())
  .pipe(z.string().min(1, "Nome: escreva o nome do tipo.").max(K.nameMax, `Nome: use até ${K.nameMax} caracteres.`)
    .refine((s) => !/[<>\u0000-\u001f\u007f]/.test(s), "Nome: use só letras, números e pontuação simples (sem < ou >)."));
type KindInput = { name: string; maintenance: boolean };
const kindInput = z.object({ name: nameSchema, maintenance: z.unknown().transform((v): boolean => v === true || v === "on" || v === "true") });
const codeOf = (raw: unknown) => { if (typeof raw !== "string" || raw.length > K.codeMax || !PORTFOLIO_KIND_CODE_RE.test(raw)) throw new NotFoundError("Tipo"); return raw; };
function parse<T>(schema: z.ZodType<T>, input: unknown): T {
  const r = schema.safeParse(input);
  if (r.success) return r.data;
  const i = r.error.issues[0];
  throw new ValidationError(i?.message ?? "Valor inválido.", String(i?.path?.[0] ?? "name"));
}
/** uma fila só para mudanças nos tipos (raras): nome duplicado, ordem e "último ativo" sem corrida */
const lock = (tx: Tx) => tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('portfolio.kinds'))`;
const DUP = (name: string) => new ConflictError(`Já existe um tipo chamado “${name}”. Escolha outro nome.`, "name");
const isUnique = (e: unknown) => (e as { code?: string })?.code === "P2002" || /portfolio_kinds_name_ci_key/.test(String((e as Error)?.message));
async function sameName(tx: Tx, name: string, except?: string) {
  const r = await tx.$queryRaw<{ code: string }[]>`SELECT code FROM portfolio_kinds WHERE lower(btrim(name)) = lower(btrim(${name}))`;
  return r.some((x) => x.code !== except);
}

// ---------------------------------------------------------------- leitura
/** Todos os tipos, na ordem do painel (ativos e desativados). Sem permissão: só o que a loja/telas mostram. */
export async function listKinds(): Promise<(PortfolioKindView & { sortOrder: number })[]> {
  return db.portfolioKind.findMany({ orderBy: ORDER, select: { ...SELECT, sortOrder: true } });
}
/** Mapa código → tipo (para o rótulo do selo e os textos do card). */
export async function kindsByCode(): Promise<Map<string, PortfolioKindView>> {
  return new Map((await listKinds()).map((k) => [k.code, k]));
}

export type AdminKindRow = Awaited<ReturnType<typeof listKindsForAdmin>>[number];
/** Painel: tipos com quantos trabalhos usam cada um (e quantos publicados). */
export async function listKindsForAdmin(user: SessionUser) {
  requirePermission(user, PERM);
  const [kinds, counts] = await Promise.all([
    db.portfolioKind.findMany({ orderBy: ORDER, select: { ...SELECT, sortOrder: true } }),
    db.portfolioCase.groupBy({ by: ["kind", "status"], _count: { _all: true } }),
  ]);
  return kinds.map((k) => {
    const mine = counts.filter((c) => c.kind === k.code);
    return { ...k, cases: mine.reduce((n, c) => n + c._count._all, 0), published: mine.filter((c) => c.status === "published").reduce((n, c) => n + c._count._all, 0) };
  });
}

// ---------------------------------------------------------------- escrita
export async function createKind(user: SessionUser, input: unknown) {
  requirePermission(user, PERM);
  const data: KindInput = parse(kindInput, input) as KindInput;
  try {
    return await db.$transaction(async (tx) => {
      await lock(tx);
      if ((await tx.portfolioKind.count()) >= K.maxKinds) throw new ValidationError(`Dá para ter até ${K.maxKinds} tipos. Exclua ou reaproveite um que não usa mais.`, "name");
      if (await sameName(tx, data.name)) throw DUP(data.name);
      const base = (slugify(data.name).slice(0, K.codeMax - 7).replace(/-+$/, "")) || "tipo";
      let code = base;
      for (let i = 0; await tx.portfolioKind.findUnique({ where: { code }, select: { code: true } }); i++) {
        const abc = "abcdefghijklmnopqrstuvwxyz0123456789";
        code = `${base}-${Array.from({ length: 4 }, () => abc[randomInt(abc.length)]).join("")}`;
        if (i > 20) throw new ConflictError("Não foi possível criar o tipo agora. Tente de novo.");
      }
      const last = await tx.portfolioKind.aggregate({ _max: { sortOrder: true } });
      const row = await tx.portfolioKind.create({ data: { code, name: data.name, maintenance: data.maintenance, sortOrder: (last._max.sortOrder ?? -1) + 1 }, select: SELECT });
      await audit({ actorType: "user", actorId: user.id, action: "portfolio.kind.create", entityType: "portfolio_kind", entityId: code, after: data }, tx);
      return row;
    });
  } catch (e) { if (isUnique(e)) throw DUP(data.name); throw e; }
}

/** Muda o NOME e/ou a opção "É manutenção". O código (endereço) não muda. */
export async function updateKind(user: SessionUser, rawCode: unknown, input: unknown) {
  requirePermission(user, PERM);
  const code = codeOf(rawCode);
  const data: KindInput = parse(kindInput, input) as KindInput;
  try {
    await db.$transaction(async (tx) => {
      await lock(tx);
      const before = await tx.portfolioKind.findUnique({ where: { code }, select: { name: true, maintenance: true } });
      if (!before) throw new NotFoundError("Tipo");
      if (await sameName(tx, data.name, code)) throw DUP(data.name);
      await tx.portfolioKind.update({ where: { code }, data });
      await audit({ actorType: "user", actorId: user.id, action: "portfolio.kind.update", entityType: "portfolio_kind", entityId: code, before, after: data }, tx);
    });
  } catch (e) { if (isUnique(e)) throw DUP(data.name); throw e; }
}

/** Desativar: some dos cadastros NOVOS e dos filtros da loja; os trabalhos dele continuam como estão. Sempre fica ao menos um ativo. */
export async function setKindActive(user: SessionUser, rawCode: unknown, active: boolean) {
  requirePermission(user, PERM);
  const code = codeOf(rawCode);
  return db.$transaction(async (tx) => {
    await lock(tx);
    const k = await tx.portfolioKind.findUnique({ where: { code }, select: { active: true } });
    if (!k) throw new NotFoundError("Tipo");
    if (k.active === active) return { changed: false };
    if (!active && (await tx.portfolioKind.count({ where: { active: true } })) <= 1)
      throw new ValidationError("Este é o único tipo ativo. Ative ou crie outro antes de desativar este.", "kind");
    await tx.portfolioKind.update({ where: { code }, data: { active } });
    await audit({ actorType: "user", actorId: user.id, action: active ? "portfolio.kind.activate" : "portfolio.kind.deactivate", entityType: "portfolio_kind", entityId: code }, tx);
    return { changed: true };
  });
}

export async function moveKind(user: SessionUser, rawCode: unknown, direction: "up" | "down") {
  requirePermission(user, PERM);
  const code = codeOf(rawCode);
  await db.$transaction(async (tx) => {
    await lock(tx);
    const all = await tx.portfolioKind.findMany({ orderBy: ORDER, select: { code: true, sortOrder: true } });
    const i = all.findIndex((k) => k.code === code); if (i < 0) throw new NotFoundError("Tipo");
    const j = direction === "up" ? i - 1 : i + 1;
    if (j < 0 || j >= all.length) return;
    [all[i], all[j]] = [all[j], all[i]];
    for (const [n, k] of all.entries()) if (k.sortOrder !== n) await tx.portfolioKind.update({ where: { code: k.code }, data: { sortOrder: n } });
    await audit({ actorType: "user", actorId: user.id, action: "portfolio.kind.reorder", entityType: "portfolio_kind", entityId: code, after: { direction, position: j + 1 } }, tx);
  });
}

/** Excluir: só tipo SEM nenhum trabalho (nem rascunho). Em uso = pede para mudar o tipo dos trabalhos antes (a FK é a 2ª barreira). */
export async function deleteKind(user: SessionUser, rawCode: unknown) {
  requirePermission(user, PERM);
  const code = codeOf(rawCode);
  await db.$transaction(async (tx) => {
    await lock(tx);
    const k = await tx.portfolioKind.findUnique({ where: { code }, select: { name: true, active: true, maintenance: true } });
    if (!k) throw new NotFoundError("Tipo");
    if (code === PORTFOLIO_DEFAULT_KIND) throw new ValidationError(`“${k.name}” é o tipo padrão do sistema: dá para renomear ou desativar, mas não excluir.`, "kind");
    const used = await tx.portfolioCase.count({ where: { kind: code } });
    if (used > 0) throw new ValidationError(`“${k.name}” está em ${used} ${used === 1 ? "trabalho" : "trabalhos"}. Mude o tipo ${used === 1 ? "dele" : "deles"} antes de excluir — ou só desative.`, "kind");
    if (k.active && (await tx.portfolioKind.count({ where: { active: true } })) <= 1)
      throw new ValidationError("Este é o único tipo ativo. Crie ou ative outro antes de excluir este.", "kind");
    await tx.portfolioKind.delete({ where: { code } });
    await audit({ actorType: "user", actorId: user.id, action: "portfolio.kind.delete", entityType: "portfolio_kind", entityId: code, before: k }, tx);
  });
}

/** Cadastro/edição de trabalho: o tipo precisa existir; para trabalho NOVO (ou troca de tipo) precisa estar ATIVO. */
export async function assertCaseKind(tx: Tx, code: string, current?: string) {
  const k = PORTFOLIO_KIND_CODE_RE.test(code) ? await tx.portfolioKind.findUnique({ where: { code }, select: { active: true } }) : null;
  if (!k || (!k.active && code !== current)) throw new ValidationError("Tipo de serviço: escolha um dos tipos da lista.", "kind");
}
