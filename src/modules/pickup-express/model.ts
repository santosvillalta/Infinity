/**
 * Retirada expressa — regras PURAS (sem banco, sem relógio implícito): elegibilidade, horário e código. Plano:
 * docs/03-funcionalidades/RETIRADA_EXPRESSA_PLANO.md (§2, §3, §10). Nada aqui inventa dado: produto sem peso ou medida não é elegível.
 */
import { createHmac, timingSafeEqual } from "node:crypto";
import { pickupExpressConfig as cfg } from "@config/pickup-express";

export type PickupPackage = { weightGrams: number | null; heightMm: number | null; widthMm: number | null; lengthMm: number | null; quantity: number };
export type IneligibleReason = "disabled" | "no_secret" | "zip" | "size" | "weight" | "missing_dimensions" | "stock";

/** §10.2: CEP de SP capital (só dígitos ou com máscara). */
export function isSpCapitalZip(zip: string): boolean {
  const d = zip.replace(/\D/g, "");
  return d.length === 8 && cfg.zipRanges.some(([from, to]) => d >= from && d <= to);
}

/** §10.4: cabe em moto — soma dos pesos e maior lado de cada volume. Sem peso/medida → `missing_dimensions` (nada inventado). */
export function fitsMotorcycle(pkgs: readonly PickupPackage[]): { ok: true } | { ok: false; reason: "size" | "weight" | "missing_dimensions" } {
  if (!pkgs.length || pkgs.some((p) => !p.weightGrams || !p.heightMm || !p.widthMm || !p.lengthMm)) return { ok: false, reason: "missing_dimensions" };
  if (pkgs.some((p) => Math.max(p.heightMm!, p.widthMm!, p.lengthMm!) > cfg.maxSideMm)) return { ok: false, reason: "size" };
  if (pkgs.reduce((s, p) => s + p.weightGrams! * p.quantity, 0) > cfg.maxWeightGrams) return { ok: false, reason: "weight" };
  return { ok: true };
}

/** Dia da semana e minuto do dia no fuso da loja. */
function local(at: Date): { dow: number; minute: number; ymd: string } {
  const parts = Object.fromEntries(new Intl.DateTimeFormat("en-US", { timeZone: cfg.timeZone, weekday: "short", hour: "2-digit", minute: "2-digit", hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit" })
    .formatToParts(at).map((p) => [p.type, p.value]));
  const dow = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].indexOf(parts.weekday!);
  return { dow, minute: Number(parts.hour) * 60 + Number(parts.minute), ymd: `${parts.year}-${parts.month}-${parts.day}` };
}

/**
 * §10.1/§10.5/§10.6: a loja está aberta para retirada agora? "Pronto em até N min" só vale se o preparo termina antes de fechar; senão a
 * opção aparece com aviso (`nextOpenLabel`, ex.: "amanhã a partir das 9h"). `closedDates` (AAAA-MM-DD, fuso da loja) = feriados.
 */
export function pickupWindow(at: Date, hours = cfg.hours, closedDates: readonly string[] = []): { readyNow: boolean; nextOpenLabel: string | null } {
  const { dow, minute, ymd } = local(at);
  const today = closedDates.includes(ymd) ? null : hours[dow];
  if (today && minute >= today[0] && minute + cfg.prepMinutes <= today[1]) return { readyNow: true, nextOpenLabel: null };
  for (let d = today && minute < today[0] ? 0 : 1; d <= 7; d++) {
    const day = local(new Date(at.getTime() + d * 86_400_000));
    const h = closedDates.includes(day.ymd) ? null : hours[day.dow];
    if (!h) continue;
    const time = `${Math.floor(h[0] / 60)}h${h[0] % 60 ? String(h[0] % 60).padStart(2, "0") : ""}`;
    const when = d === 0 ? "hoje" : d === 1 ? "amanhã" : ["domingo", "segunda", "terça", "quarta", "quinta", "sexta", "sábado"][day.dow];
    return { readyNow: false, nextOpenLabel: `${when} a partir das ${time}` };
  }
  return { readyNow: false, nextOpenLabel: null };   // sem nenhum dia aberto configurado
}

/** Segredo utilizável: presente e com o tamanho mínimo. Fora disso a função fica DESLIGADA (falha fechada). */
export const usableSecret = (secret: string | undefined | null): secret is string => typeof secret === "string" && secret.length >= cfg.minSecretLength;

/**
 * §3: código de 6 dígitos do pedido = HMAC-SHA256(segredo, "orderId:versão") reduzido a 6 dígitos. Não é guardado (recarregar mostra o mesmo);
 * quem lê só o banco não consegue gerá-lo. "Gerar código novo" = versão + 1. Sem segredo utilizável → lança (nunca um código fraco).
 */
export function pickupCode(secret: string | undefined | null, orderId: string, version = 1): string {
  if (!usableSecret(secret)) throw new Error("PICKUP_CODE_SECRET ausente ou curto: retirada expressa desligada");
  const h = createHmac("sha256", secret).update(`${orderId}:${version}`).digest();
  return String(h.readUInt32BE(0) % 10 ** cfg.codeDigits).padStart(cfg.codeDigits, "0");
}

/** Confere o código digitado (só dígitos, comparação em tempo constante). Segredo inutilizável → sempre falso. */
export function codeMatches(secret: string | undefined | null, orderId: string, version: number, typed: string): boolean {
  if (!usableSecret(secret)) return false;
  const t = typed.replace(/\D/g, "");
  if (t.length !== cfg.codeDigits) return false;
  return timingSafeEqual(Buffer.from(pickupCode(secret, orderId, version)), Buffer.from(t));
}

/**
 * Elegibilidade de um carrinho para a opção (o servidor recalcula na finalização). Ordem das razões: primeiro o que é da loja (chave,
 * segredo), depois o CEP, depois os itens. `inStock`: todos os itens com estoque físico (encomenda não sai em 60 min).
 */
export function eligibility(i: { enabled: boolean; secret: string | undefined | null; zip: string; packages: readonly PickupPackage[]; inStock: boolean }):
  { ok: true } | { ok: false; reason: IneligibleReason } {
  if (!i.enabled) return { ok: false, reason: "disabled" };
  if (!usableSecret(i.secret)) return { ok: false, reason: "no_secret" };
  if (!isSpCapitalZip(i.zip)) return { ok: false, reason: "zip" };
  const fit = fitsMotorcycle(i.packages);
  if (!fit.ok) return { ok: false, reason: fit.reason };
  if (!i.inStock) return { ok: false, reason: "stock" };
  return { ok: true };
}

/** §2: endereço e código só aparecem com o pagamento APROVADO (status pago ou em preparo) — leitura calculada, nunca um campo "ligado". */
export const canRevealPickup = (o: { status: string; settledPaymentId: string | null }) => !!o.settledPaymentId && (o.status === "paid" || o.status === "preparing");
