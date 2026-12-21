/**
 * Exibição do parceiro (Arq 51 — docs/03-funcionalidades/LINK_PARCEIRO.md §4, §10 e §14): ONDE, COM QUE TEXTO, EM QUE COR e COM QUE LOGO o
 * desconto aparece. Tudo na coluna `partners.display` (JSONB; sem migration). `{}` (ou campo ausente/inválido) = padrão do código. Puro
 * (sem banco), para testar e reaproveitar no servidor e na prévia do painel.
 *
 * Só APARÊNCIA: o desconto em si é sempre o do motor de cupom (uma fonte de verdade). Desligar o "carrinho" esconde o aviso, nunca o valor.
 *
 * Chaves de `display`:
 *  - `positions` — uma caixa por posição (PR 1);
 *  - `texts`     — texto salvo por posição (`partner-text.ts`; ausente = padrão);
 *  - `color`     — `{ bg, fg }` da faixa (`partner-color.ts`; ausente = a cor da loja, que acompanha o tema);
 *  - `logo`      — `{ url }`, escrito SÓ pela rota de envio da logo;
 *  - `logoOptions` — plaquinha e onde a logo aparece, escritos pelo formulário.
 * O formulário e a rota da logo gravam chaves diferentes, sob a mesma trava da linha do parceiro: um não apaga o que o outro salvou.
 */
import { z } from "zod";
import { ValidationError } from "@/lib/errors";
import { BANNER_PRESETS, HEX, TEXT_COLORS, checkContrast, contrastLabel, normalizeHex, type BannerColor } from "./partner-color";
import { parseTemplate } from "./partner-text";

export const PARTNER_POSITIONS = ["topo", "cartoes", "produto", "carrinho", "checkout", "email", "pedido"] as const;
export type PartnerPosition = (typeof PARTNER_POSITIONS)[number];
export type PartnerPositions = Record<PartnerPosition, boolean>;

export const POSITION_LABELS: Record<PartnerPosition, string> = {
  topo: "Faixa no topo do site",
  cartoes: "Preço nos cartões (início, catálogo, busca)",
  produto: "Preço na página do produto",
  carrinho: "Preço e aviso no carrinho",
  checkout: "Preço e aviso no checkout",
  email: "Linha no e-mail de confirmação do pedido",
  pedido: "Linha na página do pedido",
};

export const DEFAULT_POSITIONS: PartnerPositions = { topo: true, cartoes: true, produto: true, carrinho: true, checkout: true, email: true, pedido: true };

const positionsSchema = z.object(Object.fromEntries(PARTNER_POSITIONS.map((p) => [p, z.boolean()])) as Record<PartnerPosition, z.ZodBoolean>).strict();

const obj = (v: unknown): Record<string, unknown> | null => (v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : null);

/** Leitura do que está no banco: tolerante (campo que falta ou está estranho = padrão daquela posição). */
export function storedPositions(display: unknown): PartnerPositions {
  const raw = obj(obj(display)?.positions);
  const out = { ...DEFAULT_POSITIONS };
  if (raw) for (const p of PARTNER_POSITIONS) { const v = raw[p]; if (typeof v === "boolean") out[p] = v; }
  return out;
}

/** Gravação: estrita (vem do formulário do painel já convertido). */
export function parsePositions(input: unknown): PartnerPositions {
  return positionsSchema.parse(input);
}

/** Lê as caixas do formulário (`pos_<posição>` = "on"). */
export function positionsFromForm(get: (k: string) => unknown): PartnerPositions {
  return parsePositions(Object.fromEntries(PARTNER_POSITIONS.map((p) => [p, get(`pos_${p}`) === "on"])));
}

// ── logo ─────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────

