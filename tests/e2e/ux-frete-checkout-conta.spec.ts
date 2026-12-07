import { expect, test, type Page } from "@playwright/test";
import { E2E_ACCOUNTS } from "../../scripts/e2e/accounts";

/**
 * Arq 45 (docs/03-funcionalidades/UX_FRETE_CHECKOUT_CONTA.md; pedidos do dono de 06/12/2026), tamanho de celular:
 *  - "Calcular frete" leva às opções (com foco) e, faltando CEP/campo, ao PRIMEIRO campo com problema, fora do cabeçalho fixo e da barra de compra;
 *  - o /checkout abre no topo (scrollY 0, título e etapas à vista) vindo do "Comprar agora" e do carrinho;
 *  - sem rolagem lateral em /minha-conta, /minha-conta/pedidos, /checkout, no carrinho e no produto, em 375 e 390 px.
 * Só comportamento de tela: nenhum pedido, preço ou cobrança é criado (o carrinho é de visitante, só no banco de teste).
 * Dados: prepare-db + prepare-preview + prepare-accounts (pixel com packs e estoque; Dora com um pedido entregue e senha).
 */
const PIXEL = "/p/pixel-led-p3-9-outdoor";
const PHONE = { width: 390, height: 844 };

async function open(page: Page, href: string) { await page.goto(href); await page.waitForLoadState("networkidle"); }   // clique só depois da hidratação
/** a parte de cima do elemento está dentro da janela e abaixo do cabeçalho fixo (não coberto por ele nem pela barra de baixo) */
const visibleBelowHeader = (page: Page, sel: string) => page.evaluate((s) => {
  const el = document.querySelector(s) as HTMLElement | null; if (!el) return false;
  const r = el.getBoundingClientRect(); const header = document.querySelector("header")!.getBoundingClientRect().bottom;
  const bar = document.querySelector(".st-buybar")?.getBoundingClientRect().top ?? innerHeight;
  return r.top >= header - 1 && r.bottom <= Math.min(innerHeight, bar) + 1;
}, sel);
const focused = (page: Page) => page.evaluate(() => { const a = document.activeElement as HTMLElement | null; return a ? `${a.tagName}|${a.getAttribute("aria-label") ?? ""}|${a.id}` : ""; });
async function addPixel(page: Page) {
  await open(page, PIXEL);
  await page.getByRole("button", { name: /Adicionar ao carrinho/ }).first().click();
  await expect(page.getByText(/Adicionado ao carrinho/)).toBeVisible();
}
const noOverflowX = async (page: Page) => expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
/** Mais forte (a do conta.spec): sem rolagem lateral E nenhum elemento visível do <main> passa da borda (scrollWidth sozinho não pega corte). */
const noOverflow = async (page: Page) => expect(await page.evaluate((vw) => document.documentElement.scrollWidth <= vw
  && [...document.querySelectorAll("main *")].every((e) => {
    const r = e.getBoundingClientRect(); if (r.width === 0 || r.right <= vw + 1) return true;
    for (let a = e.parentElement; a; a = a.parentElement) if (["auto", "scroll"].includes(getComputedStyle(a).overflowX)) return true;   // faixa com rolagem própria (abas da conta) é intencional
    return false;
  }), page.viewportSize()!.width)).toBe(true);   // viewport REAL: com isMobile o navegador reduz o zoom e innerWidth cresce junto

