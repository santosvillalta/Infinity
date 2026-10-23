/**
 * LGPD, PR-L2 — a lápide sobrevive ao backup (docs/05-seguranca/R-08_LGPD_DIREITOS_DO_TITULAR.md §14.6):
 *  - LISTA DE FORA: todas as lápides (sem a referência do e-mail; com as marcas do cupom, que são HMAC) num objeto NOVO do destino do
 *    backup, `infinity-lapides/lapides-<data>-<aleatório>.json` — nunca por cima (regra A-1 do R-04). Um backup velho não tem as
 *    lápides mais novas: vale a lista mais nova;
 *  - REAPLICAR num banco restaurado (os dois restores): para cada lápide que o banco ainda não tem, o e-mail real é lido DO PRÓPRIO banco
 *    restaurado e a MESMA anonimização roda, sem pré-condições (o titular já foi atendido); os arquivos listados saem da pasta
 *    restaurada; a marca de restauração é fechada (a prontidão bloqueia enquanto ela estiver aberta).
 */
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { mkdtempSync, rmSync, statSync, unlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { z } from "zod";
import { db } from "@/lib/db";
import type { PrismaClient } from "@/generated/prisma/client";
import { audit } from "@/modules/audit/audit.service";
import { ANONYMIZED_EMAIL_RE, isAnonymizedEmail } from "@/lib/anonymized-email";
import type { BackupDestination } from "@/modules/backup/ports/backup-destination";
import { anonymizationBlockers, applyAnonymization, deleteSubjectFiles, resolveSubject, type CouponMark } from "./privacy-anonymize.service";

export const LIST_PREFIX = "infinity-lapides/";
/** A mesma regra das chaves do armazenamento privado (`local-private-storage.ts`): nada de "..", barra inicial ou nome estranho. */
const SAFE_KEY = /^[a-z0-9_-]+(\/[a-z0-9_-]+)*\.(jpg|png|webp|mp4|webm|pdf|xml)$/;
const uuid = z.string().regex(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/);

const entrySchema = z.object({
  id: uuid, criadaEm: z.string().datetime(), cliente: uuid.nullable(),
  emailAnonimizado: z.string().regex(ANONYMIZED_EMAIL_RE),
  orcamentos: z.array(uuid).max(10_000), pedidos: z.array(uuid).max(10_000), arquivos: z.array(z.string().regex(SAFE_KEY)).max(100_000),
  marcasCupom: z.array(z.object({ id: uuid, cupom: uuid, marca: z.string().regex(/^[0-9a-f]{64}$/), usos: z.number().int().positive(), validaAte: z.string().datetime() }).strict()).max(10_000),
}).strict();
const listSchema = z.object({ v: z.literal(1), kind: z.literal("infinity-privacy-tombstones"), geradoEm: z.string().datetime(), lapides: z.array(entrySchema).max(1_000_000) }).strict();
export type TombstoneList = z.infer<typeof listSchema>;

/** Lista recebida (arquivo baixado do destino): formato fechado, chaves de arquivo seguras. Qualquer desvio → recusa, nada muda. */
export function parseTombstoneList(text: string): TombstoneList | { error: string } {
  let raw: unknown;
  try { raw = JSON.parse(text); } catch { return { error: "não é um JSON válido" }; }
  const r = listSchema.safeParse(raw);
  return r.success ? r.data : { error: `formato inesperado (${r.error.issues[0]?.path.join(".") || "raiz"})` };
}

/** Todas as lápides do banco, no formato da lista de fora (sem a referência HMAC do e-mail, que só serve no próprio servidor). */
export async function tombstoneList(client: PrismaClient = db, now = new Date()): Promise<TombstoneList> {
  const rows = await client.privacyTombstone.findMany({ orderBy: { createdAt: "asc" }, include: { couponMarks: true } });
  return { v: 1, kind: "infinity-privacy-tombstones", geradoEm: now.toISOString(), lapides: rows.map((t) => ({
    id: t.id, criadaEm: t.createdAt.toISOString(), cliente: t.customerId, emailAnonimizado: t.anonEmail, orcamentos: t.quoteIds, pedidos: t.orderIds, arquivos: t.fileKeys,
    marcasCupom: t.couponMarks.map((m) => ({ id: m.id, cupom: m.couponId, marca: m.subjectHash, usos: m.uses, validaAte: m.expiresAt.toISOString() })) })) };
}

const stamp = (d: Date) => d.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}Z$/, "Z");
const md5 = (b: Buffer) => createHash("md5").update(b).digest();

