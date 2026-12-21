import { execFileSync } from "node:child_process";
import path from "node:path";
import { expect, test, type Locator, type Page } from "@playwright/test";

/**
 * Arq 49 / R-221 — preço cortado e selo da parceria (docs/03-funcionalidades/LINK_PARCEIRO.md §17). RGBTech: 10%, criada pela migration.
 * Prova pela tela: com o link, início, catálogo, busca, produto, caixa fixa, carrinho e checkout mostram o MESMO valor; sem o link nada muda.
 * Centavos, vários % e o pedido gravado: tests/db/arq49-preco-parceria.test.ts.
 */
const PIXEL = "/p/pixel-led-p3-9-outdoor";
const cents = (s: string) => Number(s.replace(/[^\d]/g, ""));
/** "de R$ X por R$ Y" → [X, Y]; confere que é 10% com o arredondamento do motor. */
async function deal(tag: Locator) {
  const values = ((await tag.textContent()) ?? "").match(/R\$\s*[\d.]+,\d{2}/g)!.map(cents);
  expect(values).toHaveLength(2);
  expect(values[1]).toBe(values[0] - Math.round(values[0] / 10));
  return { full: values[0], final: values[1] };
}
const open = async (page: Page, url: string) => { await page.goto(url); await page.waitForLoadState("networkidle"); };
const viaLink = (page: Page, to: string) => open(page, `/parceiro/rgbtech?para=${encodeURIComponent(to)}`);
const card = (page: Page) => page.locator("main").locator("li, article").filter({ has: page.locator(`a[href="${PIXEL}"]`) }).first();
const noSideScroll = async (page: Page) => expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
async function addPack(page: Page) {
  await page.getByRole("radio", { name: /^100 unidades/ }).check();
  await page.getByRole("button", { name: /Adicionar ao carrinho/ }).first().click();
  await expect(page.getByText(/Adicionado ao carrinho/)).toBeVisible();
}

