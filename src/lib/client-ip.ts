/**
 * IP DO CLIENTE com confiança EXPLÍCITA de proxy (26C.1 — R-01). Regra: header de encaminhamento só vale se a
 * infraestrutura garante quem o escreveu (`CLIENT_IP_SOURCE`). Sem essa garantia o IP é DESCONHECIDO (`ip: null`) —
 * nunca "o primeiro valor de X-Forwarded-For", que o próprio visitante controla.
 *  - `none` (padrão): ignora X-Forwarded-For, X-Real-IP e Forwarded → null.
 *  - `x-real-ip`: um único valor, sobrescrito pelo proxy confiável; lista ou lixo → null.
 *  - `x-forwarded-for`: o proxy confiável ACRESCENTA o endereço do par; o IP é o valor a `hops` posições da DIREITA.
 *    Valores à esquerda disso vieram do visitante e são ignorados. Cadeia menor que `hops` → null.
 * Não há fallback entre headers: conflito entre X-Real-IP, X-Forwarded-For e Forwarded não muda nada — só o canônico conta.
 * O IP é usado em memória (limites) e na auditoria de login; nunca em analytics, mensagens ou tela.
 */
import { isIP } from "node:net";
import { env } from "@config/env";

export type ClientIpPolicy = { source: "none" | "x-real-ip" | "x-forwarded-for"; hops: number };
export type ClientIp = { ip: string | null; source: ClientIpPolicy["source"]; reason?: "untrusted" | "missing" | "malformed" | "short-chain" };
type HeaderBag = { get(name: string): string | null };

const MAX_HEADER = 1024;      // cadeia legítima tem poucos saltos; acima disso é abuso
const MAX_ENTRIES = 20;

export const clientIpPolicy = (): ClientIpPolicy => ({ source: env.CLIENT_IP_SOURCE, hops: env.TRUSTED_PROXY_HOPS });

/** Um endereço IP isolado, validado e canônico (IPv4-mapped → IPv4; IPv6 comprimido e minúsculo) — ou null. */
export function normalizeIp(raw: string): string | null {
  const v = raw.trim();
  if (!v || v.length > 45 || /[\s,%[\]]/.test(v)) return null;          // lista, zona, colchetes ou porta com colchetes
  const kind = isIP(v);
  if (kind === 4) return v;
  if (kind !== 6) return null;                                           // "1.2.3.4:80", nomes, lixo
  const canonical = new URL(`http://[${v}]`).hostname.slice(1, -1).toLowerCase();
  const mapped = /^::ffff:(\d{1,3}(?:\.\d{1,3}){3})$/.exec(canonical) ?? /^::ffff:([0-9a-f]{1,4}):([0-9a-f]{1,4})$/.exec(canonical);
  if (mapped?.length === 2) return mapped[1];
  if (mapped?.length === 3) { const n = (parseInt(mapped[1], 16) << 16) | parseInt(mapped[2], 16); return [n >>> 24, (n >>> 16) & 255, (n >>> 8) & 255, n & 255].join("."); }
  return canonical;
}

let lastWarn = 0;
/** Proxy configurado mas header ausente/inválido em produção = configuração errada: avisa (sem valores), no máximo 1×/5 min. */
function warnMisconfig(reason: string) {
  if (process.env.NODE_ENV !== "production" || Date.now() - lastWarn < 5 * 60_000) return;
  lastWarn = Date.now();
  console.warn(`[client-ip] origem configurada mas sem IP utilizável (${reason}) — confira o proxy (docs/08-historico/HANDOFF_26C.md)`);
}

export function resolveClientIp(headers: HeaderBag, policy: ClientIpPolicy = clientIpPolicy()): ClientIp {
  if (policy.source === "none") return { ip: null, source: "none", reason: "untrusted" };
  const raw = headers.get(policy.source);
  if (!raw) { warnMisconfig("missing"); return { ip: null, source: policy.source, reason: "missing" }; }
  if (raw.length > MAX_HEADER) { warnMisconfig("malformed"); return { ip: null, source: policy.source, reason: "malformed" }; }
  if (policy.source === "x-real-ip") {
    const ip = normalizeIp(raw);
    if (!ip) warnMisconfig("malformed");
    return ip ? { ip, source: policy.source } : { ip: null, source: policy.source, reason: "malformed" };
  }
  const parts = raw.split(",");
  if (parts.length > MAX_ENTRIES) { warnMisconfig("malformed"); return { ip: null, source: policy.source, reason: "malformed" }; }
  if (parts.length < policy.hops) { warnMisconfig("short-chain"); return { ip: null, source: policy.source, reason: "short-chain" }; }
  const ip = normalizeIp(parts[parts.length - policy.hops]);
  if (!ip) warnMisconfig("malformed");
  return ip ? { ip, source: policy.source } : { ip: null, source: policy.source, reason: "malformed" };
}

/**
 * CHAVE DE LIMITE por IP (SEC-01). Diferente de `resolveClientIp` (que serve à auditoria/identidade e devolve null para
 * qualquer header recusado), aqui entrada abusiva NUNCA pode retirar a proteção:
 *  - política `none` (ausência DELIBERADA de proxy confiável) → null: quem chama pula só o limite por IP, porque uma chave
 *    comum trancaria todos os clientes; ficam os limites por e-mail/código/orçamento;
 *  - `x-forwarded-for`: o proxy confiável ACRESCENTA à direita — só as `hops` últimas entradas importam. O que o visitante
 *    pôs à esquerda (lista longa, header gigante, lixo) é ignorado em vez de invalidar tudo: lê-se só a cauda;
 *  - política configurada mas sem IP utilizável na posição confiável (header ausente, cadeia curta, valor inválido —
 *    típico de acesso direto ao origin ou proxy mal configurado) → chave `ip-indisponivel:<origem>`: um balde só para
 *    essas requisições. Tráfego legítimo atrás do proxy sempre resolve um IP e nunca cai nele.
 */
const TAIL = 512;   // hops ≤ 5 entradas de até 45 caracteres cabem com folga; o resto à esquerda é do visitante
export function rateLimitIpKey(headers: HeaderBag, policy: ClientIpPolicy = clientIpPolicy()): string | null {
  if (policy.source === "none") return null;
  const unresolved = `ip-indisponivel:${policy.source}`;
  const raw = headers.get(policy.source);
  if (!raw) { warnMisconfig("missing"); return unresolved; }
  if (policy.source === "x-real-ip") return normalizeIp(raw.length > 64 ? "" : raw) ?? (warnMisconfig("malformed"), unresolved);
  const cut = raw.length > TAIL;
  const parts = (cut ? raw.slice(-TAIL) : raw).split(",");
  if (cut) parts.shift();                                   // o 1º pedaço da cauda pode ter sido cortado no meio
  if (parts.length < policy.hops) { warnMisconfig("short-chain"); return unresolved; }
  return normalizeIp(parts[parts.length - policy.hops]) ?? (warnMisconfig("malformed"), unresolved);
}

/**
 * Contexto do LOGIN DO PAINEL (R-57; R-82: uma função só, para a ligação ser testável). `ip` = IP de origem confiável ou null
 * (vai para a AUDITORIA); `limitKey` = chave das camadas de IP (`rateLimitIpKey`: com política, header recusado nunca pula a
 * camada); `userAgent` cortado em 300 caracteres.
 */
export function adminLoginContext(headers: HeaderBag): { ip: string | null; limitKey: string | null; userAgent: string | null } {
  return { ip: resolveClientIp(headers).ip, limitKey: rateLimitIpKey(headers), userAgent: headers.get("user-agent")?.slice(0, 300) ?? null };
}