/**
 * Grava a lista (todas as lápides) no destino do backup (objeto NOVO) e/ou numa cópia em `saida`. Só a gravação no DESTINO conta como
 * "exportada" (`exported_at`): a prontidão bloqueia enquanto houver lápide fora da lista de fora. B-M3 da revisão do #99: o nome e o
 * `geradoEm` levam a hora DESTA exportação (nunca a do início de um comando que esperou a confirmação), e a auditoria guarda contagem e SHA-256.
 */
export async function exportTombstones(o: { destination?: BackupDestination | null; saida?: string | null; client?: PrismaClient } = {}) {
  const client = o.client ?? db;
  const now = new Date();
  const list = await tombstoneList(client, now);
  const text = Buffer.from(JSON.stringify(list, null, 2) + "\n", "utf8");
  const name = `lapides-${stamp(now)}-${randomBytes(4).toString("hex")}.json`;
  const out: { count: number; key?: string; file?: string } = { count: list.lapides.length };
  if (o.destination) {
    const dir = mkdtempSync(path.join(tmpdir(), "infinity-lapides-"));
    try {
      const tmp = path.join(dir, name); writeFileSync(tmp, text, { mode: 0o600 });
      const key = `${LIST_PREFIX}${name}`;
      await o.destination.put(key, tmp, { bytes: text.length, md5: md5(text) });
      await client.privacyTombstone.updateMany({ where: { id: { in: list.lapides.map((l) => l.id) }, exportedAt: null }, data: { exportedAt: now } });
      await audit({ actorType: "system", action: "privacy.tombstones.exported", entityType: "privacy", entityId: null,
        after: { destination: o.destination.id, lapides: list.lapides.length, sha256: createHash("sha256").update(text).digest("hex"), objeto: name } }, client);
      out.key = key;
    } finally { rmSync(dir, { recursive: true, force: true }); }
  }
  if (o.saida) { const file = path.join(o.saida, name); writeFileSync(file, text, { flag: "wx", mode: 0o600 }); out.file = file; }
  return out;
}

/** Nova tentativa de apagar os arquivos que ficaram pendentes (o armazenamento falhou na hora). */
export async function retryPendingFiles(client: PrismaClient = db) {
  let left = 0;
  for (const t of await client.privacyTombstone.findMany({ where: { NOT: { filesPending: { isEmpty: true } } }, select: { id: true, filesPending: true } })) {
    const still = await deleteSubjectFiles(t.filesPending);
    await client.privacyTombstone.update({ where: { id: t.id }, data: { filesPending: still } });
    left += still.length;
  }
  return left;
}

/** Os dois restores gravam a marca no banco NOVO: aberta, a prontidão bloqueia até o `ops:privacy-reapply`. */
export async function openRestoreMark(client: PrismaClient, source: "backup-restore" | "restore.sh" | "manual") {
  await client.privacyRestoreMark.create({ data: { id: randomUUID(), source } });
}
export const hasOpenRestoreMark = async (client: PrismaClient) => (await client.privacyRestoreMark.count({ where: { appliedAt: null } })) > 0;
export const hasPrivacyTables = async (client: PrismaClient) =>
  !!(await client.$queryRaw<{ ok: boolean }[]>`SELECT to_regclass('public.privacy_restore_marks') IS NOT NULL AS ok`)[0]?.ok;

/** O e-mail REAL do titular, lido do próprio banco restaurado (cadastro pelo id; senão orçamentos; senão a foto dos pedidos). */
async function realEmailOf(tx: Parameters<Parameters<PrismaClient["$transaction"]>[0]>[0], e: TombstoneList["lapides"][number]) {
  const live = (x: string | null | undefined) => (x && !isAnonymizedEmail(x) ? x.trim().toLowerCase() : null);
  if (e.cliente) { const c = await tx.customer.findUnique({ where: { id: e.cliente }, select: { email: true } }); if (live(c?.email)) return live(c?.email); }
  for (const q of await tx.quote.findMany({ where: { id: { in: e.orcamentos } }, select: { email: true } })) if (live(q.email)) return live(q.email);
  for (const o of await tx.order.findMany({ where: { id: { in: e.pedidos } }, select: { customerSnapshot: true } })) {
    const m = live((o.customerSnapshot as { email?: string } | null)?.email); if (m) return m;
  }
  return null;
}

