/**
 * Regras PURAS da tela Painel › Parceiros (docs/03-funcionalidades/LINK_PARCEIRO.md §5): converte o que a pessoa digitou e recusa o que
 * viraria prejuízo ou confusão. O desconto em si continua calculado SÓ por `validateCoupon` (motor R11), sobre o cupom do parceiro.
 */
import { z } from "zod";
import { DISPLAY_FORM_FIELDS, displayFromForm, displaySnapshot, storedDisplay, type DisplayDraft } from "./partner-display";
import { partnerLines, type PartnerPrice } from "./partner-price";
import { effectiveTemplate, templateText } from "./partner-text";
import { spLocalToDate } from "@/modules/coupons/coupon-rules";
import { createHash } from "node:crypto";
import { couponsConfig as C } from "@config/coupons";
import { partnersConfig as P } from "@config/partners";
import { ValidationError } from "@/lib/errors";
import { hasControlChars } from "@/lib/text";
import { PARTNER_SLUG } from "./partner-link";

export type PartnerDraft = { name: string; slug: string; percent: number; cookieDays: number; notifyEnabled: boolean; notifyEmail: string | null; startsAt: Date | null; endsAt: Date | null } & DisplayDraft;

const text = z.union([z.string(), z.number()]).optional().nullable().transform((v) => (v == null ? "" : String(v).trim()));
export const partnerFormSchema = z.object({ name: text, slug: text, percent: text, cookieDays: text, notifyEnabled: text, notifyEmail: text, startsAt: text, endsAt: text,
  ...Object.fromEntries(DISPLAY_FORM_FIELDS.map((k) => [k, text])) });

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** Texto do formulário → parceiro, já com todas as regras conferidas. */
/** Datas no formato do campo `datetime-local`, no horário de Brasília (as mesmas regras dos cupons). `keepEndsAt`: o fim já salvo pode ficar no passado. */
export function parsePartnerForm(raw: unknown, now = new Date(), opts: { keepEndsAt?: Date | null } = {}): PartnerDraft {
  const f = partnerFormSchema.parse(raw) as Record<string, string>;
  const name = f.name.replace(/\s+/g, " ");
  if (name.length < 2 || name.length > 60 || hasControlChars(name)) throw new ValidationError("Digite o nome do parceiro (de 2 a 60 letras), como ele aparece para o cliente (ex.: RGBTech).", "name");
  const slug = f.slug.toLowerCase();
  if (!PARTNER_SLUG.test(slug)) throw new ValidationError("O apelido do link usa só letras minúsculas sem acento, números e hífen, sem espaço (ex.: rgbtech). Ele vira o fim do link.", "slug");
  if (!/^\d+$/.test(f.percent)) throw new ValidationError(`Digite o desconto em número inteiro, de 1 a ${C.maxPercent}.`, "percent");
  const percent = Number(f.percent);
  if (percent < 1 || percent > C.maxPercent) throw new ValidationError(`O desconto vai de 1% a ${C.maxPercent}% (o mesmo teto dos cupons).`, "percent");
  if (!/^\d+$/.test(f.cookieDays)) throw new ValidationError(`Digite por quantos dias o clique vale, de 1 a ${P.maxCookieDays}.`, "cookieDays");
  const cookieDays = Number(f.cookieDays);
  if (cookieDays < 1 || cookieDays > P.maxCookieDays) throw new ValidationError(`O clique vale de 1 a ${P.maxCookieDays} dias.`, "cookieDays");
  const email = f.notifyEmail.toLowerCase();
  if (email && (!EMAIL.test(email) || email.length > 254)) throw new ValidationError("E-mail inválido. Deixe vazio para usar o e-mail de avisos da loja.", "notifyEmail");
  const notifyEnabled = f.notifyEnabled === "on";
  const startsAt = spLocalToDate(f.startsAt, "startsAt");
  const endsAt = spLocalToDate(f.endsAt, "endsAt");
  if (startsAt && endsAt && endsAt <= startsAt) throw new ValidationError("A data de fim precisa ser depois da data de início.", "endsAt");
  const minute = (d: Date) => Math.floor(d.getTime() / 60_000);
  const untouched = !!endsAt && opts.keepEndsAt != null && minute(endsAt) === minute(opts.keepEndsAt);
  if (endsAt && endsAt <= now && !untouched) throw new ValidationError("A data de fim já passou. Escolha uma data futura (para parar agora, use Pausar).", "endsAt");
  const limit = new Date(now.getTime() + C.maxDaysAhead * 86_400_000);
  if ((endsAt && endsAt > limit) || (startsAt && startsAt > limit)) throw new ValidationError("A data está longe demais (mais de 3 anos). Confira o ano.", endsAt && endsAt > limit ? "endsAt" : "startsAt");
  return { name, slug, percent, cookieDays, notifyEnabled, notifyEmail: email || null, startsAt, endsAt, ...displayFromForm((k) => f[k]) };
}

