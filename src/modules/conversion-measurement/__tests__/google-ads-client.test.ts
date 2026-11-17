/**
 * Cliente do Google Ads (R-220): o que roda no NAVEGADOR, testado com janela e documento falsos. Escrito ANTES do código.
 *  - nada acontece antes de `initGoogleAds` (que só é chamado com consentimento);
 *  - ordem do Consent Mode v2: default negado → update concedido → js → config;
 *  - o script vem só do endereço do Google e o ID só entra como `?id=` codificado;
 *  - o evento de compra sai UMA vez por pedido (recarregar, duas montagens, armazenamento quebrado) e sem dado pessoal.
 */
import { describe, expect, it } from "vitest";
import { clearGoogleCookies, initGoogleAds, sendPurchaseConversion, type AdsDocLike, type AdsWindowLike } from "../google-ads-client";

const ID = "AW-123456789";
const LABEL = "AbCdEfGh12";
const TXN = "0123456789abcdef0123456789abcdef";

function fakeStorage(broken = false) {
  const m = new Map<string, string>();
  return { getItem: (k: string) => { if (broken) throw new Error("bloqueado"); return m.get(k) ?? null; }, setItem: (k: string, v: string) => { if (broken) throw new Error("bloqueado"); m.set(k, v); }, m };
}
function fake(opts: { local?: ReturnType<typeof fakeStorage>; session?: ReturnType<typeof fakeStorage> } = {}) {
  const scripts: { src: string; async: boolean }[] = [];
  const cookieWrites: string[] = [];
  const doc: AdsDocLike = {
    cookie: "", createElement: () => ({ src: "", async: false }),
    head: { appendChild: (n) => { scripts.push(n as { src: string; async: boolean }); } },
  };
  Object.defineProperty(doc, "cookie", { get: () => "_gcl_au=1; _ga=2; infinity_consent=granted; _ga_ABC123=3; autre=4", set: (v: string) => { cookieWrites.push(v); } });
  const win: AdsWindowLike = { localStorage: opts.local ?? fakeStorage(), sessionStorage: opts.session ?? fakeStorage(), location: { hostname: "www.infinityled.com.br" } };
  return { win, doc, scripts, cookieWrites };
}
const entries = (w: AdsWindowLike) => (w.dataLayer ?? []).map((e) => Array.from(e as ArrayLike<unknown>));
const purchase = { conversionId: ID, label: LABEL, value: 123.45, currency: "BRL" as const, transactionId: TXN };

describe("initGoogleAds", () => {
  it("antes de chamar: nada (sem dataLayer, sem gtag, sem script)", () => {
    const f = fake();
    expect(f.win.dataLayer).toBeUndefined(); expect(f.win.gtag).toBeUndefined(); expect(f.scripts).toHaveLength(0);
  });
  it("Consent Mode v2: negado primeiro, concedido depois, e só então js e config", () => {
    const f = fake();
    expect(initGoogleAds(f.win, f.doc, ID)).toBe(true);
    const e = entries(f.win);
    expect(e.map((x) => x.slice(0, 2).map(String).join(" ").replace(/ [A-Za-z0-9-]+ GMT.*/, ""))[0]).toBe("consent default");
    expect(e[0][2]).toEqual({ ad_storage: "denied", ad_user_data: "denied", ad_personalization: "denied", analytics_storage: "denied" });
    expect(e[1].slice(0, 2)).toEqual(["consent", "update"]);
    expect(e[1][2]).toEqual({ ad_storage: "granted", ad_user_data: "granted", ad_personalization: "granted", analytics_storage: "granted" });
    expect(e[2][0]).toBe("js"); expect(e[2][1]).toBeInstanceOf(Date);
    expect(e[3]).toEqual(["config", ID]);
    expect(e).toHaveLength(4);
  });
  it("baixa o script UMA vez, do endereço do Google, com o ID só no ?id=", () => {
    const f = fake();
    initGoogleAds(f.win, f.doc, ID); initGoogleAds(f.win, f.doc, ID);
    expect(f.scripts).toHaveLength(1);
    expect(f.scripts[0].src).toBe(`https://www.googletagmanager.com/gtag/js?id=${ID}`);
    expect(f.scripts[0].async).toBe(true);
    expect(entries(f.win)).toHaveLength(4);   // 2ª chamada não repete nada
  });
  it("ID fora do formato: não faz nada", () => {
    for (const bad of ["", "AW-1", "G-ABC", "AW-123456789&x=1", "AW-123456789\"><script>"]) {
      const f = fake();
      expect(initGoogleAds(f.win, f.doc, bad), bad).toBe(false);
      expect(f.win.dataLayer).toBeUndefined(); expect(f.scripts).toHaveLength(0);
    }
  });
});