/**
 * B-M3 da revisão do #99: a lista é MAIS VELHA que o banco restaurado? (falta nela uma lápide que o banco já tinha exportado, ou a última
 * exportação registrada no banco tinha mais lápides). Uma lista velha traria de volta quem foi anonimizado — recusa.
 */
export async function staleListReason(client: PrismaClient, list: TombstoneList): Promise<string | null> {
  const inList = new Set(list.lapides.map((l) => l.id));
  const missing = (await client.privacyTombstone.findMany({ where: { exportedAt: { not: null } }, select: { id: true } })).filter((t) => !inList.has(t.id)).length;
  if (missing) return `a lista é mais velha que o banco restaurado: faltam nela ${missing} lápide(s) que ele já tinha exportado — use a lista MAIS NOVA do destino`;
  const last = await client.auditLog.findFirst({ where: { action: "privacy.tombstones.exported" }, orderBy: { createdAt: "desc" }, select: { after: true } });
  const n = Number((last?.after as { lapides?: unknown } | null)?.lapides ?? 0);
  if (Number.isFinite(n) && n > list.lapides.length)
    return `a lista tem ${list.lapides.length} lápide(s), mas a última exportação registrada no banco restaurado tinha ${n}: ela é mais velha — use a lista MAIS NOVA do destino`;
  return null;
}

export type ReapplyResult = { aplicadas: number; jaPresentes: number; semDados: number; arquivosApagados: number; arquivosAusentes: number;
  /** B-M2: arquivos que NÃO deu para apagar da pasta restaurada (erro ≠ "não existe") — a marca fica aberta */
  arquivosComErro: string[];
  /** MÉDIA-1 da conferência do delta: lápides com arquivos em que NENHUM estava na pasta — pasta errada? A marca fica aberta (salvo `confirmAbsent`) */
  semArquivosNaPasta: number;
  /** marcas de cupom da lista com o mesmo id e dados diferentes dos do banco (não entram; aparecem) */
  marcasDivergentes: number;
  /** B-M3: lista recusada (mais velha que o banco, ou titular com pendência num banco vivo) — nada foi reaplicado e a marca fica aberta */
  recusada: string | null };
const union = (a: string[], b: string[]) => [...new Set([...a, ...b])];
const sameMark = (a: CouponMark, b: CouponMark) => a.couponId === b.couponId && a.subjectHash === b.subjectHash && a.uses === b.uses && a.expiresAt.getTime() === b.expiresAt.getTime();

/**
 * MÉDIA-1 da conferência do delta do #99: a pasta dos arquivos restaurados tem de CONTER `private/` (a mesma estrutura do pacote) quando
 * alguma lápide da lista tem arquivo — a pasta de cima, ou a raiz privada do servidor, dariam "ausente" em tudo e fechariam a marca.
 */
export function folderProblem(filesDir: string, list: TombstoneList): string | null {
  if (!list.lapides.some((l) => l.arquivos.length)) return null;
  try { if (statSync(path.join(filesDir, "private")).isDirectory()) return null; } catch { /* não existe */ }
  return "a pasta não contém private/ — passe a pasta que CONTÉM private/ (a mesma que a restauração criou), não a de cima nem a raiz privada do servidor";
}

/**
 * `--marcar-restaurado` (marca `manual`: um banco que não veio pelos dois restores, ou o caminho de volta do rollback): antes de aplicar
 * qualquer lápide, as PRÉ-CONDIÇÕES de cada titular que ainda tem dado no banco (baixa 3 da conferência do delta do #99) — uma lista plantada
 * num banco vivo não anonimiza quem tem pedido, cobrança ou conversa em aberto.
 */
