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
import { applyAnonymization, deleteSubjectFiles, resolveSubject, type CouponMark } from "./privacy-anonymize.service";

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
 * "exportada" (`exported_at`): a prontidão bloqueia enquanto houver lápide fora da lista de fora.
 */
export async function exportTombstones(o: { destination?: BackupDestination | null; saida?: string | null; now?: Date; client?: PrismaClient } = {}) {
  const now = o.now ?? new Date(); const client = o.client ?? db;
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
      await audit({ actorType: "system", action: "privacy.tombstones.exported", entityType: "privacy", entityId: null, after: { destination: o.destination.id, lapides: list.lapides.length } }, client);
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

export type ReapplyResult = { aplicadas: number; jaPresentes: number; semDados: number; arquivosApagados: number; arquivosAusentes: number };

/**
 * Reaplica a lista num banco restaurado (o `client` aponta para ELE) e apaga os arquivos listados da pasta restaurada (`filesDir`, a
 * mesma estrutura do pacote: `private/<chave>`). Idempotente: lápide que o banco já tem não roda de novo (os arquivos são conferidos sempre).
 */
export async function reapplyTombstones(client: PrismaClient, list: TombstoneList, o: { filesDir?: string | null; now?: Date; listSha256?: string } = {}): Promise<ReapplyResult> {
  const now = o.now ?? new Date();
  const res: ReapplyResult = { aplicadas: 0, jaPresentes: 0, semDados: 0, arquivosApagados: 0, arquivosAusentes: 0 };
  for (const e of list.lapides) {
    const marks: CouponMark[] = e.marcasCupom.map((m) => ({ id: m.id, couponId: m.cupom, subjectHash: m.marca, uses: m.usos, expiresAt: new Date(m.validaAte) }));
    const tomb = { id: e.id, subjectRef: null, createdAt: new Date(e.criadaEm), exportedAt: now, reappliedAt: now };
    const outcome = await client.$transaction(async (tx) => {
      if (await tx.privacyTombstone.findUnique({ where: { id: e.id }, select: { id: true } })) return "present" as const;
      const email = await realEmailOf(tx, e);
      const s = email ? await resolveSubject(tx, email, true) : null;
      if (!s) {
        await tx.privacyTombstone.create({ data: { id: e.id, customerId: e.cliente, anonEmail: e.emailAnonimizado, quoteIds: e.orcamentos, orderIds: e.pedidos, fileKeys: e.arquivos,
          createdAt: tomb.createdAt, exportedAt: now, reappliedAt: now } });
        const known = new Set((await tx.coupon.findMany({ where: { id: { in: marks.map((m) => m.couponId) } }, select: { id: true } })).map((c) => c.id));
        const keep = marks.filter((m) => known.has(m.couponId));
        if (keep.length) await tx.couponSubjectMark.createMany({ data: keep.map((m) => ({ ...m, tombstoneId: e.id })) });
        return "nodata" as const;
      }
      await applyAnonymization(tx, { subject: s, anonEmail: e.emailAnonimizado, now, tombstone: tomb, marks });
      return "applied" as const;
    }, { timeout: 120_000, maxWait: 60_000 });
    if (outcome === "present") res.jaPresentes++; else if (outcome === "nodata") res.semDados++; else res.aplicadas++;
    if (o.filesDir) for (const k of e.arquivos) {
      const full = path.join(o.filesDir, "private", ...k.split("/"));
      try { if (statSync(full).isFile()) { unlinkSync(full); res.arquivosApagados++; } } catch { res.arquivosAusentes++; }
    }
  }
  await client.privacyRestoreMark.updateMany({ where: { appliedAt: null }, data: { appliedAt: now, listSha256: o.listSha256 ?? null, listCount: list.lapides.length } });
  await audit({ actorType: "system", action: "privacy.tombstones.reapplied", entityType: "privacy", entityId: null,
    after: { lapides: list.lapides.length, aplicadas: res.aplicadas, jaPresentes: res.jaPresentes, semDados: res.semDados, arquivosApagados: res.arquivosApagados } }, client);
  return res;
}