test.describe("Arq 45 — frete que leva até a informação (celular)", () => {
  test.use({ viewport: PHONE });

  test("frete no produto: sucesso — depois de calcular, a lista de opções aparece na tela, abaixo do cabeçalho, e recebe o foco", async ({ page }) => {
    await open(page, PIXEL);
    await page.getByText("para o seu CEP").click();
    await page.getByLabel("CEP de entrega").fill("04567000");
    await page.getByRole("button", { name: "Calcular" }).click();
    const opcoes = page.getByRole("group", { name: "Opções de frete" });
    await expect(opcoes).toContainText(/Envio padrão/);
    await expect.poll(() => visibleBelowHeader(page, '[aria-label="Opções de frete"]')).toBe(true);
    await expect.poll(() => focused(page)).toContain("Opções de frete");              // foco para o leitor de tela
  });

  test("frete no produto: CEP faltando — leva ao campo do CEP (focado, marcado e visível), com a mensagem logo abaixo", async ({ page }) => {
    await open(page, PIXEL);
    await page.getByText("para o seu CEP").click();
    await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));      // clica lá embaixo: o CEP precisa "voltar para cima"
    await page.getByRole("button", { name: "Calcular" }).click();
    await expect(page.getByText("Informe um CEP com 8 dígitos.")).toBeVisible();
    await expect(page.getByLabel("CEP de entrega")).toBeFocused();
    await expect(page.getByLabel("CEP de entrega")).toHaveAttribute("aria-invalid", "true");
    await expect.poll(() => visibleBelowHeader(page, 'input[autocomplete="postal-code"]')).toBe(true);
  });

  test("checkout: calcular frete com sucesso — as opções de entrega aparecem na tela e a área recebe o foco", async ({ page }) => {
    await addPixel(page);
    await open(page, "/checkout");
    await page.getByLabel("Nome completo").fill("Cliente E2E"); await page.getByLabel("E-mail").fill("ux45@exemplo.com"); await page.getByLabel("Telefone / WhatsApp").fill("11999990000");
    await page.getByRole("button", { name: "Continuar" }).click();
    await page.getByLabel("CEP").fill("04567");                                      // incompleto: não calcula sozinho
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.getByLabel("CEP").fill("04567000");                                   // completo: calcula sozinho e NÃO rola (só o botão rola)
    await expect(page.getByRole("radio", { name: /Envio padrão \(teste\)/ })).toBeVisible();
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.getByRole("button", { name: "Calcular frete" }).click();
    await expect(page.getByRole("radio", { name: /Envio padrão \(teste\)/ })).toBeVisible();
    await expect.poll(() => page.evaluate(() => { const r = document.querySelector('[role="radiogroup"][aria-label="Formas de entrega"]')!.getBoundingClientRect(); return r.top < innerHeight && r.bottom > 0; })).toBe(true);
    await expect.poll(() => focused(page)).toMatch(/^FIELDSET/);
  });

  test("checkout: campo faltando — 'Continuar' leva ao PRIMEIRO campo com problema (aqui o Número), focado e fora do cabeçalho; 'Calcular frete' sem CEP leva ao CEP", async ({ page }) => {
    await addPixel(page);
    await open(page, "/checkout");
    await page.getByLabel("Nome completo").fill("Cliente E2E"); await page.getByLabel("E-mail").fill("ux45b@exemplo.com"); await page.getByLabel("Telefone / WhatsApp").fill("11999990000");
    await page.getByRole("button", { name: "Continuar" }).click();
    // CEP vazio + "Calcular frete": vai ao campo do CEP, com o erro ao lado
    await page.getByRole("button", { name: "Calcular frete" }).click();
    await expect(page.getByLabel("CEP")).toBeFocused();
    await expect(page.getByLabel("CEP")).toHaveAttribute("aria-invalid", "true");
    await expect(page.getByRole("alert").filter({ hasText: "CEP com 8 dígitos" })).toBeVisible();
    await expect.poll(() => visibleBelowHeader(page, 'input[autocomplete="postal-code"]')).toBe(true);
    // tudo preenchido menos o NÚMERO: clica em "Continuar" lá embaixo e a página sobe até o Número
    await page.getByLabel("CEP").fill("04567000");
    await expect(page.getByRole("radio", { name: /Envio padrão \(teste\)/ })).toBeVisible();
    await page.getByLabel("Rua / avenida").fill("Rua de Teste"); await page.getByLabel("Bairro").fill("Centro");
    await page.getByLabel("Cidade").fill("São Paulo"); await page.getByLabel("Estado (UF)").fill("SP");
    await page.getByRole("radio", { name: /Envio padrão \(teste\)/ }).check();
    await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
    await page.getByRole("button", { name: "Continuar" }).click();
    await expect(page.getByText(/Informe o número/)).toBeVisible();
    await expect(page.getByLabel("Número")).toBeFocused();
    await expect.poll(() => visibleBelowHeader(page, 'input[aria-invalid="true"]')).toBe(true);
  });
});

