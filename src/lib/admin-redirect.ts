/**
 * Destino seguro de redirecionamento DENTRO do painel (26A.7) — fonte única para `callbackUrl`/`back`.
 * Só caminho relativo do próprio painel: começa com "/admin" (seguido de "/", "?" ou fim), sem barra invertida,
 * sem caracteres de controle/espaço, sem "//" e com tamanho limitado. Qualquer outra coisa cai no padrão.
 */
const ALLOWED = /^\/admin(?:[/?][^\s\\]*)?$/;
export function safeAdminPath(raw: unknown, fallback = "/admin", opts: { prefix?: string } = {}): string {
  if (typeof raw !== "string" || raw.length > 512) return fallback;
  // eslint-disable-next-line no-control-regex
  if (/[\u0000-\u001f\u007f]/.test(raw) || raw.includes("//") || !ALLOWED.test(raw)) return fallback;
  if (raw === "/admin/login" || raw.startsWith("/admin/login?") || raw.startsWith("/admin/login/")) return fallback;
  if (opts.prefix && raw !== opts.prefix && !raw.startsWith(`${opts.prefix}/`) && !raw.startsWith(`${opts.prefix}?`)) return fallback;
  return raw;
}
