/**
 * LAYOUT ÚNICO DOS E-MAILS DA LOJA (identidade visual) — fonte única do HTML e da versão texto de TODO e-mail. Ver
 * docs/03-funcionalidades/EMAILS_IDENTIDADE_VISUAL.md. Quem escreve um e-mail descreve o CONTEÚDO (título, blocos, botão); o
 * visual — cabeçalho com a marca, ~600 px, tabelas e CSS inline, celular, modo escuro, rodapé com os contatos de Empresa —
 * mora só aqui. Funções puras, sem banco, que nunca lançam erro (um e-mail com dado estranho sai sem o enfeite, não derruba
 * a operação que o chamou).
 *
 * Regras de segurança (testadas em `__tests__/email-layout.test.ts`):
 *  - TUDO que vem de fora é escapado (título, texto, nome de produto, opção, código, nome da loja, contatos);
 *  - link só do PRÓPRIO site (mesma origem do `NEXT_PUBLIC_SITE_URL`); os únicos externos são o WhatsApp DA LOJA (o mesmo
 *    `https://wa.me/<dígitos>` de Empresa — outro número digitado em texto livre fica texto) e o `mailto:` do e-mail de
 *    Empresa (endereço simples, sem `?bcc=`), ambos validados; qualquer outro endereço vira texto, sem link, e o botão
 *    correspondente é descartado (HTML e texto) com um aviso no log SEM o endereço;
 *  - imagem só do próprio site ou da origem pública de imagens configurada (S3/R2); nunca `data:`;
 *  - NENHUMA porta de HTML cru (revisão do #68, M-1): todo conteúdo vem de blocos estruturados e escapados;
 *  - sem script, sem CSS/fonte externa, sem pixel de rastreio.
 */
import { env } from "@config/env";
import { storeDefaults } from "@config/store";
import { brandColors, brandVisualFiles } from "@config/brand-visual";
import { isProductionRuntime } from "@/lib/runtime-guard";

export type RenderedEmail = { subject: string; text: string; html: string; /** cabeçalhos extras (só o convite para avaliar usa: `List-Unsubscribe`) */ headers?: Record<string, string> };