test.describe("Arq 45 — checkout abre no topo (celular)", () => {
  test.use({ viewport: PHONE });
  const noTopo = async (page: Page) => {
    await expect(page.getByRole("heading", { name: "Finalizar pedido" })).toBeVisible();
    await expect.poll(() => page.evaluate(() => Math.round(scrollY))).toBe(0);
    await expect(page.getByRole("list", { name: "Etapas do checkout" })).toBeVisible();
    expect(await page.evaluate(() => document.querySelector("h1")!.getBoundingClientRect().top >= 0)).toBe(true);
  };

  test("checkout abre no topo vindo do 'Comprar agora', mesmo com a página do produto rolada até a caixa de compra", async ({ page }) => {
    await open(page, PIXEL);
    await page.getByTestId("comprar-agora").scrollIntoViewIfNeeded();
    expect(await page.evaluate(() => scrollY)).toBeGreaterThan(300);                 // veio rolado
    await page.getByTestId("comprar-agora").click();
    await page.waitForURL(/\/checkout/);
    await noTopo(page);
  });

  test("checkout abre no topo vindo do carrinho (Continuar para o checkout), com o carrinho rolado até o fim", async ({ page }) => {
    await addPixel(page);
    await open(page, "/carrinho");
    await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
    await page.getByRole("link", { name: /Continuar para o checkout/ }).first().click();
    await page.waitForURL(/\/checkout/);
    await noTopo(page);
  });
});

test.describe("Arq 45 — sem rolagem lateral (celular, 375 e 390 px)", () => {
  for (const width of [375, 390]) {
    test(`${width} px: sem rolagem lateral no produto, carrinho e checkout (visitante) e em /minha-conta com "Último pedido" de nome comprido (conta Dora)`, async ({ page }) => {
      await page.setViewportSize({ width, height: 844 });
      // visitante: produto, carrinho e checkout
      await addPixel(page); await noOverflowX(page);
      await open(page, PIXEL); await noOverflowX(page);
      await open(page, "/carrinho"); await noOverflowX(page);
      await open(page, "/checkout"); await noOverflowX(page);
      // cliente com conta
      await page.goto("/entrar?voltar=/minha-conta"); await page.waitForLoadState("networkidle");
      // r243 M1: a conta DORA tem um único pedido, já entregue — por isso a visão geral mostra o "Último pedido" (com o nome do produto em `truncate`,
      // sem quebra de linha), o caso do iPhone. Ana não tem pedido; Bruno e Elisa têm pedido em andamento mais recente, que esconde o "Último pedido".
      await page.getByLabel("E-mail").fill("dora.teste@exemplo.com");
      await page.getByLabel("Senha", { exact: true }).fill(E2E_ACCOUNTS["dora.teste@exemplo.com"]);
      await page.getByRole("button", { name: "Entrar", exact: true }).click();
      await page.waitForURL((u) => u.pathname.startsWith("/minha-conta"));
      await open(page, "/minha-conta");
      await expect(page.getByRole("heading", { name: "Último pedido" })).toBeVisible();
      await expect(page.locator("main .truncate")).not.toHaveCount(0);                  // sem o item truncado o teste não provaria nada
      // nome comprido e sem quebra, como no iPhone: "Receiving Card Novastar Mrv208-n Placa Receptora Painel Led Hub75e"
      await page.evaluate(() => document.querySelectorAll("main .truncate").forEach((e) => { e.textContent = "Receiving Card Novastar Mrv208-n Placa Receptora Painel Led Hub75e Extra Longo Sem Quebra De Linha Nenhuma"; }));
      await noOverflow(page);
      await open(page, "/minha-conta/pedidos"); await noOverflow(page);
    });
  }
});