for (const [device, viewport] of [["computador", { width: 1366, height: 768 }], ["celular", { width: 390, height: 844 }]] as const) {
  test.describe(`preço da parceria (${device})`, () => {
    test.use({ viewport });

    test("com o link: início, catálogo, busca, produto, carrinho e checkout com o mesmo preço cortado", async ({ page }) => {
      await viaLink(page, "/");
      await expect(page.getByTestId("faixa-parceiro").getByTestId("selo-parceria")).toBeVisible();
      await expect(page.locator("main").getByTestId("preco-parceria").first()).toBeVisible();
      await noSideScroll(page);
      const seen: number[] = [];
      for (const url of ["/c", "/buscar?q=pixel"]) {
        await open(page, url);
        await expect(card(page).getByTestId("selo-parceria")).toBeVisible();
        seen.push((await deal(card(page).getByTestId("preco-parceria"))).final);
        await noSideScroll(page);
      }
      expect(seen[0]).toBe(seen[1]);

      await open(page, PIXEL);
      const main = page.getByTestId("preco-parceiro");
      await expect(main).toContainText("Preço com a parceria RGBTech (10%)");
      await expect(main).toContainText(/Você economiza R\$/);
      await page.getByRole("radio", { name: /^100 unidades/ }).check();
      const hero = await deal(page.getByTestId("caixa-compra").getByTestId("preco-parceria").first());
      await noSideScroll(page);
      await addPack(page);

      await open(page, "/carrinho");
      const line = await deal(page.locator("main").getByTestId("preco-parceria").first());
      expect(line).toEqual(hero);                                                                     // produto = carrinho
      await open(page, "/checkout");
      if (device === "celular") await page.locator("summary, button").filter({ hasText: /resumo/i }).first().click();
      expect(await deal(page.getByTestId("preco-parceria").filter({ visible: true }).first())).toEqual(hero);   // = checkout
      await noSideScroll(page);
    });

    test("sem o link: nenhum preço cortado, nenhum selo, HTML e JSON-LD sem o parceiro; resposta não vai para cache compartilhado", async ({ page }) => {
      for (const url of ["/", "/c", "/buscar?q=pixel", PIXEL, "/carrinho"]) {
        const res = await page.goto(url);
        const html = await res!.text();
        expect(html, url).not.toMatch(/data-testid="(preco-parceria|selo-parceria|preco-parceiro|faixa-parceiro)"/);
        expect(html, url).not.toContain("RGBTech");
        expect(res!.headers()["cache-control"] ?? "", url).toMatch(/no-store|private/);
      }
    });

    test("com e sem o link: metadados, JSON-LD, feed e mapa do site idênticos", async ({ browser }) => {
      const read = async (link: boolean) => {
        const ctx = await browser.newContext({ viewport }); const p = await ctx.newPage();
        if (link) await viaLink(p, PIXEL); else await open(p, PIXEL);
        await expect(p.getByTestId("faixa-parceiro")).toHaveCount(link ? 1 : 0);
        await p.waitForSelector('meta[property="og:title"]', { state: "attached" });                // o Next entrega os metadados em partes (às vezes fora do <head>)
        const out = { ld: await p.locator('script[type="application/ld+json"]').allTextContents(), title: await p.title(),
          meta: await p.locator("meta[name], meta[property]").evaluateAll((m) => m.map((x) => x.outerHTML.replace(/nonce="[^"]*"/, "")).sort()),
          feed: (await (await ctx.request.get("/feeds/google-merchant.xml")).text()).match(/<g:(sale_)?price>[^<]*/g), map: (await (await ctx.request.get("/sitemap.xml")).text()).includes("parceiro") };
        await ctx.close(); return out;
      };
      expect(await read(true)).toEqual(await read(false));
    });

    test("cupom maior no lugar: os preços voltam ao cheio em todas as telas, e a faixa não diz o contrário", async ({ page }) => {
      await viaLink(page, PIXEL); await addPack(page);
      await open(page, "/carrinho");
      await page.getByText("Tenho um cupom de desconto").first().click();
      await page.getByLabel("Código do cupom").first().fill("E2E-MAIOR15");
      await page.getByRole("button", { name: "Aplicar" }).first().click();
      await expect(page.getByTestId("linha-desconto").first()).toContainText("Desconto (cupom E2E-MAIOR15)", { timeout: 30_000 });
      for (const url of ["/carrinho", "/c", PIXEL, "/"]) {
        await open(page, url);
        await expect(page.getByTestId("preco-parceria")).toHaveCount(0);
        await expect(page.getByTestId("faixa-parceiro")).toContainText("Bem-vindo, cliente RGBTech!");
        await expect(page.getByTestId("faixa-parceiro")).not.toContainText("já aparecem");
      }
    });
  });
}

test("r252 P-2: ao mudar a quantidade com o servidor lento, 'por pacote' nunca divide o total antigo pela quantidade nova", async ({ page }) => {
  await viaLink(page, PIXEL);
  await page.getByRole("radio", { name: /^100 unidades/ }).check(); await page.waitForLoadState("networkidle");
  const box = page.getByTestId("caixa-compra"); const { full, final } = await deal(box.getByTestId("preco-parceria").first());
  let held = 0;
  await page.route((u) => u.pathname === PIXEL, async (r) => { if (r.request().method() === "POST") { held++; await new Promise((ok) => setTimeout(ok, 2_500)); } await r.continue(); });
  await box.getByRole("button", { name: /Aumentar/ }).click();
  const each = async () => cents(((await box.textContent()) ?? "").match(/R\$\s*[\d.]+,\d{2}(?= por pacote)/)![0]);
  await expect(box).toContainText(/por pacote/);
  expect(held).toBe(1);                                                                              // a resposta ainda está presa
  expect(Math.abs((await each()) - final)).toBeLessThanOrEqual(1);
  await expect.poll(async () => (await deal(box.getByTestId("preco-parceria").first())).full, { timeout: 15_000 }).toBeGreaterThan(full);
  expect(Math.abs((await each()) - final)).toBeLessThanOrEqual(1);
});

test.describe("botão do WhatsApp e barras fixas do produto", () => {
  // número FICTÍCIO só enquanto roda (o banco de teste nasce sem número, e sem número não há botão) — o mesmo caminho do balao-whatsapp-produto
  const fx = (...args: string[]) => execFileSync(process.execPath, [path.resolve("node_modules/tsx/dist/cli.mjs"), "--tsconfig", "tsconfig.json", "scripts/e2e/whatsapp-number.ts", ...args], { env: process.env }).toString();
  let before = "[CONFIGURAR_WHATSAPP]";
  test.beforeAll(() => { before = (JSON.parse(fx("set").trim().split("\n").pop()!) as { anterior: string }).anterior; });
  test.afterAll(() => { fx("restore", before); });
  const overlap = async (a: Locator, b: Locator) => {
    const [p, q] = [await a.boundingBox(), await b.boundingBox()]; if (!p || !q) return false;
    return p.x < q.x + q.width && q.x < p.x + p.width && p.y < q.y + q.height && q.y < p.y + p.height;
  };
  for (const viewport of [{ width: 820, height: 1180 }, { width: 1024, height: 768 }, { width: 1280, height: 720 }, { width: 1366, height: 768 }, { width: 1920, height: 1080 }]) {
    test(`${viewport.width}×${viewport.height}: o botão não encosta na caixa de compra, no começo nem na versão compacta`, async ({ browser }) => {
      const ctx = await browser.newContext({ viewport }); const page = await ctx.newPage();
      await viaLink(page, PIXEL);
      const fab = page.getByRole("link", { name: "Falar no WhatsApp" }); await expect(fab).toBeVisible();
      const box = page.getByTestId("caixa-compra");
      for (const y of [0, 300, 700, 1200, 2000]) {
        await page.evaluate((v) => window.scrollTo(0, v), y); await page.waitForTimeout(250);
        expect(await overlap(fab, box), `caixa, rolagem ${y}`).toBe(false);
        const compact = page.getByTestId("caixa-compacta");
        if (await compact.count()) { expect(await overlap(fab, compact), `compacta, rolagem ${y}`).toBe(false); await expect(compact.getByTestId("preco-parceria")).toBeVisible(); }
      }
      await ctx.close();
    });
  }
  // r252 P-1: vale para TODO visitante, com ou sem o link — o aviso de estatística/cookies é um cartão no mesmo canto
  for (const viewport of [{ width: 820, height: 1180 }, { width: 1366, height: 768 }]) {
    test(`${viewport.width}×${viewport.height}: com o aviso de estatística aberto, o botão fica acima dele (e desce quando ele fecha)`, async ({ browser }) => {
      const ctx = await browser.newContext({ viewport, storageState: { cookies: [], origins: [] } }); const page = await ctx.newPage();
      await open(page, PIXEL);
      const fab = page.getByRole("link", { name: "Falar no WhatsApp" }); const notice = page.locator(".st-stats");
      await expect(notice).toBeVisible();
      expect(await overlap(fab, notice)).toBe(false);
      const free = () => fab.evaluate((el) => { const r = el.getBoundingClientRect(); return el.contains(document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2)); });
      expect(await free(), "nada na frente do botão").toBe(true);
      expect(await overlap(fab, page.getByTestId("caixa-compra"))).toBe(false);
      const before = (await fab.boundingBox())!.y;
      await notice.getByRole("button", { name: "Entendi" }).click();
      await expect(notice).toHaveCount(0);
      await expect.poll(async () => (await fab.boundingBox())!.y).toBeGreaterThan(before);
      expect(await free()).toBe(true);
      await ctx.close();
    });
  }
  test("celular: a barra de compra mostra o preço cortado e o WhatsApp fica acima dela", async ({ browser }) => {
    for (const width of [320, 390]) {
      const ctx = await browser.newContext({ viewport: { width, height: 700 } }); const page = await ctx.newPage();
      await viaLink(page, PIXEL);
      const bar = page.locator(".st-buybar"); await expect(bar.getByTestId("preco-parceria")).toBeVisible();
      const fab = page.getByRole("link", { name: "Falar no WhatsApp" });
      await expect(fab).toBeVisible();
      expect(await overlap(fab, bar), `largura ${width}`).toBe(false);
      await noSideScroll(page); await ctx.close();
    }
  });
});