async function pendingInLiveDb(client: PrismaClient, list: TombstoneList, now: Date): Promise<string | null> {
  const out: string[] = [];
  for (const e of list.lapides) {
    if (await client.privacyTombstone.findUnique({ where: { id: e.id }, select: { id: true } })) continue;
    const email = await realEmailOf(client as unknown as Parameters<typeof realEmailOf>[0], e);
    const s = email ? await resolveSubject(client, email, false) : null;
    if (!s) continue;
    for (const r of await anonymizationBlockers(client, s, now)) out.push(r);
  }
  return out.length ? `há titular da lista com pendência neste banco (${[...new Set(out)].slice(0, 10).join("; ")}) — confira a lista; se ela for a certa, resolva as pendências antes` : null;
}

/**
 * Reaplica a lista num banco restaurado (o `client` aponta para ELE) e apaga os arquivos da lápide da pasta restaurada (`filesDir`, que
 * CONTÉM `private/<chave>`). Idempotente. Revisão do #99 e conferência do delta:
 *  - B-M1: a lápide gravada é a UNIÃO (lista ∪ banco restaurado) — nunca fica mais pobre que a lista; todas as marcas de cupom da lista entram;
 *  - B-M2: só `ENOENT` é "ausente"; qualquer outro erro deixa o arquivo pendente e a marca ABERTA; sem `filesDir`, tudo fica pendente;
 *  - MÉDIA-1: lápide com arquivos em que NENHUM estava na pasta → pendentes e marca aberta, salvo `confirmAbsent` (backup anterior às fotos);
 *  - B-M3: lista mais velha que o banco → recusada antes de qualquer mudança; com `checkPending` (marca manual), titular com pendência também.
 */