export const escapeHtml = (s: string) => String(s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");

/** Base pública dos links. Em produção, localhost/IP local = sem link (a entrega falha com código, nunca manda link quebrado). */
export function publicBaseUrl(site: string = env.NEXT_PUBLIC_SITE_URL): string | null {
  const raw = site.replace(/\/$/, "");
  let host = "";
  try { host = new URL(raw).hostname; } catch { return null; }
  if (isProductionRuntime() && /^(localhost|127\.|0\.0\.0\.0|\[?::1\]?)/i.test(host)) return null;
  return raw;
}

// ---------------------------------------------------------------- marca (nome + contatos de Empresa + endereço do site)
export type EmailBrand = {
  name: string;
  /** Endereço do site, sem barra final. TODO link do e-mail precisa ter esta origem (exceto WhatsApp/e-mail abaixo). */
  siteUrl: string;
  /** Imagem da marca (PNG público do próprio site); `null` = só texto (ex.: produção ainda em localhost). */
  logoUrl: string | null;
  /** Origens de onde uma FOTO pode vir: o próprio site e (se configurada) a origem pública de imagens (S3/R2). */
  imageOrigins: string[];
  whatsappUrl: string | null;
  whatsappDisplay: string | null;
  email: string | null;
};

export const EMAIL_LOGO_PATH: string = brandVisualFiles.emailMark;
const WA_RE = /^https:\/\/wa\.me\/\d{8,15}(\?[^\s"'<>]*)?$/;
/** Endereço SIMPLES: vira `mailto:`, então nada de `?bcc=`, `&`, `%`, vírgula, aspas ou espaço (revisão do #68, M-2d). */
const EMAIL_RE = /^[A-Za-z0-9._+-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}$/;

/** Endereço de e-mail SIMPLES (o mesmo que vira `mailto:` no rodapé): sem `?`, `&`, `%`, vírgula, aspas nem espaço. */
export const isSimpleEmail = (v: string): boolean => EMAIL_RE.test(v);

function phoneDisplay(digits: string | null | undefined): string | null {
  let d = (digits ?? "").replace(/\D/g, "");
  if (!d) return null;
  if ((d.length === 12 || d.length === 13) && d.startsWith("55")) d = d.slice(2);
  if (d.length === 11) return `(${d.slice(0, 2)}) ${d.slice(2, 7)}-${d.slice(7)}`;
  if (d.length === 10) return `(${d.slice(0, 2)}) ${d.slice(2, 6)}-${d.slice(6)}`;
  return d;
}

/** Contato público da loja (`storeContact`) → marca do e-mail. Contato inválido é ignorado (nunca vira link). */
export function buildBrand(c?: { name?: string | null; whatsappUrl?: string | null; whatsappDigits?: string | null; email?: string | null } | null, site: string = env.NEXT_PUBLIC_SITE_URL,
  imageHost: string | undefined = env.S3_PUBLIC_URL): EmailBrand {
  const siteUrl = site.replace(/\/+$/, "");
  const origins = new Set<string>();
  for (const u of [siteUrl, imageHost]) { try { if (u) { const o = new URL(u); if (o.protocol === "https:" || o.protocol === "http:") origins.add(o.origin); } } catch { /* ignora endereço inválido */ } }
  const whatsappUrl = c?.whatsappUrl && WA_RE.test(c.whatsappUrl) ? c.whatsappUrl : null;
  return {
    name: (c?.name ?? "").trim() || storeDefaults.name, siteUrl,
    logoUrl: publicBaseUrl(siteUrl) ? `${siteUrl}${EMAIL_LOGO_PATH}` : null, imageOrigins: [...origins],
    whatsappUrl, whatsappDisplay: whatsappUrl ? phoneDisplay(c?.whatsappDigits) : null,
    email: c?.email && EMAIL_RE.test(c.email) ? c.email : null,
  };
}

/**
 * A mesma marca SEM o WhatsApp e o e-mail de Empresa no rodapé (fica o nome e o endereço do site). Para os e-mails do estorno
 * (R-121, decisão do dono em 16/10/2026): enquanto não houver alerta + reautenticação ao mudar esses contatos, o e-mail do
 * dinheiro não manda o cliente falar com um número que alguém pode ter trocado.
 */
export function withoutContacts(b: EmailBrand): EmailBrand {
  return { ...b, whatsappUrl: null, whatsappDisplay: null, email: null };
}

// ---------------------------------------------------------------- modelo de conteúdo
/** Trecho de texto: "negrito" ou link explícito (só do site ou WhatsApp da loja; outro endereço vira texto). */
export type Inline = string | { b: string } | { a: string; href: string };
/** Texto de um bloco. Uma string solta liga sozinha os endereços DO SITE que aparecem nela. */
export type Rich = string | Inline[];

/** `unit`: "R$ 10,00 cada" (linha miúda sob a opção); `amount`: valor da linha; `imageUrl`: foto (só do site/origem de imagens). */
/** `action`: botão sob o nome (ex.: "Avaliar"; link só do PRÓPRIO site — outro endereço some, HTML e texto). */
export type EmailItem = { name: string; option?: string | null; qty: number; unit?: string | null; amount?: string | null; imageUrl?: string | null; action?: { label: string; href: string } };
export type EmailBlock =
  | { kind: "p"; text: Rich }
  | { kind: "lead"; text: Rich }
  | { kind: "note"; text: Rich }
  | { kind: "code"; code: string }
  | { kind: "facts"; rows: { label: string; value: string }[] }
  /** Tabela de itens. `photos`: coluna de foto (só do próprio site; sem foto = quadro "sem foto"). */
  /** `noQty`: sem a coluna "2×" (lista de produtos que não é lista de compra, ex.: convite para avaliar). */
  | { kind: "items"; rows: EmailItem[]; photos?: boolean; noQty?: boolean; totals?: { label: string; value: string; strong?: boolean }[] };

export type EmailSpec = {
  subject: string;
  title: string;
  /** Parágrafos simples (modo antigo do `renderEmail`); vêm ANTES de `blocks`. */
  paragraphs?: string[];
  blocks?: EmailBlock[];
  /**
   * Botão (link do próprio site). `textLine` troca a linha da versão texto (padrão: "Rótulo: endereço"). `hint`: frase logo
   * ANTES do botão no HTML; no texto ela só entra quando não há `textLine` (que já a contém).
   */
  cta?: { label: string; href: string; textLine?: string; hint?: string };
  /** Frase pequena DEPOIS do botão (ex.: "Se você não pediu, ignore este e-mail."), no HTML e no texto. */
  after?: string;
  /** Frase final do rodapé (padrão: o nome da loja). */
  footer?: string;
  brand?: EmailBrand;
};

// ---------------------------------------------------------------- cores da loja (as mesmas de `.store` em globals.css)
const C = { page: "#f6f6f3", card: "#ffffff", soft: "#efefeb", ink: "#16181d", muted: "#5b606a", line: "#e3e3de", btnText: "#f6f6f3", r: brandColors.r.toLowerCase(), g: brandColors.g.toLowerCase(), b: brandColors.b.toLowerCase() } as const;
const D = { page: "#0f1013", card: "#16171b", soft: "#1d1f24", ink: "#ededea", muted: "#a2a6ae", line: "#26282e", btn: "#ededea", btnText: "#0f1013" } as const;
const FONT = "-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,'Helvetica Neue',Arial,sans-serif";
const MONO = "'SFMono-Regular',Menlo,Consolas,'Liberation Mono',monospace";

const STYLE = `
:root{color-scheme:light dark;supported-color-schemes:light dark}
body{margin:0;padding:0;-webkit-text-size-adjust:100%;-ms-text-size-adjust:100%}
img{border:0;outline:none;text-decoration:none}
a{color:${C.ink}}
@media (prefers-color-scheme: dark){
.em-page{background:${D.page} !important}
.em-card{background:${D.card} !important;border-color:${D.line} !important}
.em-soft{background:${D.soft} !important}
.em-ink{color:${D.ink} !important}
.em-muted{color:${D.muted} !important}
.em-line{border-color:${D.line} !important}
.em-btn{background:${D.btn} !important}
.em-btn-a{color:${D.btnText} !important}
.em-lnk{color:${D.ink} !important}
}
@media (max-width:480px){
.em-outer{padding:12px 8px !important}
.em-px{padding-left:20px !important;padding-right:20px !important}
.em-cta{width:100% !important}
.em-btn-a{display:block !important;text-align:center !important}
.em-code{font-size:28px !important;letter-spacing:4px !important}
.em-h1{font-size:20px !important;line-height:26px !important}
}`.trim();

// ---------------------------------------------------------------- links e imagens seguros
type Ctx = { siteUrl: string; whatsappUrl: string | null; imageOrigins: string[] };

/** Mesma origem do site (https/http), sem credencial embutida e sem espaço, controle ou barra invertida no endereço (B-3). */
function ownSite(href: string, ctx: Ctx): boolean {
  if (!href || /[\u0000- \u007f\\]/.test(href)) return false;
  try {
    const u = new URL(href); const s = new URL(ctx.siteUrl);
    return (u.protocol === "https:" || u.protocol === "http:") && u.origin === s.origin && !u.username && !u.password;
  } catch { return false; }
}
/** O WhatsApp DA LOJA (o de Empresa): mesmo `wa.me/<dígitos>`, com ou sem `?text=`. Outro número em texto livre NÃO (B-2). */
const sameWhatsapp = (href: string, ctx: Ctx) => !!ctx.whatsappUrl && WA_RE.test(href) && href.split("?")[0] === ctx.whatsappUrl.split("?")[0];
const linkOk = (href: string, ctx: Ctx, allowWhatsapp: boolean) => ownSite(href, ctx) || (allowWhatsapp && sameWhatsapp(href, ctx));
/** Foto: http(s) de uma origem permitida (o site ou a origem pública de imagens), sem barra invertida, credencial nem controle. */
function ownImage(src: string, ctx: Ctx): boolean {
  if (!src || /[\u0000- \u007f\\]/.test(src)) return false;
  try { const u = new URL(src); return (u.protocol === "https:" || u.protocol === "http:") && ctx.imageOrigins.includes(u.origin) && !u.username && !u.password; } catch { return false; }
}

const lnkStyle = `color:${C.ink};text-decoration:underline`;
const anchor = (label: string, href: string) => `<a href="${escapeHtml(href)}" class="em-lnk" style="${lnkStyle}">${escapeHtml(label)}</a>`;
const withBreaks = (escaped: string) => escaped.replace(/\r?\n/g, "<br>");

/**
 * Texto solto → HTML escapado; endereços do PRÓPRIO site e o WhatsApp DA LOJA (`https://wa.me/<dígitos>` de Empresa) viram link (o ponto
 * final/parêntese depois do endereço não entra nele); qualquer outro endereço fica como texto.
 */
function linkify(s: string, ctx: Ctx): string {
  let out = ""; let last = 0;
  for (const m of s.matchAll(/https?:\/\/[^\s<>"']+/g)) {
    const url = m[0].replace(/[.,;:!?)\]]+$/, "");
    out += withBreaks(escapeHtml(s.slice(last, m.index))) + (linkOk(url, ctx, true) ? anchor(url, url) : escapeHtml(url));
    last = m.index + url.length;
  }
  return out + withBreaks(escapeHtml(s.slice(last)));
}

function richHtml(t: Rich, ctx: Ctx): string {
  if (typeof t === "string") return linkify(t, ctx);
  return t.map((p) => typeof p === "string" ? linkify(p, ctx) : "b" in p ? `<strong>${escapeHtml(p.b)}</strong>` : linkOk(p.href, ctx, true) ? anchor(p.a, p.href) : escapeHtml(p.a)).join("");
}
function richText(t: Rich, ctx: Ctx): string {
  if (typeof t === "string") return t;
  return t.map((p) => typeof p === "string" ? p : "b" in p ? p.b : linkOk(p.href, ctx, true) ? `${p.a} (${p.href})` : p.a).join("");
}

// ---------------------------------------------------------------- blocos
const row = (inner: string) => `<tr><td style="padding:0 0 16px">${inner}</td></tr>`;
// `overflow-wrap:anywhere`: endereço por extenso (rodapé do botão) quebra no celular em vez de estourar a largura
const P = (cls: string, color: string, size: number, extra = "") => `class="${cls}" style="margin:0;font-size:${size}px;line-height:${Math.round(size * 1.5)}px;color:${color};word-wrap:break-word;overflow-wrap:anywhere;${extra}"`;

/** Botão pequeno sob o nome do item (alvo de toque ≥ 44 px). Só link do próprio site; senão não há botão. */
function actionHtml(it: EmailItem, ctx: Ctx): string {
  if (!it.action) return "";
  if (!ownSite(it.action.href, ctx)) { console.warn(`[e-mail] botão "${String(it.action.label).slice(0, 40)}" descartado: o endereço não é do site da loja`); return ""; }
  return `<br><table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin-top:10px"><tr><td class="em-btn" bgcolor="${C.ink}" style="background:${C.ink};border-radius:10px"><a href="${escapeHtml(it.action.href)}" class="em-btn-a" style="display:inline-block;padding:12px 22px;font-size:15px;line-height:20px;font-weight:600;color:${C.btnText};text-decoration:none;border-radius:10px">${escapeHtml(it.action.label)}</a></td></tr></table>`;
}

function itemRow(it: EmailItem, photos: boolean, hasAmount: boolean, first: boolean, ctx: Ctx, showQty = true): string {
  const td = (inner: string, style = "", cls = "em-line") => `<td class="${cls}" valign="middle" style="padding:12px 14px;${first ? "" : `border-top:1px solid ${C.line};`}${style}">${inner}</td>`;
  const img = photos ? (it.imageUrl && ownImage(it.imageUrl, ctx)
    ? `<img src="${escapeHtml(it.imageUrl)}" width="56" height="56" alt="" style="display:block;width:56px;height:56px;border-radius:8px;object-fit:cover">`
    : `<div class="em-soft em-muted" style="width:56px;height:56px;border-radius:8px;background:${C.soft};color:${C.muted};font-size:10px;line-height:56px;text-align:center">sem foto</div>`) : "";
  // foto (opcional) · quantidade · nome e opção · valor (opcional)
  return `<tr>${photos ? td(img, "width:56px;padding-right:0") : ""}`
    + (showQty ? td(`<span class="em-ink" style="font-size:15px;font-weight:700;color:${C.ink};white-space:nowrap">${Math.max(0, Math.round(it.qty || 0))}×</span>`, `width:1%;text-align:left;padding-right:0`) : "")
    + td(`<span class="em-ink" style="font-size:15px;line-height:21px;font-weight:600;color:${C.ink}">${escapeHtml(it.name)}</span>${it.option ? `<br><span class="em-muted" style="font-size:13px;line-height:19px;color:${C.muted}">${escapeHtml(it.option)}</span>` : ""}${it.unit ? `<br><span class="em-muted" style="font-size:13px;line-height:19px;color:${C.muted}">${escapeHtml(it.unit)}</span>` : ""}${actionHtml(it, ctx)}`)
    + (hasAmount ? td(it.amount ? `<span class="em-ink" style="font-size:15px;font-weight:600;color:${C.ink};white-space:nowrap">${escapeHtml(it.amount)}</span>` : "", "width:1%;text-align:right") : "")
    + `</tr>`;
}

function blockHtml(b: EmailBlock, ctx: Ctx): string {
  switch (b.kind) {
    case "p": return row(`<p ${P("em-ink", C.ink, 16)}>${richHtml(b.text, ctx)}</p>`);
    case "lead": return row(`<p ${P("em-ink", C.ink, 17, "font-weight:600;")}>${richHtml(b.text, ctx)}</p>`);
    case "note": return row(`<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr><td class="em-soft" bgcolor="${C.soft}" style="background:${C.soft};border-radius:10px;padding:12px 14px"><p ${P("em-muted", C.muted, 13)}>${richHtml(b.text, ctx)}</p></td></tr></table>`);
    case "code": return row(`<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr><td align="center" class="em-soft em-line" bgcolor="${C.soft}" style="background:${C.soft};border:1px solid ${C.line};border-radius:12px;padding:18px 12px">`
      + `<span class="em-code em-ink" style="font-family:${MONO};font-size:32px;line-height:38px;font-weight:700;letter-spacing:6px;padding-left:6px;color:${C.ink}">${escapeHtml(b.code)}</span></td></tr></table>`);
    case "facts": return b.rows.length === 0 ? "" : row(`<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">${b.rows.map((r, i) =>
      `<tr><td class="em-line em-muted" valign="top" style="padding:8px 12px 8px 0;${i ? `border-top:1px solid ${C.line};` : ""}font-size:14px;line-height:20px;color:${C.muted};width:38%">${escapeHtml(r.label)}</td>`
      + `<td class="em-line em-ink" valign="top" style="padding:8px 0;${i ? `border-top:1px solid ${C.line};` : ""}font-size:14px;line-height:20px;color:${C.ink}">${escapeHtml(r.value)}</td></tr>`).join("")}</table>`);
    case "items": {
      if (b.rows.length === 0) return "";
      const hasAmount = b.rows.some((r) => r.amount);
      const span = (b.photos ? 1 : 0) + (b.noQty ? 1 : 2) + (hasAmount ? 1 : 0);
      const totals = (b.totals ?? []).map((t) => `<tr><td class="em-soft em-line" colspan="${span}" align="right" style="background:${C.soft};border-top:1px solid ${C.line};padding:12px 14px">`
        + `<span class="em-muted" style="font-size:14px;color:${C.muted}">${escapeHtml(t.label)}</span>&nbsp;&nbsp;<span class="em-ink" style="font-size:${t.strong ? 18 : 15}px;font-weight:700;color:${C.ink}">${escapeHtml(t.value)}</span></td></tr>`).join("");
      return row(`<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" class="em-line" style="border:1px solid ${C.line};border-radius:12px;border-collapse:separate;border-spacing:0;overflow:hidden">`
        + b.rows.map((r, i) => itemRow(r, !!b.photos, hasAmount, i === 0, ctx, !b.noQty)).join("") + totals + `</table>`);
    }
  }
}

function blockText(b: EmailBlock, ctx: Ctx): string[] {
  switch (b.kind) {
    case "p": case "lead": case "note": return [richText(b.text, ctx)];
    case "code": return [b.code];
    case "facts": return b.rows.map((r) => `${r.label}: ${r.value}`);
    case "items": return b.rows.length === 0 ? [] : [...b.rows.flatMap((r) => [`${b.noQty ? "" : `${Math.max(0, Math.round(r.qty || 0))}× `}${r.name}${r.option ? ` (${r.option})` : ""}${r.unit ? ` — ${r.unit}` : ""}${r.amount ? ` — ${r.amount}` : ""}`,
      ...(r.action && ownSite(r.action.href, ctx) ? [`${r.action.label}: ${r.action.href}`] : [])]),
      ...((b.totals ?? []).length ? ["", ...(b.totals ?? []).map((t) => `${t.label}: ${t.value}`)] : [])];
  }
}

// ---------------------------------------------------------------- documento
function headerHtml(brand: EmailBrand): string {
  const [first, ...rest] = brand.name.split(" ");
  const logo = brand.logoUrl
    ? `<img src="${escapeHtml(brand.logoUrl)}" width="40" height="25" alt="" style="display:block;width:40px;height:25px">`
    : `<span style="font-size:26px;line-height:24px;font-weight:700;color:${C.g}">∞</span>`;
  return `<a href="${escapeHtml(brand.siteUrl)}" style="text-decoration:none;color:${C.ink}"><table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr>`
    + `<td valign="middle" style="padding-right:10px">${logo}</td>`
    + `<td valign="middle" class="em-ink" style="font-size:19px;line-height:24px;font-weight:600;letter-spacing:-0.2px;color:${C.ink}">${escapeHtml(first ?? "")}${rest.length ? `<span class="em-muted" style="font-weight:400;color:${C.muted}"> ${escapeHtml(rest.join(" "))}</span>` : ""}</td>`
    + `</tr></table></a>`;
}

function footerHtml(brand: EmailBrand, footer: string | undefined): string {
  const contacts = [
    brand.whatsappUrl ? `WhatsApp: ${anchor(brand.whatsappDisplay ?? "Falar pelo WhatsApp", brand.whatsappUrl)}` : "",
    brand.email ? `E-mail: ${anchor(brand.email, `mailto:${brand.email}`)}` : "",
  ].filter(Boolean);
  return (contacts.length ? `<p ${P("em-muted", C.muted, 13, "margin-bottom:8px !important;")}>${contacts.join("<br>")}</p>` : "")
    + `<p ${P("em-muted", C.muted, 12)}>${escapeHtml(footer ?? brand.name)}</p>`;
}

/**
 * Monta o e-mail inteiro (HTML + texto) com a identidade da loja. Compatível com a assinatura antiga do `renderEmail`
 * (`subject`, `title`, `paragraphs`, `cta`, `footer`); `blocks` e `brand` são novos e opcionais.
 */
export function renderEmail(spec: EmailSpec): RenderedEmail {
  const brand = spec.brand ?? buildBrand();
  const ctx: Ctx = { siteUrl: brand.siteUrl, whatsappUrl: brand.whatsappUrl, imageOrigins: brand.imageOrigins };
  const blocks: EmailBlock[] = [...(spec.paragraphs ?? []).map((text): EmailBlock => ({ kind: "p", text })), ...(spec.blocks ?? [])];
  const cta = spec.cta && linkOk(spec.cta.href, ctx, false) ? spec.cta : null;       // endereço de fora: sem botão (HTML e texto)
  // B-7: o botão sumido não pode passar em silêncio (um NEXT_PUBLIC_SITE_URL divergente apagaria TODOS) — só o rótulo vai ao log, nunca o endereço
  if (spec.cta && !cta) console.warn(`[e-mail] botão "${String(spec.cta.label).slice(0, 40)}" descartado: o endereço não é do site da loja`);
  // texto de prévia na caixa de entrada (oculto): a 1ª frase do e-mail, em vez do nome da loja do cabeçalho. Nunca o código.
  const lead = blocks[0]?.kind === "p" || blocks[0]?.kind === "lead" ? richText((blocks[0] as { text: Rich }).text, ctx).replace(/\s+/g, " ").trim().slice(0, 110) : "";
  const preheader = lead ? `<div style="display:none;font-size:1px;line-height:1px;max-height:0;max-width:0;opacity:0;overflow:hidden;mso-hide:all">${escapeHtml(lead)}${"&nbsp;&zwnj;".repeat(40)}</div>` : "";

  const hintHtml = cta?.hint ? row(`<p ${P("em-ink", C.ink, 16)}>${linkify(cta.hint, ctx)}</p>`) : "";
  const ctaHtml = cta ? hintHtml + row(`<table role="presentation" cellpadding="0" cellspacing="0" border="0" class="em-cta"><tr><td class="em-btn" bgcolor="${C.ink}" style="background:${C.ink};border-radius:10px">`
    + `<a href="${escapeHtml(cta.href)}" class="em-btn-a" style="display:inline-block;padding:14px 26px;font-size:16px;line-height:20px;font-weight:600;color:${C.btnText};text-decoration:none;border-radius:10px">${escapeHtml(cta.label)}</a></td></tr></table>`
    + `<p ${P("em-muted", C.muted, 12, "margin-top:12px !important;")}>Se o botão não abrir, copie o endereço: ${escapeHtml(cta.href)}</p>`) : "";
  const afterHtml = spec.after ? row(`<p ${P("em-muted", C.muted, 14)}>${linkify(spec.after, ctx)}</p>`) : "";

  const html = `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">`
    + `<meta name="color-scheme" content="light dark"><meta name="supported-color-schemes" content="light dark"><title>${escapeHtml(spec.subject)}</title><style>${STYLE}</style></head>`
    + `<body class="em-page" style="margin:0;padding:0;background:${C.page};font-family:${FONT}">${preheader}`
    + `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" class="em-page" bgcolor="${C.page}" style="background:${C.page}"><tr><td align="center" class="em-outer" style="padding:24px 12px">`
    + `<table role="presentation" width="600" cellpadding="0" cellspacing="0" border="0" class="em-card em-line" bgcolor="${C.card}" style="width:100%;max-width:600px;background:${C.card};border:1px solid ${C.line};border-radius:14px;border-collapse:separate;border-spacing:0;overflow:hidden">`
    // faixa RGB da marca (cores sólidas lado a lado: o gradiente não é confiável em e-mail)
    + `<tr><td style="font-size:0;line-height:0"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr>`
    + [C.r, C.g, C.b].map((c) => `<td width="33%" bgcolor="${c}" style="background:${c};height:3px;font-size:0;line-height:0">&nbsp;</td>`).join("") + `</tr></table></td></tr>`
    + `<tr><td class="em-px" style="padding:24px 32px 4px">${headerHtml(brand)}</td></tr>`
    + `<tr><td class="em-px" style="padding:20px 32px 12px"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">`
    + (spec.title ? `<tr><td style="padding:0 0 16px"><h1 class="em-h1 em-ink" style="margin:0;font-size:22px;line-height:28px;font-weight:700;color:${C.ink}">${escapeHtml(spec.title)}</h1></td></tr>` : "")
    + blocks.map((b) => blockHtml(b, ctx)).join("") + ctaHtml + afterHtml
    + `</table></td></tr>`
    + `<tr><td class="em-px em-line" style="padding:18px 32px 26px;border-top:1px solid ${C.line}">${footerHtml(brand, spec.footer)}</td></tr>`
    + `</table></td></tr></table></body></html>`;

  const contactLines = [brand.whatsappUrl ? `WhatsApp: ${brand.whatsappUrl}` : "", brand.email ? `E-mail: ${brand.email}` : ""].filter(Boolean);
  const text = [
    ...(spec.title ? [spec.title, ""] : []),
    ...blocks.flatMap((b) => { const l = blockText(b, ctx); return l.length ? [...l, ""] : []; }),
    ...(cta ? [...(cta.textLine ? [cta.textLine] : [...(cta.hint ? [cta.hint, ""] : []), `${cta.label}: ${cta.href}`]), ""] : []),
    ...(spec.after ? [spec.after, ""] : []),
    ...contactLines, spec.footer ?? brand.name,
  ].join("\n");
  return { subject: spec.subject, text, html };
}
