import { mkdirSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";
import { E2E_STAFF } from "../../scripts/e2e/accounts";

/**
 * 24B.2.5 — busca inteligente (loja + painel). Alvo: prévia `_test` preparada por scripts/e2e/prepare-search.ts
 * (produtos de teste publicados, vocabulário de fixture e eventos fictícios). Conta do painel = fixture do banco de teste.
 * Capturas do checkpoint em test-results/busca/*.png (1440, 1280, 390, 320).
 */
const ADMIN = E2E_STAFF.admin;
const SHOTS = "test-results/busca"; mkdirSync(SHOTS, { recursive: true });
const shot = (page: Page, name: string) => page.screenshot({ path: `${SHOTS}/${name}.png`, fullPage: true });
const noOverflow = async (page: Page) => expect(await page.evaluate((vw) => document.documentElement.scrollWidth <= vw, page.viewportSize()!.width)).toBe(true);
const main = (page: Page) => page.locator("main");

test.describe("busca — loja (desktop)", () => {
  test.use({ viewport: { width: 1280, height: 900 } });

  test("A/B/C/E/F) receiver, MRV208, mrv 208, P39, externo — resultados certos e card único por produto", async ({ page }) => {
    await page.goto("/buscar?q=receiver");
    await expect(main(page).getByRole("heading", { level: 1 })).toHaveText("Resultados para “receiver”");
    for (const n of ["Receiving card DH7508", "Receiving card Novastar MRV208-N"]) await expect(main(page).getByText(n).first()).toBeVisible();
    await shot(page, "busca-receiver-1280");
    for (const q of ["MRV208", "mrv 208"]) {
      await page.goto(`/buscar?q=${encodeURIComponent(q)}`);
      await expect(main(page).getByText("1 produto", { exact: true })).toBeVisible();
      await expect(main(page).getByText("Receiving card Novastar MRV208-N").first()).toBeVisible();
    }
    await page.goto("/buscar?q=P39");
    await expect(main(page).getByText(/Pixel.*P3\.9 outdoor/i).first()).toBeVisible();
    await expect(main(page).getByText(/P2\.9/)).toHaveCount(0);                            // outro pitch nunca aparece
    await page.goto("/buscar?q=pixel%20externo");
    await expect(main(page).locator("a[href^='/p/']").first()).toHaveAttribute("href", /outdoor/);
  });

  test("D/G) typo encontra; código errado sugere sem trocar; sem resultado tem caminhos; problema leva à manutenção", async ({ page }) => {
    await page.goto("/buscar?q=recptora");
    await expect(main(page).getByText("Receiving card DH7508").first()).toBeVisible();
    await shot(page, "busca-typo-1280");
    await page.goto("/buscar?q=mrv%20280");
    await expect(main(page).getByText("Você quis dizer")).toBeVisible();
    await expect(main(page).getByRole("link", { name: /MRV208/ })).toBeVisible();
    await expect(main(page).getByText("Não encontramos produtos para essa busca.")).toBeVisible();   // não trocou o resultado
    await page.goto("/buscar?q=processadora%20vx600");
    await expect(main(page).getByRole("link", { name: /Pedir ajuda para identificar/ })).toBeVisible();
    await shot(page, "busca-sem-resultado-1280");
    await page.goto("/buscar?q=meu%20painel%20n%C3%A3o%20acende");
    await expect(main(page).getByRole("link", { name: "Descrever o problema na manutenção" })).toBeVisible();
  });

  test("XSS: a consulta volta como TEXTO", async ({ page }) => {
    let dialog = false; page.on("dialog", async (d) => { dialog = true; await d.dismiss(); });
    await page.goto(`/buscar?q=${encodeURIComponent("<script>alert(1)</script><img src=x onerror=alert(2)>")}`);
    await expect(main(page).getByRole("heading", { level: 1 })).toContainText("<script>alert(1)</script>");
    expect(dialog).toBe(false);
    expect(await page.locator("main script:not([src])").filter({ hasText: "alert(1)" }).count()).toBe(0);
  });

  test("H) autocomplete: combobox acessível, setas/Enter/Esc, sugestões de produto/categoria/termo aprovado", async ({ page }) => {
    await page.goto("/"); await page.waitForLoadState("networkidle");
    const box = page.getByRole("combobox", { name: "Buscar produtos" }).first();
    await box.fill("rece");
    const list = page.getByRole("listbox", { name: "Sugestões de busca" }).first();
    await expect(list).toBeVisible();
    await expect(box).toHaveAttribute("aria-expanded", "true");
    await expect(list.getByRole("option", { name: /Receiving card/ }).first()).toBeVisible();
    await expect(list.getByRole("group", { name: "Categorias" })).toBeVisible();
    await shot(page, "autocomplete-1280");
    await box.press("ArrowDown");
    const active = await box.getAttribute("aria-activedescendant");
    expect(active).toBeTruthy();
    await expect(page.locator(`[id="${active}"]`)).toHaveAttribute("aria-selected", "true");
    await box.press("Escape");
    await expect(box).toHaveAttribute("aria-expanded", "false");
    await box.press("ArrowDown"); await box.press("ArrowDown");
    const beacons: string[] = [];
    await page.route("**/api/analytics", async (route) => { beacons.push(route.request().postData() ?? ""); await route.continue(); });
    await box.press("Enter");
    await page.waitForURL(/\/p\//);
    await expect.poll(() => beacons.some((b) => b.includes("search_suggestion_clicked"))).toBe(true);
    expect(beacons.join()).not.toContain("rece");                                          // o texto digitado não vai para analytics
  });

  test("corrida: resposta antiga (lenta) de “receiver” não sobrescreve “mrv208”", async ({ page }) => {
    await page.route("**/api/busca/sugestoes?q=receiver", async (route) => { await new Promise((r) => setTimeout(r, 1500)); await route.continue(); });
    await page.goto("/"); await page.waitForLoadState("networkidle");
    const box = page.getByRole("combobox", { name: "Buscar produtos" }).first();
    await box.fill("receiver");
    await page.waitForTimeout(350);                                                        // passa o debounce: pedido lento sai
    await box.fill("mrv208");
    const list = page.getByRole("listbox", { name: "Sugestões de busca" }).first();
    await expect(list.getByRole("option", { name: /MRV208/ })).toBeVisible();
    await page.waitForTimeout(1800);                                                       // a resposta antiga chegaria agora
    await expect(list.getByRole("option", { name: /DH7508/ })).toHaveCount(0);
    await expect(box).toHaveValue("mrv208");
  });

  test("eventos: busca vista com recibo e clique no resultado (sem a consulta no corpo do navegador)", async ({ page }) => {
    const bodies: string[] = [];
    await page.route("**/api/analytics", async (route) => { bodies.push(route.request().postData() ?? ""); await route.continue(); });
    await page.goto("/buscar?q=placa%20receptora"); await page.waitForLoadState("networkidle");
    await expect.poll(() => bodies.some((b) => b.includes("search_submitted") && b.includes("searchId"))).toBe(true);
    await main(page).locator("a[href^='/p/']").first().click();
    await page.waitForURL(/\/p\//);
    await expect.poll(() => bodies.some((b) => b.includes("search_result_clicked"))).toBe(true);
    expect(bodies.join()).not.toMatch(/placa receptora|"q"/);
  });

  for (const w of [1440, 768]) test(`capturas ${w}px`, async ({ page }) => {
    await page.setViewportSize({ width: w, height: 900 });
    await page.goto("/buscar?q=receiver"); await noOverflow(page); await shot(page, `busca-receiver-${w}`);
  });
});

test.describe("busca — celular", () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
  test("390 e 320: resultados e sem resultado sem overflow; autocomplete tocável e fecha", async ({ page }) => {
    for (const w of [390, 320]) {
      await page.setViewportSize({ width: w, height: 760 });
      for (const q of ["receiver", "processadora vx600", "mrv 280"]) { await page.goto(`/buscar?q=${encodeURIComponent(q)}`); await noOverflow(page); }
      await shot(page, `busca-sem-resultado-${w}`);
      await page.goto("/buscar?q=receiver"); await shot(page, `busca-receiver-${w}`);
      await page.goto("/"); await page.waitForLoadState("networkidle");
      const box = page.locator("#busca-celular");
      await box.tap(); await box.fill("rece");
      const opt = page.locator("[role=listbox]:visible [role=option]").first();
      await expect(opt).toBeVisible();
      expect((await opt.boundingBox())!.height).toBeGreaterThanOrEqual(44);
      await noOverflow(page); await shot(page, `autocomplete-${w}`);
      await page.locator("h1, h2").first().tap({ force: true });                            // toque fora fecha
      await expect(page.locator("#busca-celular")).toHaveAttribute("aria-expanded", "false");
    }
  });
});

test.describe("busca — painel", () => {
  test.use({ viewport: { width: 1440, height: 1000 } });
  test("I/J/K/L/M) painel mostra candidato, oportunidade, anomalia e insuficiente; revisar → adicionar → verificar → desfazer", async ({ page }) => {
    test.setTimeout(240_000);
    const pageErrors: string[] = [];
    page.on("pageerror", (e) => pageErrors.push(e.message.slice(0, 200)));
    page.on("console", (m) => { if (m.type() === "error" && /cannot contain a nested|cannot be a child|Hydration/.test(m.text())) pageErrors.push(m.text().slice(0, 200)); });
    await page.goto("/admin/login");
    await page.getByLabel(/e-mail/i).fill(ADMIN.email); await page.getByLabel(/senha/i).fill(ADMIN.password);
    await page.getByRole("button", { name: /entrar/i }).click();
    await page.waitForURL(/\/admin(\?.*)?$/, { timeout: 120_000 });
    await page.goto("/admin/busca", { timeout: 120_000 });
    await expect(page.getByRole("heading", { name: "Busca inteligente" })).toBeVisible();
    await expect(page.getByRole("heading", { name: /Possível alias: “cartao rx”/ })).toBeVisible();                           // J
    await expect(page.getByRole("heading", { name: /“controladora” leva a/ })).toBeVisible();                                 // hipótese, não sinônimo
    await expect(page.getByRole("heading", { name: /Possível oportunidade: “processadora vx600”/ })).toBeVisible();           // K
    await expect(page.getByRole("heading", { name: /Possível problema na busca no celular/ })).toBeVisible();                 // L
    await expect(page.getByText(/“xpto”:/)).toBeVisible();                                               // M: só "dados insuficientes"
    await expect(page.getByText(/banana/)).toHaveCount(0);
    await shot(page, "admin-busca-1440");
    await page.setViewportSize({ width: 1280, height: 1000 }); await shot(page, "admin-busca-1280");
    await page.setViewportSize({ width: 390, height: 844 }); await noOverflow(page); await shot(page, "admin-busca-390");
    await page.setViewportSize({ width: 1440, height: 1000 });

    await page.goto("/admin/busca/termo?q=cartao%20rx");                                                  // I: drill-down
    await expect(page.getByRole("heading", { name: "Busca: “cartao rx”" })).toBeVisible();
    await expect(page.getByText("placa receptora").first()).toBeVisible();
    await shot(page, "admin-termo-cartao-rx-1440");
    await page.getByRole("button", { name: "Adicionar termo e verificar a busca" }).click();
    await expect(page.getByText(/Termo adicionado e verificado/)).toBeVisible({ timeout: 60_000 });
    await page.goto("/buscar?q=cart%C3%A3o%20rx");
    await expect(page.locator("main").getByText("Receiving card DH7508").first()).toBeVisible();
    // desfaz (a prévia volta ao estado inicial; o histórico fica)
    await page.goto("/admin/busca");
    const row = page.getByRole("table", { name: "Vocabulário da busca" }).getByRole("row").filter({ hasText: "cartao rx" }).first();
    await row.getByRole("button", { name: "Desativar" }).click();
    await expect(page.getByText(/Termo desativado/)).toBeVisible({ timeout: 60_000 });
    expect(pageErrors).toEqual([]);                                                        // sem erro de hidratação/HTML inválido
  });
});
