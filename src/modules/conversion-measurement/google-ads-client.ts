/**
 * Cliente do Google Ads — o que roda no NAVEGADOR (R-220, docs/03-funcionalidades/MEDICAO_ANUNCIOS_GOOGLE.md). Sem React e sem Next:
 * recebe a janela e o documento por parâmetro, e por isso é testado com falsos (`__tests__/google-ads-client.test.ts`).
 *
 * REGRAS (cada uma tem teste):
 *  - NADA acontece até `initGoogleAds` ser chamado, e quem o chama (componentes) só o faz com consentimento concedido;
 *  - Consent Mode v2, nesta ordem: `consent default` tudo NEGADO → `consent update` tudo CONCEDIDO (só depois do "Aceitar") → `js` → `config`;
 *  - o script vem só de `https://www.googletagmanager.com/gtag/js?id=<AW-…>` (ID validado e codificado);
 *  - o evento de compra sai UMA vez por pedido: marca na memória da página, em `localStorage` e em `sessionStorage` (qualquer um que
 *    funcione) — e o `transaction_id` igual faz o próprio Google descartar repetição (outra aba, outro aparelho);
 *  - o evento carrega SÓ `send_to`, `value`, `currency` e `transaction_id`. Nunca nome, e-mail, telefone, CPF ou endereço (sem
 *    "conversões avançadas" nesta etapa: não há `gtag('set', 'user_data', …)`).
 */
import { GOOGLE_ADS_TAG_URL, GOOGLE_COOKIE_NAME_RE, parseConversionId, parseConversionLabel } from "./config";

export type StorageLike = { getItem(k: string): string | null; setItem(k: string, v: string): void };
export type AdsWindowLike = {
  dataLayer?: unknown[]; gtag?: (...args: unknown[]) => void;
  localStorage?: StorageLike; sessionStorage?: StorageLike; location?: { hostname: string };
};
export type AdsDocLike = { cookie: string; createElement(tag: "script"): { src: string; async: boolean }; head: { appendChild(node: unknown): void } };
export type PurchaseConversion = { conversionId: string; label: string; value: number; currency: "BRL"; transactionId: string };

const initialized = new WeakSet<object>();
const sentInMemory = new WeakMap<object, Set<string>>();
const flagKey = (transactionId: string) => `infinity_ads_conv_${transactionId}`;

const DENIED = { ad_storage: "denied", ad_user_data: "denied", ad_personalization: "denied", analytics_storage: "denied" };
const GRANTED = { ad_storage: "granted", ad_user_data: "granted", ad_personalization: "granted", analytics_storage: "granted" };

/** Carrega a etiqueta. Idempotente (2ª chamada não repete nada). Devolve `false` se o ID não tem o formato certo (nada é feito). */
export function initGoogleAds(win: AdsWindowLike, doc: AdsDocLike, conversionId: string): boolean {
  const id = parseConversionId(conversionId);
  if (!id) return false;
  if (initialized.has(win)) return true;
  initialized.add(win);
  const layer = (win.dataLayer = win.dataLayer ?? []);
  // O Google exige empurrar o objeto `arguments` (não um array): por isso `function` e não seta.
  // eslint-disable-next-line prefer-rest-params -- o gtag.js só reconhece comandos empurrados como `arguments`
  win.gtag = win.gtag ?? function gtag() { layer.push(arguments); };
  const gtag = win.gtag;
  gtag("consent", "default", DENIED);
  gtag("consent", "update", GRANTED);
  gtag("js", new Date());
  gtag("config", id);
  const s = doc.createElement("script");
  s.async = true;
  s.src = `${GOOGLE_ADS_TAG_URL}?id=${encodeURIComponent(id)}`;
  doc.head.appendChild(s);
  return true;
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
  const key = flagKey(p.transactionId);
  const memory = sentInMemory.get(win) ?? new Set<string>();
  sentInMemory.set(win, memory);
  const local = storageOf(win, "localStorage"), session = storageOf(win, "sessionStorage");
  if (memory.has(key) || storageHas(local, key) || storageHas(session, key)) return "duplicate";
  // marca ANTES de mandar: duas montagens quase juntas (Strict Mode, atualização da tela) nunca mandam duas vezes
  memory.add(key); storageSet(local, key); storageSet(session, key);
  if (!initGoogleAds(win, doc, id)) return "invalid";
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

/** Recusa depois do aceite: marca como negado (se a etiqueta já subiu) e limpa os cookies. A tela recarrega em seguida (o script sai da memória). */
export function revokeGoogleAds(win: AdsWindowLike, doc: AdsDocLike): void {
  if (win.gtag) win.gtag("consent", "update", DENIED);
  clearGoogleCookies(doc, win.location?.hostname ?? "");
}