export async function reapplyTombstones(client: PrismaClient, list: TombstoneList,
  o: { filesDir?: string | null; now?: Date; listSha256?: string; removeFile?: (p: string) => void; confirmAbsent?: boolean; checkPending?: boolean;
    /** a pasta é a que a própria restauração acabou de criar (`ops:backup-restore`): não precisa da conferência de `private/` */
    folderTrusted?: boolean } = {}): Promise<ReapplyResult> {
  const now = o.now ?? new Date();
  const res: ReapplyResult = { aplicadas: 0, jaPresentes: 0, semDados: 0, arquivosApagados: 0, arquivosAusentes: 0, arquivosComErro: [], semArquivosNaPasta: 0, marcasDivergentes: 0, recusada: null };
  res.recusada = (await staleListReason(client, list)) ?? (o.filesDir && !o.folderTrusted ? folderProblem(o.filesDir, list) : null) ?? (o.checkPending ? await pendingInLiveDb(client, list, now) : null);
  if (res.recusada) return res;
  const remove = o.removeFile ?? unlinkSync;
  for (const e of list.lapides) {
    const marks: CouponMark[] = e.marcasCupom.map((m) => ({ id: m.id, couponId: m.cupom, subjectHash: m.marca, uses: m.usos, expiresAt: new Date(m.validaAte) }));
    const tomb = { id: e.id, subjectRef: null, createdAt: new Date(e.criadaEm), exportedAt: now, reappliedAt: now };
    const fromList = { orderIds: e.pedidos, quoteIds: e.orcamentos, fileKeys: e.arquivos };
    const outcome = await client.$transaction(async (tx) => {
      const present = await tx.privacyTombstone.findUnique({ where: { id: e.id }, select: { fileKeys: true, filesPending: true, quoteIds: true, orderIds: true } });
      if (present) {   // B-M1: o banco já tinha a lápide — recebe o que a lista sabe a mais
        const extra = e.arquivos.filter((k) => !present.fileKeys.includes(k));
        await tx.privacyTombstone.update({ where: { id: e.id }, data: { fileKeys: union(present.fileKeys, extra), filesPending: union(present.filesPending, extra),
          quoteIds: union(present.quoteIds, e.orcamentos), orderIds: union(present.orderIds, e.pedidos) } });
        const existing = new Map((await tx.couponSubjectMark.findMany({ where: { id: { in: marks.map((m) => m.id) } } })).map((m) => [m.id, m]));
        const divergent = marks.filter((m) => existing.has(m.id) && !sameMark(m, existing.get(m.id)!)).length;
        const fresh = marks.filter((m) => !existing.has(m.id));
        if (fresh.length) await tx.couponSubjectMark.createMany({ data: fresh.map((m) => ({ ...m, tombstoneId: e.id })) });
        return { kind: "present" as const, divergent };
      }
      const email = await realEmailOf(tx, e);
      const s = email ? await resolveSubject(tx, email, true) : null;
      if (!s) {
        await tx.privacyTombstone.create({ data: { id: e.id, customerId: e.cliente, anonEmail: e.emailAnonimizado, quoteIds: e.orcamentos, orderIds: e.pedidos,
          fileKeys: e.arquivos, filesPending: e.arquivos, createdAt: tomb.createdAt, exportedAt: now, reappliedAt: now } });
        if (marks.length) await tx.couponSubjectMark.createMany({ data: marks.map((m) => ({ ...m, tombstoneId: e.id })) });
        return { kind: "nodata" as const, divergent: 0 };
      }
      await applyAnonymization(tx, { subject: s, anonEmail: e.emailAnonimizado, now, tombstone: tomb, marks, fromList });
      return { kind: "applied" as const, divergent: 0 };
    }, { timeout: 120_000, maxWait: 60_000 });
    res.marcasDivergentes += outcome.divergent;
    if (outcome.kind === "present") res.jaPresentes++; else if (outcome.kind === "nodata") res.semDados++; else res.aplicadas++;
    if (!o.filesDir) continue;   // sem a pasta: os arquivos ficam PENDENTES na lápide (o servidor tenta apagar)
    const t = await client.privacyTombstone.findUniqueOrThrow({ where: { id: e.id }, select: { fileKeys: true, filesPending: true } });
    const failed: string[] = []; let deleted = 0; let absent = 0; let pendingFound = 0;
    for (const k of t.fileKeys) {
      const full = path.join(o.filesDir, "private", ...k.split("/"));
      try { remove(full); deleted++; if (t.filesPending.includes(k)) pendingFound++; }
      catch (err) { if ((err as NodeJS.ErrnoException).code === "ENOENT") absent++; else failed.push(k); }
    }
    res.arquivosApagados += deleted; res.arquivosAusentes += absent; res.arquivosComErro.push(...failed);
    // MÉDIA-1: dos arquivos que ESPERÁVAMOS achar (os pendentes), nenhum estava na pasta — pasta errada? Ficam pendentes e a marca aberta. Os
    // já confirmados apagados numa rodada anterior (fora da lista de pendentes) não contam: repetir a reaplicação não acusa nada
    const noneHere = t.filesPending.length > 0 && pendingFound === 0 && failed.length === 0 && !o.confirmAbsent;
    if (noneHere) res.semArquivosNaPasta++;
    await client.privacyTombstone.update({ where: { id: e.id }, data: { filesPending: noneHere ? t.filesPending : failed } });
  }
  const close = !res.arquivosComErro.length && !res.semArquivosNaPasta;
  if (close) await client.privacyRestoreMark.updateMany({ where: { appliedAt: null }, data: { appliedAt: now, listSha256: o.listSha256 ?? null, listCount: list.lapides.length } });
  await audit({ actorType: "system", action: "privacy.tombstones.reapplied", entityType: "privacy", entityId: null,
    after: { lapides: list.lapides.length, aplicadas: res.aplicadas, jaPresentes: res.jaPresentes, semDados: res.semDados, arquivosApagados: res.arquivosApagados,
      arquivosComErro: res.arquivosComErro.length, semArquivosNaPasta: res.semArquivosNaPasta, marcasDivergentes: res.marcasDivergentes, marcaFechada: close } }, client);
  return res;
}

