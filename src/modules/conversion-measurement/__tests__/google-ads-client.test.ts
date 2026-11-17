/**
 * Cliente do Google Ads (R-220): o que roda no NAVEGADOR, testado com janela e documento falsos. Escrito ANTES do código.
 *  - nada acontece antes de `initGoogleAds` (que só é chamado com consentimento);
 *  - ordem do Consent Mode v2: default negado → update concedido → js → config;
 *  - o script vem só do endereço do Google e o ID só entra como `?id=` codificado;
 *  - o evento de compra sai UMA vez por pedido (recarregar, duas montagens, armazenamento quebrado) e sem dado pessoal.
 */
import { describe, expect, it } from "vitest";
import type { AdsScriptLike } from "../google-ads-client";
import { clearGoogleCookies, initGoogleAds, isGoogleAdsActive, revokeGoogleAds, sendPurchaseConversion, syncGoogleAds, type AdsDocLike, type AdsWindowLike } from "../google-ads-client";

const ID = "AW-123456789";
const LABEL = "AbCdEfGh12";
const TXN = "0123456789abcdef0123456789abcdef";

function fakeStorage(broken = false) {
  const m = new Map<string, string>();
  return {
    getItem: (k: string) => { if (broken) throw new Error("bloqueado"); return m.get(k) ?? null; }, setItem: (k: string, v: string) => { if (broken) throw new Error("bloqueado"); m.set(k, v); }, m,
    get length() { if (broken) throw new Error("bloqueado"); return m.size; }, key: (i: number) => [...m.keys()][i] ?? null, removeItem: (k: string) => { m.delete(k); },
  };
}
const ORIGIN = "https://www.infinityled.com.br";
function fake(opts: { local?: ReturnType<typeof fakeStorage>; session?: ReturnType<typeof fakeStorage>; path?: string; referrer?: string } = {}) {
  const scripts: AdsScriptLike[] = [];
  const cookieWrites: string[] = [];
  const doc: AdsDocLike = {
    cookie: "", referrer: opts.referrer ?? "", createElement: () => ({ src: "", async: false }),
    head: { appendChild: (n) => { scripts.push(n as AdsScriptLike); } },
  };
  Object.defineProperty(doc, "cookie", { get: () => "_gcl_au=1; _ga=2; infinity_consent=granted; _ga_ABC123=3; autre=4", set: (v: string) => { cookieWrites.push(v); } });
  const win: AdsWindowLike = { localStorage: opts.local ?? fakeStorage(), sessionStorage: opts.session ?? fakeStorage(), location: { hostname: "www.infinityled.com.br", origin: ORIGIN, pathname: opts.path ?? "/p/fita-led" } };
  return { win, doc, scripts, cookieWrites };
}
/** O navegador terminou de baixar o script do Google (`onload`) ou o barrou (`onerror`, ex.: CSP). */
const loaded = (f: { scripts: AdsScriptLike[] }) => f.scripts.forEach((s) => s.onload?.());
const blocked = (f: { scripts: AdsScriptLike[] }) => f.scripts.forEach((s) => s.onerror?.());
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
    // M-1 (revisão do #233): só medir a venda. Remarketing e analytics continuam NEGADOS depois do "Aceitar".
    expect(e[1][2]).toEqual({ ad_storage: "granted", ad_user_data: "granted", ad_personalization: "denied", analytics_storage: "denied" });
    expect(e[2][0]).toBe("js"); expect(e[2][1]).toBeInstanceOf(Date);
    // N-6: a página saneada também por `set` (vale para todos os acessos e eventos, não só o do config)
    expect(e[3]).toEqual(["set", { page_location: `${ORIGIN}/p/fita-led`, page_referrer: "" }]);
    expect(e[4]).toEqual(["config", ID, { page_location: `${ORIGIN}/p/fita-led`, page_referrer: "", allow_ad_personalization_signals: false }]);
    expect(e).toHaveLength(5);
  });
  it("baixa o script UMA vez, do endereço do Google, com o ID só no ?id=", () => {
    const f = fake();
    initGoogleAds(f.win, f.doc, ID); initGoogleAds(f.win, f.doc, ID);
    expect(f.scripts).toHaveLength(1);
    expect(f.scripts[0].src).toBe(`https://www.googletagmanager.com/gtag/js?id=${ID}`);
    expect(f.scripts[0].async).toBe(true);
    expect(entries(f.win)).toHaveLength(5);   // 2ª chamada não repete nada
  });
  it("ID fora do formato: não faz nada", () => {
    for (const bad of ["", "AW-1", "G-ABC", "AW-123456789&x=1", "AW-123456789\"><script>"]) {
      const f = fake();
      expect(initGoogleAds(f.win, f.doc, bad), bad).toBe(false);
      expect(f.win.dataLayer).toBeUndefined(); expect(f.scripts).toHaveLength(0);
    }
  });
});

