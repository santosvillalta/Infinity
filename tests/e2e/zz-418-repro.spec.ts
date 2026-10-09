// TEMPORÁRIO (investigação controlada do React #418) — remover após a investigação. NÃO faz parte da suíte.
// Reproduz navegações em /minha-conta/pedidos e /minha-conta/pedidos/[n] sob CPU throttling (CDP), rede lenta (CDP)
// e carga simultânea no servidor (requisições HTTP paralelas do próprio processo do teste). Um único login; os
// contextos seguintes reutilizam a sessão (storageState) para não acionar o limite de tentativas de login.
import { appendFileSync, mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { test, type BrowserContext, type Page } from "@playwright/test";
import { E2E_ACCOUNTS, E2E_STAFF } from "../../scripts/e2e/accounts";

const RUN_DIR = process.env.RUN_DIR!;                       // e2e-artifacts/418-investigation/<run-id>
const MAX_NAV = Number(process.env.MAX_NAV ?? 500);
const STOP_AT = 3;
const EMAIL = "fabio.teste@exemplo.com";
const MODE = (process.env.MODE ?? "cliente") as "cliente" | "admin";
const FIXED = process.env.FIXED === "1";
const BASE = process.env.E2E_BASE_URL!;

type Profile = { id: string; cpu: number; net: null | { latency: number; downKbps: number; upKbps: number }; load: number };
// matriz de condições (lentidão é MECANISMO de reprodução, não hipótese de causa)
const PROFILES: Profile[] = [
  { id: "p0-baseline", cpu: 1, net: null, load: 0 },
  { id: "p1-load8", cpu: 1, net: null, load: 8 },
  { id: "p2-cpu4", cpu: 4, net: null, load: 0 },
  { id: "p3-cpu4-load8", cpu: 4, net: null, load: 8 },
  { id: "p4-net-slow", cpu: 1, net: { latency: 150, downKbps: 400, upKbps: 200 }, load: 0 },
  { id: "p5-net-slow-load8", cpu: 1, net: { latency: 150, downKbps: 400, upKbps: 200 }, load: 8 },
  { id: "p6-cpu6-net-mid", cpu: 6, net: { latency: 60, downKbps: 1500, upKbps: 750 }, load: 0 },
  { id: "p7-cpu6-net-mid-load12", cpu: 6, net: { latency: 60, downKbps: 1500, upKbps: 750 }, load: 12 },
  { id: "p8-cpu2-load16", cpu: 2, net: null, load: 16 },
  { id: "p9-cpu4-net-slow-load12", cpu: 4, net: { latency: 150, downKbps: 400, upKbps: 200 }, load: 12 },
];

// ---- carga simultânea no servidor: N "workers" fazendo GET das mesmas páginas com a sessão do cliente
function startLoad(n: number, cookie: string, urls: string[]) {
  let stop = false; let done = 0; let failed = 0; let totalMs = 0; let inflight = 0;
  const worker = async (k: number) => {
    let j = k;
    while (!stop) {
      const u = urls[j++ % urls.length]; const t = Date.now(); inflight++;
      try { const r = await fetch(BASE + u, { headers: { cookie }, redirect: "manual" }); await r.arrayBuffer(); if (r.status >= 400) failed++; }
      catch { failed++; }
      finally { inflight--; done++; totalMs += Date.now() - t; }
    }
  };
  const ps = Array.from({ length: n }, (_, k) => worker(k));
  return { stats: () => ({ workers: n, requests: done, failed, avgMs: done ? Math.round(totalMs / done) : 0, inflight }), end: async () => { stop = true; await Promise.all(ps); } };
}

const INIT = () => {
  const w = window as unknown as { __mut: string[]; __errs: string[] };
  const log: string[] = []; w.__mut = log; w.__errs = [];
  const t0 = performance.now();
  const desc = (n: Node | null) => !n ? "null" : n.nodeType === 1 ? `<${(n as Element).tagName.toLowerCase()}${(n as Element).id ? "#" + (n as Element).id : ""}>` : n.nodeType === 3 ? `#text(${JSON.stringify((n.textContent ?? "").slice(0, 40))})` : `#${n.nodeName}`;
  const wrap = (proto: object, name: string) => {
    const orig = (proto as Record<string, (...a: unknown[]) => unknown>)[name];
    (proto as Record<string, unknown>)[name] = function (this: Node, ...args: unknown[]) {
      if (this.isConnected && log.length < 400) log.push(`${(performance.now() - t0).toFixed(0)}ms ${document.readyState} ${name} on ${desc(this)} :: ${args.map((a) => a instanceof Node ? desc(a) : String(a).slice(0, 40)).join(", ")}`);
      return orig.apply(this, args);
    };
  };
  for (const n of ["appendChild", "insertBefore", "removeChild", "replaceChild"]) wrap(Node.prototype, n);
  for (const n of ["append", "prepend", "before", "after", "remove", "replaceWith"]) wrap(Element.prototype, n);
  document.addEventListener("readystatechange", () => log.push(`${(performance.now() - t0).toFixed(0)}ms readyState=${document.readyState}`));
  window.addEventListener("error", (e) => { log.push(`${(performance.now() - t0).toFixed(0)}ms ${document.readyState} ERROR ${String(e.message).slice(0, 80)}`); w.__errs.push(`${e.message}\n${(e.error as Error | undefined)?.stack ?? ""}`); });
};

const ACTIVE = process.env.PROFILE ? PROFILES.filter((p) => p.id === process.env.PROFILE) : PROFILES;

test("418: reprodução controlada", async ({ browser }) => {
  test.setTimeout(4 * 60 * 60_000);
  mkdirSync(RUN_DIR, { recursive: true });
  const NAVLOG = path.join(RUN_DIR, "navigations.csv");
  writeFileSync(NAVLOG, "n,ts,mode,profile,cpu,latency,downKbps,load,url,status,dcl_ms,load_ms,resp_end_ms,html_bytes,err418,hostReplays,hostReplaysHydrating,loadReqs,loadAvgMs\n");

  // 1 login só; sessão reaproveitada
  const loginCtx = await browser.newContext({ viewport: { width: 1280, height: 900 }, locale: "pt-BR" });
  const lp = await loginCtx.newPage();
  let orders: string[]; let listUrl: string;
  if (MODE === "admin") {
    await lp.goto("/admin/login");
    await lp.getByLabel(/e-mail/i).fill(E2E_STAFF.admin.email); await lp.getByLabel(/senha/i).fill(E2E_STAFF.admin.password);
    await lp.getByRole("button", { name: /entrar/i }).click(); await lp.waitForURL(/\/admin(\?.*)?$/, { timeout: 120_000 });
    listUrl = "/admin/pedidos"; await lp.goto(listUrl);
    orders = [...new Set(await lp.locator('a[href^="/admin/pedidos/"]').evaluateAll((as) => as.map((a) => a.getAttribute("href")!)))].filter((h) => /\/admin\/pedidos\/[0-9a-f-]{36}$/.test(h));
  } else {
    await lp.goto("/entrar");
    await lp.getByLabel("E-mail").fill(EMAIL); await lp.getByLabel("Senha", { exact: true }).fill(E2E_ACCOUNTS[EMAIL as keyof typeof E2E_ACCOUNTS]);
    await lp.getByRole("button", { name: "Entrar", exact: true }).click(); await lp.waitForURL(/\/minha-conta/);
    listUrl = "/minha-conta/pedidos"; await lp.goto(listUrl);
    orders = [...new Set(await lp.locator('a[href^="/minha-conta/pedidos/"]').evaluateAll((as) => as.map((a) => a.getAttribute("href")!)))].filter((h) => /\/minha-conta\/pedidos\/\d+$/.test(h));
  }
  const state = await loginCtx.storageState();
  const cookie = state.cookies.map((c) => `${c.name}=${c.value}`).join("; ");
  await loginCtx.close();
  const targets = [listUrl, ...orders.slice(0, 4)];
  writeFileSync(path.join(RUN_DIR, "setup.json"), JSON.stringify({ startedAt: new Date().toISOString(), mode: MODE, fixed: FIXED, targets, profiles: ACTIVE, maxNav: MAX_NAV, base: BASE }, null, 2));

  let n = 0; const hits: { sig: string; dir: string }[] = [];
  const perProfile = Math.ceil(MAX_NAV / ACTIVE.length);
  outer: for (const prof of ACTIVE) {
    const load = prof.load ? startLoad(prof.load, cookie, targets) : null;
    let inProfile = 0;
    while (inProfile < perProfile) {
      const ctx: BrowserContext = await browser.newContext({ viewport: { width: 1280, height: 900 }, locale: "pt-BR", storageState: state });
      await ctx.tracing.start({ snapshots: true, screenshots: false });
      const page: Page = await ctx.newPage();
      await page.addInitScript(INIT);
      const cdp = await ctx.newCDPSession(page);
      await cdp.send("Emulation.setCPUThrottlingRate", { rate: prof.cpu });
      await cdp.send("Network.enable");
      if (prof.net) await cdp.send("Network.emulateNetworkConditions", { offline: false, latency: prof.net.latency, downloadThroughput: prof.net.downKbps * 128, uploadThroughput: prof.net.upKbps * 128 });
      let errs: string[] = []; let console_: string[] = []; let docHtml = ""; let docStatus = 0;
      page.on("pageerror", (e) => errs.push(`${e.message}\n${e.stack ?? ""}`));
      page.on("console", (m) => console_.push(`[${m.type()}] ${m.text().slice(0, 1000)}`));
      page.on("response", async (r) => { if (r.request().resourceType() === "document" && r.request().frame() === page.mainFrame()) { docStatus = r.status(); try { docHtml = await r.text(); } catch { /* redirect */ } } });
      let hitInCtx = false;
      for (const u of [targets[0], targets[1 + (inProfile % (targets.length - 1))], targets[0], targets[1 + ((inProfile + 1) % (targets.length - 1))]]) {
        if (inProfile >= perProfile || n >= MAX_NAV) break;
        errs = []; console_ = []; docHtml = ""; docStatus = 0;
        await page.goto(u, { timeout: 120_000 });
        await page.waitForLoadState("load").catch(() => {});
        await page.waitForTimeout(300);                   // erros recuperáveis da hidratação chegam logo após o commit
        n++; inProfile++;
        const timing = await page.evaluate(() => { const e = performance.getEntriesByType("navigation")[0] as PerformanceNavigationTiming | undefined; return e ? { dcl: Math.round(e.domContentLoadedEventEnd), load: Math.round(e.loadEventEnd), responseEnd: Math.round(e.responseEnd), ttfb: Math.round(e.responseStart), transfer: e.transferSize } : null; }).catch(() => null);
        const is418 = errs.some((e) => e.includes("418"));
        const rh = await page.evaluate(() => { const w = window as unknown as { __rh?: number; __rhh?: number }; return [w.__rh ?? 0, w.__rhh ?? 0]; }).catch(() => [-1, -1]);
        const ls = load?.stats() ?? { requests: 0, avgMs: 0 };
        appendFileSync(NAVLOG, [n, new Date().toISOString(), MODE, prof.id, prof.cpu, prof.net?.latency ?? 0, prof.net?.downKbps ?? 0, prof.load, u, docStatus, timing?.dcl ?? "", timing?.load ?? "", timing?.responseEnd ?? "", docHtml.length, is418 ? 1 : 0, rh[0], rh[1], ls.requests, ls.avgMs].join(",") + "\n");
        if (errs.length && !is418) appendFileSync(path.join(RUN_DIR, "other-errors.log"), `${n} ${u}\n${errs.join("\n")}\n\n`);
        if (!is418) continue;
        // ---- OCORRÊNCIA: preserva tudo num diretório próprio
        const dir = path.join(RUN_DIR, `hit-${String(hits.length + 1).padStart(2, "0")}-nav${n}`); mkdirSync(dir, { recursive: true });
        const hm = await page.evaluate(() => (window as unknown as { __hm?: unknown }).__hm ?? null).catch((e) => `evaluate failed: ${e}`);
        const mut = await page.evaluate(() => (window as unknown as { __mut?: string[] }).__mut ?? []).catch(() => []);
        const winErrs = await page.evaluate(() => (window as unknown as { __errs?: string[] }).__errs ?? []).catch(() => []);
        const clientDom = await page.evaluate(() => document.documentElement.outerHTML).catch(() => "");
        writeFileSync(path.join(dir, "meta.json"), JSON.stringify({ ts: new Date().toISOString(), runDir: RUN_DIR, test: "zz-418-repro", nav: n, url: page.url(), requested: u, profile: prof, cdp: { cpuThrottlingRate: prof.cpu, network: prof.net }, serverLoad: load?.stats() ?? null, docStatus, timing, pageErrors: errs, windowErrors: winErrs }, null, 2));
        writeFileSync(path.join(dir, "react-hm.json"), JSON.stringify(hm, null, 2));
        writeFileSync(path.join(dir, "console.log"), console_.join("\n"));
        writeFileSync(path.join(dir, "mutations.log"), mut.join("\n"));
        writeFileSync(path.join(dir, "server.html"), docHtml);
        writeFileSync(path.join(dir, "client-dom-after.html"), clientDom);
        await page.screenshot({ path: path.join(dir, "screenshot.png"), fullPage: true }).catch(() => {});
        const arr = Array.isArray(hm) ? hm as { path?: string; next?: string }[] : [];
        const sig = arr.map((h) => `${h.path} || ${(h.next ?? "").slice(0, 80)}`).join(" ## ");
        hits.push({ sig, dir }); hitInCtx = true;
        console.log(`HIT ${hits.length} nav=${n} ${prof.id} ${u}\n  ${sig.slice(0, 300)}`);
        break;
      }
      await ctx.tracing.stop(hitInCtx ? { path: path.join(hits[hits.length - 1].dir, "trace.zip") } : undefined);
      await ctx.close();
      // pára com 3 ocorrências de assinatura equivalente
      const counts = new Map<string, number>(); for (const h of hits) counts.set(h.sig, (counts.get(h.sig) ?? 0) + 1);
      if ((!FIXED && [...counts.values()].some((c) => c >= STOP_AT)) || n >= MAX_NAV) { await load?.end(); break outer; }
    }
    if (load) { appendFileSync(path.join(RUN_DIR, "load-stats.log"), `${prof.id} ${JSON.stringify(load.stats())}\n`); await load.end(); }
  }
  writeFileSync(path.join(RUN_DIR, "summary.json"), JSON.stringify({ finishedAt: new Date().toISOString(), navigations: n, hits }, null, 2));
  console.log(`NAVS=${n} HITS=${hits.length}`);
});
