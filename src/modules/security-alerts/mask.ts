/**
 * Máscaras dos alertas de segurança (docs/05-seguranca/ALERTAS_SEGURANCA_EMAIL.md §3): o e-mail ao dono nunca leva IP
 * completo, e-mail/telefone/endereço em claro, nem o user-agent cru. Funções puras e tolerantes a lixo (nunca lançam).
 */
import { maskEmail } from "@/modules/quotes/quote-notice";

export const NOT_INFORMED = "não informado";
export const NOT_CONFIGURED = "não configurado";
const IPV4 = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.\d{1,3}$/;
const IPV6 = /^([0-9a-f]{1,4}):([0-9a-f]{1,4}):[0-9a-f:]*$/i;

/** `203.0.113.45` → `203.0.113.*`; `2001:db8:abcd::1` → `2001:db8:*`; ausente/estranho → "não informado". */
export function maskIp(ip: string | null | undefined): string {
  const v = String(ip ?? "").trim();
  const a = IPV4.exec(v); if (a) return `${a[1]}.${a[2]}.${a[3]}.*`;
  const b = IPV6.exec(v); if (b) return `${b[1]}:${b[2]}:*`;
  return NOT_INFORMED;
}

/**
 * `dono@exemplo.com` → `d***@exemplo.com` (mesma máscara do aviso de orçamento). O DOMÍNIO pode ser texto de quem tentou entrar
 * sem login (B-1 da revisão do #70: "x@infinity-bloqueado-ligue-2193…com"): só letras, números, ponto e hífen, cortado em 24.
 */
export function maskAccount(email: unknown): string {
  const m = typeof email === "string" ? maskEmail(email) : null;
  if (!m) return "conta não identificada";
  const at = m.lastIndexOf("@");
  const domain = m.slice(at + 1).replace(/[^A-Za-z0-9.-]/g, "");
  return `${m.slice(0, at)}@${domain.length > 24 ? `${domain.slice(0, 24)}…` : domain}`;
}

/** Texto vindo do cadastro ou de fora (nome, valor) num e-mail ao dono: uma linha, sem controle nem direção de texto, até `max` caracteres. */
export function plainLine(v: unknown, max = 60): string {
  const s = String(v ?? "").replace(/[\u0000-\u001f\u007f-\u009f\u00ad\u061c\u180e\u200b-\u200f\u2028-\u202e\u2060-\u206f\ufeff]+/g, " ").replace(/\s+/g, " ").trim();
  return s.length > max ? `${s.slice(0, max)}…` : s;
}

/** Telefone brasileiro: DDD + final. `+55 11 91234-5678` → `(11) 9****-5678`; fixo → `(11) ****-4444`. */
export function maskPhone(v: unknown): string {
  let d = String(v ?? "").replace(/\D/g, "");
  if ((d.length === 12 || d.length === 13) && d.startsWith("55")) d = d.slice(2);
  if (d.length === 11) return `(${d.slice(0, 2)}) ${d[2]}****-${d.slice(7)}`;
  if (d.length === 10) return `(${d.slice(0, 2)}) ****-${d.slice(6)}`;
  return d.length >= 6 ? `****${d.slice(-4)}` : NOT_CONFIGURED;
}

/** Endereço: só as 8 primeiras letras e "…". */
export const maskAddress = (v: unknown): string => { const s = String(v ?? ""); return s.length > 8 ? `${s.slice(0, 8)}…` : s ? `${s.slice(0, 3)}…` : NOT_CONFIGURED; };

/** Valor de uma configuração da Empresa, mascarado conforme a chave. Marcador `[CONFIGURAR…]`/vazio → "não configurado". */
export function maskCompanyValue(key: string, value: unknown): string {
  const s = typeof value === "string" ? value.trim() : "";
  if (!s || s.startsWith("[CONFIGURAR")) return NOT_CONFIGURED;
  if (key === "store.whatsapp_number") return maskPhone(s);
  if (key === "store.email" || key === "notifications.owner_email" || key === "notifications.alerts_email") return maskAccount(s);
  if (key === "store.address" || key === "store.pickup_address") return maskAddress(s);
  if (key === "store.origin_zip") { const d = s.replace(/\D/g, ""); return d.length >= 5 ? `${d.slice(0, 5)}-***` : "alterado"; }
  // nome da loja, razão social e CNPJ são PÚBLICOS (rodapé e páginas da loja): vão como estão (uma linha, até 80)
  if (key === "store.name" || key === "store.legal_name" || key === "store.cnpj") return plainLine(s, 80);
  return "alterado";
}

/** "Chrome · Windows" a partir do user-agent (nunca o texto cru); desconhecido → "aparelho não identificado". */
export function deviceLabel(ua: string | null | undefined): string {
  const u = String(ua ?? "");
  const browser = /Edg\//.test(u) ? "Edge" : /OPR\/|Opera/.test(u) ? "Opera" : /Firefox\//.test(u) ? "Firefox" : /Chrome\/|CriOS\//.test(u) ? "Chrome" : /Safari\//.test(u) && /Version\//.test(u) ? "Safari" : null;
  if (!browser) return "aparelho não identificado";
  const os = /iPhone/.test(u) ? "iPhone" : /iPad/.test(u) ? "iPad" : /Android/.test(u) ? "Android" : /Windows/.test(u) ? "Windows" : /Macintosh|Mac OS X/.test(u) ? "Mac" : /Linux|X11/.test(u) ? "Linux" : null;
  return os ? `${browser} · ${os}` : browser;
}