describe("lista fechada de páginas (revisão do #233, A-1)", () => {
  const FORA = ["/checkout", "/checkout/pagamento", "/minha-conta", "/minha-conta/pedidos/18", "/minha-conta/dados", "/entrar", "/criar-conta", "/conta/nao-fui-eu", "/conta/cancelar-exclusao",
    "/avaliar/abc.def-123", "/avaliar/nao-quero/abc", "/esqueci-minha-senha", "/redefinir-senha", "/confirmar-email", "/meus-pedidos", "/orcamento", "/dev", "/admin", "/admin/pedidos", "/api/x", "/p/a/b", "/pedido", "/pedido/a/b"];
  it("fora da lista (conta, login, links de e-mail com token, avaliação, checkout, painel): nada carrega", () => {
    for (const path of FORA) {
      const f = fake({ path });
      expect(initGoogleAds(f.win, f.doc, ID), path).toBe(false);
      expect(f.win.dataLayer, path).toBeUndefined(); expect(f.win.gtag, path).toBeUndefined(); expect(f.scripts, path).toHaveLength(0);
      expect(isGoogleAdsActive(f.win), path).toBe(false);
    }
  });
  it("sem saber em que página está: fecha (nada carrega)", () => {
    const f = fake(); f.win.location = undefined;
    expect(initGoogleAds(f.win, f.doc, ID)).toBe(false); expect(f.scripts).toHaveLength(0);
  });
  it("dentro da lista: vitrine, categoria, produto, busca, carrinho e o pedido", () => {
    for (const path of ["/", "/c", "/c/fita-led", "/p/fita-led", "/p", "/buscar", "/carrinho", "/pedido/0f8a1c2e-1111-4222-8333-444455556666"]) {
      const f = fake({ path });
      expect(initGoogleAds(f.win, f.doc, ID), path).toBe(true);
      expect(isGoogleAdsActive(f.win), path).toBe(true);
    }
  });
  it("o Google recebe a página SEM query e o pedido SEM o id (/pedido/<id> → /pedido); a URL real nunca vai", () => {
    const id = "0f8a1c2e-1111-4222-8333-444455556666";
    const f = fake({ path: `/pedido/${id}` });
    initGoogleAds(f.win, f.doc, ID);
    const json = JSON.stringify(entries(f.win));
    expect(entries(f.win).find((x) => x[0] === "config")![2]).toMatchObject({ page_location: `${ORIGIN}/pedido` });
    expect(entries(f.win).find((x) => x[0] === "set")![1]).toMatchObject({ page_location: `${ORIGIN}/pedido` });
    expect(json).not.toContain(id);
    const g = fake({ path: "/buscar" });
    initGoogleAds(g.win, g.doc, ID);
    const loc = (entries(g.win).find((x) => x[0] === "config")![2] as { page_location: string }).page_location;
    expect(loc).toBe(`${ORIGIN}/buscar`);
    expect(loc).not.toMatch(/[?#]/);
  });
  it("page_referrer: da própria loja só página da lista; de fora ou de página fora da lista, só o endereço-raiz; nunca query nem token", () => {
    const casos: [string, string][] = [
      ["", ""],
      [`${ORIGIN}/p/fita-led?utm=1&gclid=abc`, `${ORIGIN}/p/fita-led`],
      [`${ORIGIN}/conta/nao-fui-eu?t=SEGREDO`, `${ORIGIN}/`],
      [`${ORIGIN}/avaliar/TOKEN-SECRETO`, `${ORIGIN}/`],
      [`${ORIGIN}/pedido/0f8a1c2e-1111-4222-8333-444455556666`, `${ORIGIN}/pedido`],
      ["https://www.google.com/search?q=fita+led+rgb", "https://www.google.com/"],
      ["isto-nao-e-url", ""],
    ];
    for (const [ref, esperado] of casos) {
      const f = fake({ path: "/p/fita-led", referrer: ref });
      initGoogleAds(f.win, f.doc, ID);
      const cfg = entries(f.win).find((x) => x[0] === "config")![2] as { page_referrer: string };
      expect(cfg.page_referrer, ref).toBe(esperado);
    }
  });
  it("o evento de compra fora da lista de páginas não sai e não marca o pedido", () => {
    const local = fakeStorage();
    const f = fake({ path: "/minha-conta/pedidos/18", local });
    expect(sendPurchaseConversion(f.win, f.doc, purchase)).toBe("invalid");
    expect(f.win.dataLayer).toBeUndefined(); expect(local.m.size).toBe(0);
    const ok = fake({ path: "/pedido/x1", local });
    expect(sendPurchaseConversion(ok.win, ok.doc, purchase)).toBe("sent");   // a marca não foi gasta antes
  });
});

describe("syncGoogleAds: troca de página (revisão do #233, A-2)", () => {
  const go = (f: ReturnType<typeof fake>, pathname: string, consent: "granted" | "denied" = "granted") => {
    f.win.location = { ...f.win.location!, pathname };
    let reloads = 0;
    const r = syncGoogleAds(f.win, f.doc, { pathname, consent, conversionId: ID, reload: () => { reloads++; } });
    return { r, reloads };
  };
  it("carrinho → checkout com a etiqueta já carregada: manda RECARREGAR (o script sai da memória antes do formulário)", () => {
    const f = fake({ path: "/carrinho" });
    expect(go(f, "/carrinho").r).toBe("loaded");
    expect(isGoogleAdsActive(f.win)).toBe(true);
    const x = go(f, "/checkout");
    expect(x).toEqual({ r: "reloaded", reloads: 1 });
  });
  it("o mesmo vale para a conta, o login e links de e-mail (navegação interna para fora da lista)", () => {
    for (const para of ["/minha-conta/dados", "/entrar", "/conta/nao-fui-eu", "/meus-pedidos", "/avaliar/TOKEN"]) {
      const f = fake({ path: "/p/fita-led" });
      go(f, "/p/fita-led");
      expect(go(f, para), para).toEqual({ r: "reloaded", reloads: 1 });
    }
  });
  it("entrar direto no checkout (carga completa): nada carrega e nada recarrega (sem laço)", () => {
    const f = fake({ path: "/checkout" });
    expect(go(f, "/checkout")).toEqual({ r: "idle", reloads: 0 });
    expect(f.win.dataLayer).toBeUndefined(); expect(f.scripts).toHaveLength(0);
  });
  it("dentro da lista: sem consentimento nada carrega; com consentimento carrega uma vez só, mesmo trocando de página", () => {
    const f = fake({ path: "/" });
    expect(go(f, "/", "denied").r).toBe("idle"); expect(f.scripts).toHaveLength(0);
    expect(go(f, "/", "granted").r).toBe("loaded");
    expect(go(f, "/c/fitas").reloads).toBe(0); expect(go(f, "/p/fita-led").reloads).toBe(0);
    expect(f.scripts).toHaveLength(1);
  });
});

describe("N-1: documento que nasceu fora da lista e marca só depois que o Google carregou", () => {
  const go = (f: ReturnType<typeof fake>, pathname: string, consent: "granted" | "denied" = "granted") => {
    f.win.location = { ...f.win.location!, pathname };
    let reloads = 0;
    const r = syncGoogleAds(f.win, f.doc, { pathname, consent, conversionId: ID, reload: () => { reloads++; } });
    return { r, reloads };
  };
  it("nasceu no /checkout (CSP sem o Google) e o redirect leva ao /pedido SEM nova carga: recarrega, sem carregar nem marcar nada", () => {
    const local = fakeStorage();
    const f = fake({ path: "/checkout", local });
    expect(go(f, "/checkout")).toEqual({ r: "idle", reloads: 0 });
    expect(go(f, "/pedido/0f8a1c2e-1111-4222-8333-444455556666")).toEqual({ r: "reloaded", reloads: 1 });
    expect(f.win.dataLayer).toBeUndefined(); expect(f.scripts).toHaveLength(0);
    // o evento (que roda antes, no mesmo ciclo) também não sai nem marca nada neste documento
    expect(sendPurchaseConversion(f.win, f.doc, purchase)).toBe("invalid");
    expect(local.m.size).toBe(0);
  });
  it("usa a entrada de navegação do navegador quando existe (o documento nasceu no /checkout, mesmo que o 1º componente monte depois)", () => {
    const f = fake({ path: "/pedido/x1" });
    f.win.performance = { getEntriesByType: () => [{ name: `${ORIGIN}/checkout?x=1` }] };
    expect(go(f, "/pedido/x1")).toEqual({ r: "reloaded", reloads: 1 });
    expect(f.scripts).toHaveLength(0);
  });
  it("depois da recarga o documento nasce no /pedido: carrega e a venda é contada", () => {
    const f = fake({ path: "/pedido/x1" });
    expect(go(f, "/pedido/x1")).toEqual({ r: "loaded", reloads: 0 });
    expect(sendPurchaseConversion(f.win, f.doc, purchase)).toBe("sent");
  });
  it("sem consentimento o documento que nasceu fora não recarrega à toa", () => {
    const f = fake({ path: "/checkout" });
    go(f, "/checkout");
    expect(go(f, "/pedido/x1", "denied")).toEqual({ r: "idle", reloads: 0 });
  });
  it("o Google ainda não carregou (ou nunca carrega): a marca que sobrevive à recarga NÃO é gravada", () => {
    const local = fakeStorage(), session = fakeStorage();
    const f = fake({ path: "/pedido/x1", local, session });
    expect(sendPurchaseConversion(f.win, f.doc, purchase)).toBe("sent");
    expect(local.m.size).toBe(0); expect(session.m.size).toBe(0);       // script ainda baixando
    // a CSP/um bloqueador barra o script: nada fica marcado; uma carga depois, com o Google liberado, ainda conta a venda
    blocked(f);
    expect(local.m.size).toBe(0); expect(session.m.size).toBe(0);
    const depois = fake({ path: "/pedido/x1", local, session });
    expect(sendPurchaseConversion(depois.win, depois.doc, purchase)).toBe("sent");
    loaded(depois);
    expect(local.m.size).toBe(1); expect(session.m.size).toBe(1);        // agora sim: já medida
    const outra = fake({ path: "/pedido/x1", local, session });
    expect(sendPurchaseConversion(outra.win, outra.doc, purchase)).toBe("duplicate");
  });
  it("script já barrado nesta página: o evento não sai e não marca", () => {
    const local = fakeStorage();
    const f = fake({ path: "/pedido/x1", local });
    expect(initGoogleAds(f.win, f.doc, ID)).toBe(true);
    blocked(f);
    expect(sendPurchaseConversion(f.win, f.doc, purchase)).toBe("invalid");
    expect(local.m.size).toBe(0);
    expect(entries(f.win).filter((x) => x[0] === "event")).toHaveLength(0);
  });
  it("script que carrega depois do envio grava a marca no onload", () => {
    const local = fakeStorage();
    const f = fake({ path: "/pedido/x1", local });
    sendPurchaseConversion(f.win, f.doc, purchase);
    expect(local.m.size).toBe(0);
    loaded(f);
    expect([...local.m.keys()]).toEqual([`infinity_ads_conv_${TXN}`]);
    expect(sendPurchaseConversion(f.win, f.doc, purchase)).toBe("duplicate");   // e a mesma janela continua sem repetir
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
    expect(kinds).toEqual(["consent-default", "consent-update", "js", "set", "config", "event"]);
  });
  it("recarregar a página (mesma janela, outra montagem) não conta de novo", () => {
    const local = fakeStorage();
    const a = fake({ local });
    expect(sendPurchaseConversion(a.win, a.doc, purchase)).toBe("sent");
    expect(sendPurchaseConversion(a.win, a.doc, purchase)).toBe("duplicate");    // 2ª montagem (Strict Mode / refresh)
    loaded(a);                                                                    // o Google carregou: só agora a marca sobrevive à recarga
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
    // nada de gtag('set', 'user_data', …): sem "conversões avançadas" nesta etapa — o único `set` é a página saneada
    expect(entries(f.win).filter((x) => x[0] === "set").every((x) => Object.keys(x[1] as object).sort().join() === "page_location,page_referrer")).toBe(true);
  });
});

describe("revokeGoogleAds (recusar depois de aceitar)", () => {
  it("nega o consentimento, apaga os cookies do Google e as marcas de pedido já medido", () => {
    const local = fakeStorage(), session = fakeStorage();
    const f = fake({ local, session, path: "/pedido/x1" });
    sendPurchaseConversion(f.win, f.doc, purchase); loaded(f);
    local.setItem("outra_chave", "1");
    expect([...local.m.keys()].some((k) => k.startsWith("infinity_ads_conv_"))).toBe(true);
    revokeGoogleAds(f.win, f.doc);
    expect([...local.m.keys()]).toEqual(["outra_chave"]); expect(session.m.size).toBe(0);
    expect(entries(f.win).at(-1)).toEqual(["consent", "update", { ad_storage: "denied", ad_user_data: "denied", ad_personalization: "denied", analytics_storage: "denied" }]);
    expect(f.cookieWrites.length).toBeGreaterThan(0);
  });
  it("armazenamento bloqueado: não quebra", () => {
    const f = fake({ local: fakeStorage(true), session: fakeStorage(true) });
    expect(() => revokeGoogleAds(f.win, f.doc)).not.toThrow();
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
