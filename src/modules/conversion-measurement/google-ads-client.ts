/**
 * Cliente do Google Ads — o que roda no NAVEGADOR (R-220, docs/03-funcionalidades/MEDICAO_ANUNCIOS_GOOGLE.md). Sem React e sem Next:
 * recebe a janela e o documento por parâmetro, e por isso é testado com falsos (`__tests__/google-ads-client.test.ts`).
 *
 * REGRAS (cada uma tem teste):
 *  - NADA acontece até `initGoogleAds` ser chamado, e quem o chama (componentes) só o faz com consentimento concedido;
 *  - Consent Mode v2, nesta ordem: `consent default` tudo NEGADO → `consent update` (só depois do "Aceitar") → `js` → `config`. O "Aceitar" libera SÓ
 *    `ad_storage` e `ad_user_data` (medir a venda do anúncio): `ad_personalization` (remarketing) e `analytics_storage` ficam NEGADOS, e o `config`
 *    desliga os sinais de personalização (revisão do #233, M-1);
 *  - LISTA FECHADA de páginas (`adsPagePath`, revisão do #233, A-1): fora dela o Google não carrega; o `config` informa ao Google
 *    `page_location`/`page_referrer` SEM query e SEM o id do pedido (`/pedido/<id>` → `/pedido`), nunca a URL real;
 *  - o script vem só de `https://www.googletagmanager.com/gtag/js?id=<AW-…>` (ID validado e codificado);
 *  - o evento de compra sai UMA vez por pedido: marca na memória da página (na hora) e em `localStorage`/`sessionStorage` SÓ DEPOIS que o
 *    script do Google carregou de fato (`onload`) — se ele for barrado (CSP, bloqueador), nada fica marcado e a venda ainda pode ser contada
 *    numa próxima carga (revisão do #233, N-1); o `transaction_id` igual faz o próprio Google descartar repetição (outra aba, outro aparelho);
 *  - documento que NASCEU fora da lista (ex.: `/checkout`, cuja CSP não tem o Google) nunca carrega o Google: ao chegar numa página da lista
 *    (ex.: `/pedido/<id>` pelo redirect do checkout) a página recarrega, já com a CSP certa (N-1);
 *  - o evento carrega SÓ `send_to`, `value`, `currency` e `transaction_id`. Nunca nome, e-mail, telefone, CPF ou endereço (sem
 *    "conversões avançadas" nesta etapa: não há `gtag('set', 'user_data', …)`).
 */
import { GOOGLE_ADS_TAG_URL, GOOGLE_COOKIE_NAME_RE, adsPagePath, adsSafeReferrer, parseConversionId, parseConversionLabel } from "./config";

export type StorageLike = { getItem(k: string): string | null; setItem(k: string, v: string): void };
export type AdsWindowLike = {
  dataLayer?: unknown[]; gtag?: (...args: unknown[]) => void;
  localStorage?: StorageLike; sessionStorage?: StorageLike; location?: { hostname: string; origin?: string; pathname?: string };
  performance?: { getEntriesByType?(type: string): unknown[] };
};
export type AdsScriptLike = { src: string; async: boolean; onload?: (() => void) | null; onerror?: (() => void) | null };
export type AdsDocLike = { cookie: string; referrer?: string; createElement(tag: "script"): AdsScriptLike; head: { appendChild(node: unknown): void } };
export type PurchaseConversion = { conversionId: string; label: string; value: number; currency: "BRL"; transactionId: string };

const initialized = new WeakSet<object>();
const sentInMemory = new WeakMap<object, Set<string>>();
const scriptState = new WeakMap<object, "pending" | "loaded" | "failed">();
const afterLoad = new WeakMap<object, (() => void)[]>();
const born = new WeakMap<object, boolean>();
const flagKey = (transactionId: string) => `infinity_ads_conv_${transactionId}`;

const DENIED = { ad_storage: "denied", ad_user_data: "denied", ad_personalization: "denied", analytics_storage: "denied" };
/** Só o necessário para contar a venda do anúncio. Remarketing (`ad_personalization`) e analytics ficam negados (a faixa e a política só falam em medir vendas). */
const GRANTED = { ad_storage: "granted", ad_user_data: "granted", ad_personalization: "denied", analytics_storage: "denied" };

/** A etiqueta já foi carregada nesta janela? (a página recarrega ao sair da lista de páginas permitidas, para descarregá-la). */
export function isGoogleAdsActive(win: object): boolean { return initialized.has(win); }