/** "Foto" do parceiro que a tela mostrou: o servidor recusa salvar por cima de uma mudança feita em outra aba. */
export function partnerFingerprint(p: { name: string; slug: string; cookieDays: number; notifyEnabled: boolean; notifyEmail: string | null; percent: number; isActive: boolean; startsAt: Date | null; endsAt: Date | null } & DisplayDraft): string {
  const v = [p.name, p.slug, p.cookieDays, p.notifyEnabled, p.notifyEmail, p.percent, p.isActive, p.startsAt?.toISOString() ?? null, p.endsAt?.toISOString() ?? null, displaySnapshot(p)];
  return createHash("sha256").update(JSON.stringify(v)).digest("hex").slice(0, 32);
}

/**
 * Rótulo do desconto de um pedido (página do pedido, e-mail, painel): o do parceiro quando o desconto foi o dele; senão o do cupom.
 * Nunca mostra o código interno do cupom do parceiro.
 */
export function orderDiscountLabel(o: { partnerDiscount?: boolean | null; partnerName?: string | null; couponCode?: string | null; partner?: { display: unknown } | null }, where: "pedido" | "email" = "pedido"): string {
  if (o.partnerDiscount && o.partnerName) {
    const d = storedDisplay(o.partner?.display);
    // o texto do painel (PR 2) com o nome CONGELADO no pedido; só `{parceiro}` vale aqui (o % e a validade de hoje não são os do pedido)
    return d.positions[where] ? templateText(effectiveTemplate(where, d.texts[where]), { parceiro: o.partnerName }) || "Desconto" : "Desconto";
  }
  return o.couponCode ? `Desconto (cupom ${o.couponCode})` : "Desconto";
}

/** As linhas de um pedido com a parceria (PR 3, §17), só com os valores GRAVADOS nele: reparte o desconto do pedido, nunca o % de hoje. */
export function orderPartnerLines(o: { partnerDiscount?: boolean | null; partnerName?: string | null; discountCents: number; partner?: { display: unknown } | null }, lineTotals: readonly number[]): (PartnerPrice | null)[] {
  return partnerLines(lineTotals, { partnerDiscount: !!o.partnerDiscount && !!o.partnerName && storedDisplay(o.partner?.display).positions.pedido, discountCents: o.discountCents });
}

/**
 * "Válido até …" da faixa (horário de Brasília). A validade é EXCLUSIVA: acabando à meia-noite do dia 25, o último dia é 24. Quando quem
 * acaba é o PARCEIRO no meio do dia, a hora aparece — só o dia prometeria horas que não valem (r250 M-1).
 */
export function partnerUntilLabel(p: { expiresAt: Date; endsWithPartner: boolean }): string {
  const tz = { timeZone: "America/Sao_Paulo" } as const;
  const day = new Date(p.expiresAt.getTime() - 1).toLocaleDateString("pt-BR", { ...tz, day: "2-digit", month: "2-digit" });
  const [h, m] = p.expiresAt.toLocaleTimeString("pt-BR", { ...tz, hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).split(":");
  return !p.endsWithPartner || (h === "00" && m === "00") ? day : `${day} às ${Number(h)}h${m === "00" ? "" : m}`;
}

/** Link público do parceiro (para copiar e mandar). */
export const partnerLink = (base: string, slug: string) => `${base.replace(/\/$/, "")}${P.linkPath}/${slug}`;

export type PartnerState = "active" | "paused" | "scheduled" | "expired";
export const PARTNER_STATE: Record<PartnerState, { label: string; tone: "success" | "neutral" | "info" | "warning"; hint: string }> = {
  active: { label: "Ativo", tone: "success", hint: "O link dá o desconto agora." },
  paused: { label: "Pausado", tone: "neutral", hint: "Você desligou: o link abre a loja sem desconto e sem faixa." },
  scheduled: { label: "Agendado", tone: "info", hint: "Ainda não começou: o link só dá desconto a partir da data de início." },
  expired: { label: "Encerrado", tone: "warning", hint: "Passou da data de fim: o link abre a loja sem desconto e sem faixa." },
};
/** Situação do parceiro (as mesmas regras de data e ativo do motor de cupom e de `partners.service`). */
export function partnerState(c: { isActive: boolean; startsAt: Date | null; endsAt: Date | null }, now = new Date()): PartnerState {
  if (!c.isActive) return "paused";
  if (c.endsAt && c.endsAt <= now) return "expired";
  if (c.startsAt && c.startsAt > now) return "scheduled";
  return "active";
}