/** Onde o SELO da parceria (Infinity + parceiro) pode aparecer. PR 3 (§17): todos ligados por padrão; sem logo enviada, o selo mostra o nome. */
export const LOGO_SPOTS = ["topo", "cartoes", "produto", "carrinho", "checkout"] as const;
export type LogoSpot = (typeof LOGO_SPOTS)[number];
export const LOGO_SPOT_LABELS: Record<LogoSpot, string> = { topo: "Na faixa do topo", cartoes: "Nos cartões de produto", produto: "Na página do produto", carrinho: "No carrinho", checkout: "No checkout" };
export type LogoPlate = "escura" | "clara";
export type LogoOptions = { plate: LogoPlate; show: Record<LogoSpot, boolean> };
export const DEFAULT_LOGO_OPTIONS: LogoOptions = { plate: "escura", show: { topo: true, cartoes: true, produto: true, carrinho: true, checkout: true } };

const UUID = "[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}";
/**
 * Endereço de logo aceito na LEITURA (quem grava é só a rota de envio, com o endereço que o armazenamento devolveu): o local
 * (`/uploads/partners/<id>/<uuid>.<ext>`) ou o público do S3/R2 (`https://…/partners/<id>/<uuid>.<ext>`). Nada de `javascript:`, `data:`, SVG.
 */
export const PARTNER_LOGO_URL = new RegExp(`^(?:/uploads|https://[A-Za-z0-9.-]+(?::\\d+)?(?:/[A-Za-z0-9._~-]+)*)/partners/${UUID}/${UUID}\\.(?:png|jpg|webp)$`);
export type PartnerLogo = { url: string };

// ── leitura completa ─────────────────────────────────────────────────────────────────────────────────────────────────────────────────────

export type PartnerTexts = Record<PartnerPosition, string | null>;
export type StoredDisplay = { positions: PartnerPositions; texts: PartnerTexts; color: BannerColor | null; logo: PartnerLogo | null; logoOptions: LogoOptions };

const noTexts = (): PartnerTexts => Object.fromEntries(PARTNER_POSITIONS.map((p) => [p, null])) as PartnerTexts;

/** Lê tudo, tolerante: cada campo inválido (texto que não passaria hoje, cor ilegível, endereço estranho) volta ao padrão. */
export function storedDisplay(display: unknown): StoredDisplay {
  const d = obj(display);
  const texts = noTexts();
  const rawTexts = obj(d?.texts);
  if (rawTexts) for (const p of PARTNER_POSITIONS) { try { texts[p] = typeof rawTexts[p] === "string" ? parseTemplate(p, rawTexts[p]) : null; } catch { texts[p] = null; } }
  const c = obj(d?.color);
  const color = c && typeof c.bg === "string" && typeof c.fg === "string" && HEX.test(c.bg) && (Object.values(TEXT_COLORS) as string[]).includes(c.fg)
    && checkContrast({ bg: c.bg, fg: c.fg }).ok ? { bg: c.bg, fg: c.fg } : null;
  const l = obj(d?.logo);
  const logo = l && typeof l.url === "string" && l.url.length <= 500 && PARTNER_LOGO_URL.test(l.url) ? { url: l.url } : null;
  const o = obj(d?.logoOptions); const show = obj(o?.show);
  const logoOptions: LogoOptions = { plate: o?.plate === "clara" ? "clara" : "escura",
    show: Object.fromEntries(LOGO_SPOTS.map((s) => [s, typeof show?.[s] === "boolean" ? show[s] : DEFAULT_LOGO_OPTIONS.show[s]])) as Record<LogoSpot, boolean> };
  return { positions: storedPositions(display), texts, color, logo, logoOptions };
}

// ── gravação pelo formulário ─────────────────────────────────────────────────────────────────────────────────────────────────────────────

/** O que o FORMULÁRIO grava (a logo em si é da rota de envio). */
export type DisplayDraft = { positions: PartnerPositions; texts: PartnerTexts; color: BannerColor | null; logoOptions: LogoOptions };

/** Campos do formulário que esta parte lê (as actions repassam só estes). */
export const DISPLAY_FORM_FIELDS = [...PARTNER_POSITIONS.map((p) => `pos_${p}`), ...PARTNER_POSITIONS.map((p) => `text_${p}`), "color", "colorBg", "colorFg", "logoPlate",
  ...LOGO_SPOTS.map((s) => `logo_${s}`)] as const;