/**
 * Este documento NASCEU numa página fora da lista fechada? (a CSP do documento é a da página em que ele nasceu e a navegação interna não a
 * troca: nascido no `/checkout`, o navegador barra o Google até a página recarregar). Calculado uma vez por janela: pela entrada de
 * navegação do navegador, ou, na falta dela, pela página da primeira chamada.
 */
function bornOutside(win: AdsWindowLike): boolean {
  let v = born.get(win);
  if (v === undefined) {
    let path: string | undefined;
    try { const nav = win.performance?.getEntriesByType?.("navigation")[0] as { name?: string } | undefined; if (nav?.name) path = new URL(nav.name).pathname; } catch { /* sem entrada: usa a página atual */ }
    v = adsPagePath(path ?? win.location?.pathname) === null;
    born.set(win, v);
  }
  return v;
}

/** Carrega a etiqueta. Idempotente (2ª chamada não repete nada). Devolve `false` — e nada é feito — se o ID não tem o formato certo ou se a página atual não está na lista fechada. */
export function initGoogleAds(win: AdsWindowLike, doc: AdsDocLike, conversionId: string): boolean {
  const id = parseConversionId(conversionId);
  if (!id) return false;
  if (initialized.has(win)) return true;
  const origin = win.location?.origin, safePath = adsPagePath(win.location?.pathname);
  if (!origin || !safePath) return false;   // sem saber onde está, ou fora da lista: fecha (nada carrega)
  if (bornOutside(win)) return false;       // a CSP deste documento não tem o Google: quem chama manda recarregar (syncGoogleAds)
  initialized.add(win);
  const layer = (win.dataLayer = win.dataLayer ?? []);
  // O Google exige empurrar o objeto `arguments` (não um array): por isso `function` e não seta.
  // eslint-disable-next-line prefer-rest-params -- o gtag.js só reconhece comandos empurrados como `arguments`
  win.gtag = win.gtag ?? function gtag() { layer.push(arguments); };
  const gtag = win.gtag;
  gtag("consent", "default", DENIED);
  gtag("consent", "update", GRANTED);
  gtag("js", new Date());
  const page = { page_location: `${origin}${safePath}`, page_referrer: adsSafeReferrer(doc.referrer, origin) };
  gtag("set", page);   // vale para TODOS os acessos e eventos seguintes (não só o do config) — N-6
  gtag("config", id, { ...page, allow_ad_personalization_signals: false });
  const s = doc.createElement("script");
  scriptState.set(win, "pending");
  s.onload = () => { scriptState.set(win, "loaded"); const q = afterLoad.get(win) ?? []; afterLoad.delete(win); for (const f of q) f(); };
  s.onerror = () => { scriptState.set(win, "failed"); afterLoad.delete(win); sentInMemory.delete(win); };   // barrado: nada fica marcado como enviado
  s.async = true;
  s.src = `${GOOGLE_ADS_TAG_URL}?id=${encodeURIComponent(id)}`;
  doc.head.appendChild(s);
  return true;
}

/**
 * O que a etiqueta faz a CADA troca de página (chamado pelo componente). Fora da lista fechada: se o Google já estava carregado
 * (navegação interna do Next, que mantém a página e o script na memória), manda RECARREGAR — o script sai da memória e nunca fica com
 * acesso ao formulário do checkout nem às páginas de conta (revisão do #233, A-2). Dentro da lista: só carrega com consentimento.
 */
export function syncGoogleAds(win: AdsWindowLike, doc: AdsDocLike, o: { pathname: string; consent: "granted" | "denied"; conversionId: string; reload: () => void }): "reloaded" | "loaded" | "idle" {
  const outside = bornOutside(win);   // 1ª chamada: grava onde o documento nasceu
  if (adsPagePath(o.pathname) === null) {
    if (!isGoogleAdsActive(win)) return "idle";
    o.reload();
    return "reloaded";
  }
  if (o.consent !== "granted") return "idle";
  if (outside && !isGoogleAdsActive(win)) { o.reload(); return "reloaded"; }   // nasceu fora da lista (CSP sem o Google): recarrega já na página certa — N-1
  return initGoogleAds(win, doc, o.conversionId) ? "loaded" : "idle";
}

