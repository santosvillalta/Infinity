/**
 * Configuração da medição de vendas do Google Ads (R-220) — regras PURAS, seguras para o navegador (sem banco nem Next).
 * O código de conversão (`AW-…`) e o rótulo vêm da configuração do painel (tabela `settings`), nunca fixos no código. Formato fechado
 * e conferido na GRAVAÇÃO e na LEITURA: o valor só entra como texto em `?id=` (codificado) e em `send_to`, nunca como código.
 */
export const ADS_SETTING_KEYS = { conversionId: "ads.google_conversion_id", purchaseLabel: "ads.google_purchase_label" } as const;

/** `AW-` + 6 a 12 dígitos (o Google usa 9 a 11 hoje). */
export function parseConversionId(v: unknown): string | null {
  if (typeof v !== "string") return null;
  const t = v.trim();
  return /^AW-\d{6,12}$/.test(t) ? t : null;
}
/** Rótulo da ação de conversão: letras, números, `-` e `_`. */
export function parseConversionLabel(v: unknown): string | null {
  if (typeof v !== "string") return null;
  const t = v.trim();
  return /^[A-Za-z0-9_-]{8,64}$/.test(t) ? t : null;
}

/** A página do pedido só mede venda paga nos últimos 7 dias: ela não vira uma segunda contagem semanas depois. */
export const PURCHASE_MAX_AGE_MS = 7 * 24 * 3600 * 1000;

/** Status em que o pagamento foi APROVADO e a venda consumada (cancelado e estornado ficam de fora; aguardando nunca vale). */
export const ADS_PAID_STATUSES = ["paid", "preparing", "shipped", "delivered"] as const;

/** Cookies que o Google grava no domínio da loja e que a recusa apaga (conversão, anúncios, medição). */
export const GOOGLE_COOKIE_NAME_RE = /^(_gcl_|_gac_|_ga($|_)|_gid$|_gat|FPLC$)/;

export const GOOGLE_ADS_TAG_URL = "https://www.googletagmanager.com/gtag/js";

/**
 * LISTA FECHADA de páginas em que a etiqueta do Google pode existir (revisão do #233, A-1). Fora dela — conta, login, links de e-mail com
 * token, avaliação, checkout, painel — o Google NUNCA carrega e, se já estava carregado (navegação interna), a página recarrega para
 * descarregá-lo. Devolve o caminho que pode ser informado ao Google (`page_location`), SEM query e SEM identificador do pedido
 * (`/pedido/<id>` vira `/pedido`), ou `null` se a página não está na lista.
 */
const SEGMENT = "[A-Za-z0-9._~%-]{1,120}";
const ADS_ROUTES: { re: RegExp; safe: (m: RegExpMatchArray, path: string) => string }[] = [
  { re: /^\/$/, safe: () => "/" },
  { re: new RegExp(`^/(?:c|p)(?:/${SEGMENT})?$`), safe: (_m, p) => p },
  { re: /^\/(?:carrinho|buscar)$/, safe: (_m, p) => p },
  { re: new RegExp(`^/pedido/${SEGMENT}$`), safe: () => "/pedido" },
];
export function adsPagePath(pathname: unknown): string | null {
  if (typeof pathname !== "string") return null;
  const path = pathname.split(/[?#]/)[0].replace(/(.)\/+$/, "$1");
  for (const r of ADS_ROUTES) { const m = path.match(r.re); if (m) return r.safe(m, path); }
  return null;
}
/** `page_referrer` seguro: da própria loja só uma página da lista (caminho saneado); de fora ou de página fora da lista, só o endereço-raiz. Nunca query. */
export function adsSafeReferrer(referrer: unknown, origin: string): string {
  if (typeof referrer !== "string" || !referrer) return "";
  try {
    const u = new URL(referrer);
    if (u.origin === origin) return `${origin}${adsPagePath(u.pathname) ?? "/"}`;
    return `${u.origin}/`;
  } catch { return ""; }
}