/** O que dizer ao técnico depois de reaplicar (o mesmo texto no `ops:privacy-reapply` e no `ops:backup-restore`). */
export function describeReapply(r: ReapplyResult, withFolder: boolean): { ok: boolean; lines: string[] } {
  if (r.recusada) return { ok: false, lines: [`RECUSADO: ${r.recusada}. Nada foi reaplicado; o banco continua MARCADO e a prontidão bloqueada. NÃO aponte o app.`] };
  const lines = [`Reaplicado: ${r.aplicadas} titular(es) anonimizado(s) de novo · ${r.jaPresentes} já estavam no banco · ${r.semDados} sem dados neste backup · `
    + `${r.arquivosApagados} arquivo(s) apagado(s) da pasta · ${r.arquivosAusentes} já não estavam lá.`];
  if (!withFolder) lines.push("Sem pasta: os arquivos das lápides ficaram PENDENTES — quando o app usar os arquivos restaurados, rode `pnpm ops:privacy-tombstones --exportar` (tenta apagar).");
  if (r.marcasDivergentes) lines.push(`ATENÇÃO: ${r.marcasDivergentes} marca(s) de cupom da lista têm o mesmo id e dados diferentes dos do banco; ficaram as do banco. Confira a lista.`);
  let ok = true;
  if (r.arquivosComErro.length) {
    lines.push(`ERRO: não deu para apagar ${r.arquivosComErro.length} arquivo(s) da pasta restaurada (arquivo preso? antivírus?). O banco continua MARCADO e a prontidão bloqueada: libere e rode de novo. NÃO aponte o app.`);
    ok = false;
  }
  if (r.semArquivosNaPasta) {
    lines.push(`ERRO: em ${r.semArquivosNaPasta} lápide(s), nenhum dos arquivos está nesta pasta — é a pasta certa (a que CONTÉM private/)? Os arquivos ficaram PENDENTES e o banco continua MARCADO. Se o backup é anterior às fotos, rode de novo com --confirmo-ausentes (no restore.sh, CONFIRMO_AUSENTES=1).`);
    lines.push(`(nenhum dos ${r.arquivosAusentes} arquivo(s) esperados foi encontrado nas lápides afetadas)`);
    ok = false;
  }
  return { ok, lines };
}

/**
 * Fim de uma restauração (os dois restores; baixa B-B1 da revisão do #99): sem as tabelas da LGPD, ERRO (a marca é obrigatória); grava a marca
 * de restauração e, com a lista, reaplica. `code` ≠ 0 = o banco NÃO pode ir ao ar ainda. No `ops:backup-restore` a pasta é a que a própria
 * restauração acabou de criar (com os arquivos do pacote): os ausentes são do backup, confirmados (`confirmAbsent`).
 */
export async function finishRestore(client: PrismaClient, o: { source: "backup-restore" | "restore.sh"; list: TombstoneList | null; filesDir: string | null; listSha256?: string;
  removeFile?: (p: string) => void; confirmAbsent?: boolean }) {
  if (!(await hasPrivacyTables(client)))
    return { code: 1, lines: ["ERRO: o banco restaurado não tem as tabelas da LGPD (backup anterior à migration 20261028200000, ou a restauração não terminou). Rode as migrations nele (DATABASE_URL=<banco restaurado> pnpm db:migrate) e depois `TARGET_DATABASE_URL=<banco restaurado> pnpm ops:privacy-reapply --lista <lista de fora mais nova> --pasta <pasta que contém private/> --marcar-restaurado`. NÃO aponte o app antes disso."] };
  await openRestoreMark(client, o.source);
  if (!o.list) return { code: 0, lines: ["ATENÇÃO (sem a lista): o banco ficou MARCADO e a prontidão bloqueia até `TARGET_DATABASE_URL=<banco> pnpm ops:privacy-reapply --lista <lista de fora mais nova> --pasta <pasta que contém private/>`. NÃO aponte o app antes disso."] };
  const d = describeReapply(await reapplyTombstones(client, o.list, { filesDir: o.filesDir, listSha256: o.listSha256, removeFile: o.removeFile, confirmAbsent: o.confirmAbsent, folderTrusted: o.confirmAbsent }), !!o.filesDir);
  // baixa 3 da conferência do delta 2 do #99: pacote sem `private/` (backup sem anexos) e lista com arquivos — dizer, não fechar calado
  if (o.filesDir && folderProblem(o.filesDir, o.list)) d.lines.push("ATENÇÃO: este backup não trouxe a pasta private/ (sem anexos), e a lista tem arquivos: nada foi apagado da pasta nova porque nada foi restaurado lá. Confira se o backup é mesmo sem anexos.");
  return { code: d.ok ? 0 : 1, lines: d.lines };
}