function storageHas(s: StorageLike | undefined, key: string): boolean {
  try { return !!s && s.getItem(key) !== null; } catch { return false; }
}
function storageSet(s: StorageLike | undefined, key: string) {
  try { s?.setItem(key, "1"); } catch { /* armazenamento bloqueado: a marca da memória e o `transaction_id` seguram */ }
}
function storageOf(win: AdsWindowLike, name: "localStorage" | "sessionStorage"): StorageLike | undefined {
  try { return win[name]; } catch { return undefined; }   // só ler a propriedade já pode falhar com cookies/armazenamento bloqueados
}

/** Manda a venda ao Google UMA vez. `invalid` = algum dado fora do formato (nada sai); `duplicate` = este pedido já foi medido. */
export function sendPurchaseConversion(win: AdsWindowLike, doc: AdsDocLike, p: PurchaseConversion): "sent" | "duplicate" | "invalid" {
  const id = parseConversionId(p.conversionId), label = parseConversionLabel(p.label);
  if (!id || !label || p.currency !== "BRL" || !/^[0-9a-f]{32}$/.test(p.transactionId) || !Number.isFinite(p.value) || p.value <= 0 || p.value > 1_000_000_000) return "invalid";
  if (!initGoogleAds(win, doc, id)) return "invalid";   // página fora da lista fechada ou ID inválido: nada sai e nada é marcado
  const key = flagKey(p.transactionId);
  const memory = sentInMemory.get(win) ?? new Set<string>();
  sentInMemory.set(win, memory);
  const local = storageOf(win, "localStorage"), session = storageOf(win, "sessionStorage");
  if (memory.has(key) || storageHas(local, key) || storageHas(session, key)) return "duplicate";
  if (scriptState.get(win) === "failed") return "invalid";   // o Google foi barrado nesta página: nada sai e nada é marcado (a próxima carga tenta de novo)
  // marca na MEMÓRIA antes de mandar (duas montagens quase juntas — Strict Mode, atualização da tela — nunca mandam duas vezes); a marca
  // que sobrevive a recarregar só é gravada quando o script carregou de fato (N-1: barrado pela CSP, a venda não pode virar "já medida")
  memory.add(key);
  const persist = () => { storageSet(local, key); storageSet(session, key); };
  if (scriptState.get(win) === "loaded") persist(); else afterLoad.set(win, [...(afterLoad.get(win) ?? []), persist]);
  win.gtag!("event", "conversion", { send_to: `${id}/${label}`, value: Math.round(p.value * 100) / 100, currency: "BRL", transaction_id: p.transactionId });
  return "sent";
}

/** Recusar depois de ter aceitado: avisa o Google (negado) e apaga os cookies dele deste domínio e dos domínios-pai. */
export function clearGoogleCookies(doc: AdsDocLike, hostname: string): void {
  const names = doc.cookie.split(";").map((c) => c.split("=")[0].trim()).filter((n) => n && GOOGLE_COOKIE_NAME_RE.test(n));
  const labels = hostname.split(".").filter(Boolean);
  const domains: (string | null)[] = [null];
  for (let i = 0; labels.length - i >= 2; i++) domains.push(labels.slice(i).join("."));
  for (const name of names) for (const d of domains)
    doc.cookie = `${name}=; expires=Thu, 01 Jan 1970 00:00:00 GMT; path=/${d ? `; domain=${d}` : ""}`;
}

/** Recusa depois do aceite: marca como negado (se a etiqueta já subiu), limpa os cookies do Google e as marcas `infinity_ads_conv_*`. A tela recarrega em seguida (o script sai da memória). */
export function revokeGoogleAds(win: AdsWindowLike, doc: AdsDocLike): void {
  if (win.gtag) win.gtag("consent", "update", DENIED);
  clearGoogleCookies(doc, win.location?.hostname ?? "");
  for (const name of ["localStorage", "sessionStorage"] as const) clearFlags(storageOf(win, name));
}
function clearFlags(s: StorageLike | undefined) {
  try {
    const st = s as (StorageLike & { length?: number; key?(i: number): string | null; removeItem?(k: string): void }) | undefined;
    if (!st || typeof st.length !== "number" || !st.key || !st.removeItem) return;
    const keys: string[] = [];
    for (let i = 0; i < st.length; i++) { const k = st.key(i); if (k && k.startsWith("infinity_ads_conv_")) keys.push(k); }
    for (const k of keys) st.removeItem(k);
  } catch { /* armazenamento bloqueado: nada a limpar */ }
}