describe("sendPurchaseConversion", () => {
  it("manda o evento com SÓ valor, moeda, send_to e transaction_id", () => {
    const f = fake();
    expect(sendPurchaseConversion(f.win, f.doc, purchase)).toBe("sent");
    const ev = entries(f.win).find((x) => x[0] === "event")!;
    expect(ev[1]).toBe("conversion");
    expect(ev[2]).toEqual({ send_to: `${ID}/${LABEL}`, value: 123.45, currency: "BRL", transaction_id: TXN });
    expect(Object.keys(ev[2] as object).sort()).toEqual(["currency", "send_to", "transaction_id", "value"]);
  });
  it("ordem: o Consent Mode vem ANTES do evento (mesmo se a etiqueta ainda não iniciou)", () => {
    const f = fake();
    sendPurchaseConversion(f.win, f.doc, purchase);
    const kinds = entries(f.win).map((x) => (x[0] === "consent" ? `consent-${String(x[1])}` : String(x[0])));
    expect(kinds).toEqual(["consent-default", "consent-update", "js", "config", "event"]);
  });
  it("recarregar a página (mesma janela, outra montagem) não conta de novo", () => {
    const local = fakeStorage();
    const a = fake({ local });
    expect(sendPurchaseConversion(a.win, a.doc, purchase)).toBe("sent");
    expect(sendPurchaseConversion(a.win, a.doc, purchase)).toBe("duplicate");    // 2ª montagem (Strict Mode / refresh)
    const b = fake({ local });                                                    // recarga: janela nova, mesmo armazenamento
    expect(sendPurchaseConversion(b.win, b.doc, purchase)).toBe("duplicate");
    expect(entries(b.win).filter((x) => x[0] === "event")).toHaveLength(0);
  });
  it("armazenamento bloqueado (janela anônima): ainda assim não duplica na mesma página", () => {
    const f = fake({ local: fakeStorage(true), session: fakeStorage(true) });
    expect(sendPurchaseConversion(f.win, f.doc, purchase)).toBe("sent");
    expect(sendPurchaseConversion(f.win, f.doc, purchase)).toBe("duplicate");
    expect(entries(f.win).filter((x) => x[0] === "event")).toHaveLength(1);
  });
  it("pedidos diferentes contam cada um", () => {
    const f = fake();
    expect(sendPurchaseConversion(f.win, f.doc, purchase)).toBe("sent");
    expect(sendPurchaseConversion(f.win, f.doc, { ...purchase, transactionId: "f".repeat(32) })).toBe("sent");
  });
  it("dado inválido: nada sai (ID, rótulo, valor, moeda, transaction_id)", () => {
    for (const bad of [{ conversionId: "x" }, { label: "a b" }, { value: 0 }, { value: -1 }, { value: Number.NaN }, { currency: "USD" }, { transactionId: "12345" }, { transactionId: "Pedido nº 15" }, { transactionId: "joao@x.com" }]) {
      const f = fake();
      expect(sendPurchaseConversion(f.win, f.doc, { ...purchase, ...bad } as typeof purchase), JSON.stringify(bad)).toBe("invalid");
      expect(f.win.dataLayer).toBeUndefined(); expect(f.scripts).toHaveLength(0);
    }
  });
  it("o que o Google recebe não tem nome, e-mail, telefone, CPF nem endereço (nem o número do pedido)", () => {
    const f = fake();
    sendPurchaseConversion(f.win, f.doc, purchase);
    const json = JSON.stringify(entries(f.win));
    expect(json).not.toMatch(/@|email|phone|telefone|cpf|nome|first_name|last_name|address|endere|street|\bnumber\b/i);
    expect(entries(f.win).some((x) => x[0] === "set")).toBe(false);   // nada de gtag('set', 'user_data', …): sem "conversões avançadas" nesta etapa
  });
});

describe("clearGoogleCookies (recusar depois)", () => {
  it("expira só os cookies do Google, no domínio e no domínio-pai", () => {
    const f = fake();
    clearGoogleCookies(f.doc, "www.infinityled.com.br");
    const nomes = new Set(f.cookieWrites.map((w) => w.split("=")[0]));
    expect([...nomes].sort()).toEqual(["_ga", "_ga_ABC123", "_gcl_au"]);
    expect(f.cookieWrites.some((w) => /domain=infinityled\.com\.br/.test(w))).toBe(true);
    expect(f.cookieWrites.every((w) => /expires=Thu, 01 Jan 1970/.test(w))).toBe(true);
    expect(f.cookieWrites.some((w) => w.startsWith("infinity_consent"))).toBe(false);
  });
});
