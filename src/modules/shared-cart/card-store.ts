/**
 * R-232 — a imagem PRONTA de cada link. O dono vê na prévia o mesmo registro que o WhatsApp recebe, também depois de reiniciar a loja.
 * Uma montagem por link de cada vez, poucas ao mesmo tempo, com prazo, teto de tamanho. Apagada quando o link vence ou é desligado.
 */
import { createHash } from "node:crypto";
import sharp from "sharp";
import { sharedCartConfig } from "@config/shared-cart";
import { db } from "@/lib/db";
import { CARD_LAYOUT, renderNamesCard, renderPhotoCard, reserveCard, type CardItem, type CardKind } from "./share-card";

/** `timeoutMs`: quanto quem pediu espera; `deadlineMs`: quanto a montagem pode ocupar uma vaga antes de desistir. */
export const cardTiming = { timeoutMs: 8_000, deadlineMs: 30_000 };
const MAX_AT_ONCE = 2;

export type Card = { data: Buffer; version: string; kind: CardKind };
const versionOf = (data: Buffer) => CARD_LAYOUT + createHash("sha256").update(data).digest("hex").slice(0, 12);

let running = 0;
const queue: (() => void)[] = [];
async function limited<T>(fn: () => Promise<T>): Promise<T> {
  if (running >= MAX_AT_ONCE) await new Promise<void>((go) => queue.push(go));
  running++;
  try { return await fn(); } finally { running--; queue.shift()?.(); }
}

/** Acima do teto, comprime mais; ainda acima, vale como falha e entra a reserva seguinte. */
async function capped(data: Buffer) {
  if (data.length <= sharedCartConfig.maxImageBytes) return data;
  const small = await sharp(data).jpeg({ quality: 55, mozjpeg: true }).toBuffer();
  if (small.length > sharedCartConfig.maxImageBytes) throw new RangeError("imagem acima do teto");
  return small;
}

/** A montagem que passa do prazo desiste (fica a imagem fixa) e libera a vaga. */
async function withDeadline(items: CardItem[]): Promise<{ data: Buffer; kind: CardKind }> {
  let timer: NodeJS.Timeout | undefined;
  const late = new Promise<"late">((r) => { timer = setTimeout(() => r("late"), cardTiming.deadlineMs); });
  const made = await Promise.race([build(items), late]);
  clearTimeout(timer);
  return made === "late" ? { data: await reserveCard(), kind: "loja" } : made;
}

/** com fotos → só nomes → a imagem fixa da loja */
async function build(items: CardItem[]): Promise<{ data: Buffer; kind: CardKind }> {
  const warn = (step: string, e: unknown) => console.error(`imagem do link: ${step} falhou`, e instanceof Error ? e.name : "erro");
  try { const data = await renderPhotoCard(items); if (data) return { data: await capped(data), kind: "fotos" }; } catch (e) { warn("fotos", e); }
  try { return { data: await capped(await renderNamesCard(items)), kind: "nomes" }; } catch (e) { warn("nomes", e); }
  return { data: await reserveCard(), kind: "loja" };
}

/** A guardada no desenho atual. A de um desenho anterior conta como inexistente: é refeita na próxima visita, com endereço novo. */
export async function storedCard(sharedCartId: string): Promise<Card | null> {
  const c = await db.sharedCartCard.findFirst({ where: { sharedCartId, version: { startsWith: CARD_LAYOUT } } });
  return c ? { data: Buffer.from(c.data), version: c.version, kind: c.kind as CardKind } : null;
}
export const storedCardVersion = async (sharedCartId: string) =>
  (await db.sharedCartCard.findFirst({ where: { sharedCartId, version: { startsWith: CARD_LAYOUT } }, select: { version: true } }))?.version ?? null;

const inflight = new Map<string, Promise<Card>>();
function make(sharedCartId: string, items: CardItem[]): Promise<Card> {
  let pending = inflight.get(sharedCartId);
  if (!pending) {
    pending = limited(async () => {
      const made = await withDeadline(items);
      const card = { ...made, version: versionOf(made.data) };
      const row = { data: new Uint8Array(card.data), version: card.version, kind: card.kind };
      // só o link que ainda vale guarda imagem
      const alive = await db.sharedCart.count({ where: { id: sharedCartId, disabledAt: null, expiresAt: { gt: new Date() } } });
      if (alive) await db.sharedCartCard.upsert({ where: { sharedCartId }, create: { sharedCartId, ...row }, update: row });
      return card;
    }).finally(() => inflight.delete(sharedCartId));
    inflight.set(sharedCartId, pending);
  }
  return pending;
}

/**
 * A imagem guardada; sem ela, monta e guarda. `again` = "Montar imagem de novo". Demorou demais ou não deu: entrega a imagem fixa SEM
 * guardar (ela nunca fica no lugar da certa); a montagem que demorou termina e guarda sozinha.
 */
export async function ensureCard(sharedCartId: string, items: CardItem[], o: { again?: boolean } = {}): Promise<Card> {
  if (!o.again) { const stored = await storedCard(sharedCartId); if (stored) return stored; }
  const pending = make(sharedCartId, items);
  let timer: NodeJS.Timeout | undefined;
  const late = new Promise<null>((r) => { timer = setTimeout(() => r(null), cardTiming.timeoutMs); });
  const card = await Promise.race([pending.catch(() => null), late]);
  clearTimeout(timer);
  if (card) return card;
  const data = await reserveCard();
  return { data, version: versionOf(data), kind: "loja" };
}

/** Apaga as imagens de links vencidos ou desligados. */
export async function purgeSharedCartCards(now = new Date()) {
  return (await db.sharedCartCard.deleteMany({ where: { sharedCart: { OR: [{ expiresAt: { lte: now } }, { disabledAt: { not: null } }] } } })).count;
}