/**
 * Cor do formulário: `color` = "padrao" | id de uma cor pronta | "livre" (com `colorBg` `#rrggbb` e `colorFg` "claro"/"escuro"). O servidor
 * confere o contraste de novo (a tela só avisa) e RECUSA abaixo de 4,5:1.
 */
export function colorFromForm(get: (k: string) => unknown): BannerColor | null {
  const mode = String(get("color") ?? "padrao");
  if (!mode || mode === "padrao") return null;
  const preset = BANNER_PRESETS.find((p) => p.id === mode);
  if (preset) return { bg: preset.bg, fg: preset.fg };
  if (mode !== "livre") throw new ValidationError("Escolha uma das cores da lista.", "color");
  const bg = normalizeHex(String(get("colorBg") ?? ""));
  if (!bg) throw new ValidationError("Digite a cor no formato #RRGGBB (ex.: #1F6FEB), ou escolha no seletor.", "colorBg");
  const tone = String(get("colorFg") ?? "");
  if (tone !== "claro" && tone !== "escuro") throw new ValidationError("Escolha se o texto da faixa é claro ou escuro.", "colorFg");
  const c = { bg, fg: TEXT_COLORS[tone] };
  const { ok, ratio } = checkContrast(c);
  if (!ok) throw new ValidationError(`Com esta cor o texto fica ilegível (contraste ${contrastLabel(ratio)}:1; o mínimo é 4,5:1). Troque a cor do texto ou escolha uma cor mais ${tone === "claro" ? "escura" : "clara"}.`, "colorBg");
  return c;
}

/** Tudo o que o formulário grava em `display`, conferido. */
export function displayFromForm(get: (k: string) => unknown): DisplayDraft {
  const texts = noTexts();
  for (const p of PARTNER_POSITIONS) texts[p] = parseTemplate(p, get(`text_${p}`));
  const plate = get("logoPlate") === "clara" ? "clara" : "escura";
  return { positions: positionsFromForm(get), texts, color: colorFromForm(get),
    logoOptions: { plate, show: Object.fromEntries(LOGO_SPOTS.map((s) => [s, get(`logo_${s}`) === "on"])) as Record<LogoSpot, boolean> } };
}

/** Só os textos SALVOS (sem os `null`), para o JSON ficar curto e a auditoria legível. */
const savedTexts = (t: PartnerTexts) => Object.fromEntries(Object.entries(t).filter(([, v]) => v !== null));

/**
 * O JSON que vai para `partners.display` a partir do formulário: troca posições, textos, cor e opções da logo; MANTÉM a logo enviada e
 * qualquer chave de versão futura que já existir.
 */
export function withDisplay(display: unknown, d: DisplayDraft): Record<string, unknown> {
  const base = { ...(obj(display) ?? {}) };
  delete base.color;
  return { ...base, positions: parsePositions(d.positions), texts: savedTexts(d.texts), ...(d.color ? { color: d.color } : {}), logoOptions: d.logoOptions };
}

/** Compatível com o PR 1 (testes e chamadas antigas): só as posições. */
export function withPositions(display: unknown, positions: PartnerPositions): Record<string, unknown> {
  return { ...(obj(display) ?? {}), positions: parsePositions(positions) };
}

/** O JSON com a logo trocada (envio) ou retirada (`null`); o resto fica como está. Só a rota de envio e o "Tirar logo" chamam. */
export function withLogo(display: unknown, logo: PartnerLogo | null): Record<string, unknown> {
  const base = { ...(obj(display) ?? {}) };
  if (!logo) { delete base.logo; return base; }
  if (!PARTNER_LOGO_URL.test(logo.url)) throw new ValidationError("Endereço de logo inválido.");
  return { ...base, logo: { url: logo.url } };
}

/** Resumo para a auditoria e para a "foto" da tela (sem a logo: ela tem histórico próprio). */
export const displaySnapshot = (d: DisplayDraft | StoredDisplay) => ({ positions: d.positions, texts: savedTexts(d.texts), color: d.color, logoOptions: d.logoOptions });
