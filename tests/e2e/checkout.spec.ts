import { expect, test, type Page } from "@playwright/test";

/**
 * Etapa 24B.1 — carrinho e checkout em etapas. Precisa de dados publicados: rode contra o banco de E2E
 * (reset.sh) ou contra a prévia isolada (`infinity_store_preview_test` + scripts/e2e/prepare-preview.ts).
 * Cria pedidos SÓ nesse banco de teste. Diferenças de preço/frete entre revisão e pedido: tests/db/checkout-ux.test.ts.
 */
const PIXEL = "/p/pixel-led-p3-9-outdoor";
const RECEPTORA = "/p/receiving-card-dh7508";
/** Compara com o viewport REAL: com isMobile o navegador reduz o zoom e `innerWidth` cresce junto com o overflow (24B.2). */
const noOverflow = async (page: Page) => expect(await page.evaluate((vw) => document.documentElement.scrollWidth <= vw, page.viewportSize()!.width)).toBe(true);

async function add(page: Page, href: string, pack?: RegExp) {
  await page.goto(href); await page.waitForLoadState("networkidle");   // clique só depois da hidratação
  if (pack) await page.getByRole("radio", { name: pack }).check();
  await page.getByRole("button", { name: /Adicionar ao carrinho/ }).first().click();
  await expect(page.getByText(/Adicionado ao carrinho/)).toBeVisible();
}
async function toReview(page: Page, who = { name: "Cliente E2E", email: "checkout.e2e@exemplo.com" }) {
  await page.goto("/checkout");
  await page.getByLabel("Nome completo").fill(who.name); await page.getByLabel("E-mail").fill(who.email); await page.getByLabel("Telefone / WhatsApp").fill("11999990000");
  await page.getByRole("button", { name: "Continuar" }).click();
  await page.getByLabel("CEP").fill("04567000");
  await expect(page.getByRole("radio", { name: /Envio padrão \(teste\)/ })).toBeVisible();
  await page.getByLabel("Rua / avenida").fill("Rua de Teste"); await page.getByLabel("Número").fill("100");
  await page.getByLabel("Bairro").fill("Centro"); await page.getByLabel("Cidade").fill("São Paulo"); await page.getByLabel("Estado (UF)").fill("SP");
  await page.getByRole("radio", { name: /Envio padrão \(teste\)/ }).check();
  await page.getByRole("button", { name: "Continuar" }).click();
  await page.getByRole("button", { name: "Revisar pedido" }).click();
  await expect(page.getByRole("heading", { name: "Revise seu pedido" })).toBeVisible();
}

test.describe("24B.1 — carrinho (desktop)", () => {
  test.use({ viewport: { width: 1280, height: 900 } });

  test("vazio: mensagem útil, ver produtos, busca e atalho discreto para ajuda", async ({ page }) => {
    await page.goto("/carrinho");
    await expect(page.getByRole("heading", { name: "Seu carrinho está vazio." })).toBeVisible();
    await expect(page.getByRole("link", { name: /Ver produtos/ })).toBeVisible();
    await expect(page.getByRole("search", { name: "Buscar componentes" })).toBeVisible();
    await expect(page.getByRole("link", { name: "Precisa de ajuda para identificar uma peça?" })).toHaveAttribute("href", "/manutencao");
  });

  test("A+C) 1 produto em pack: pacotes × total físico, sem 'Quantidade: 2' ambíguo", async ({ page }) => {
    await add(page, PIXEL, /^500 unidades/);
    await page.goto("/carrinho");
    const item = page.getByRole("listitem").filter({ hasText: "Pixel/lâmpada LED P3.9 outdoor" });
    await expect(item).toContainText(/Pack:\s*500 unidades/);
    await expect(item.getByText("pacote", { exact: true })).toBeVisible();                // 1 pacote (não "Quantidade: 1")
    await expect(item).toContainText(/Total físico:\s*500 unidades/);
    await expect(page.getByRole("link", { name: /Continuar para o checkout/ })).toHaveCount(1);   // uma ação principal
    await expect(page.getByText("calculado no checkout")).toBeVisible();
  });

  test("B+D) vários produtos; + / digitar mudam a quantidade pelo servidor; estoque insuficiente explica na linha; remover", async ({ page }) => {
    await add(page, PIXEL, /^500 unidades/); await add(page, RECEPTORA);
    await page.goto("/carrinho");
    await expect(page.getByText("2 itens").first()).toBeVisible();
    await page.getByRole("button", { name: /Aumentar quantidade de Pixel/ }).click();
    const pixel = page.getByRole("listitem").filter({ hasText: "Pixel/lâmpada LED P3.9 outdoor" });
    await expect(pixel.getByText("1.000 unidades")).toBeVisible();                        // 2 pacotes de 500
    const qty = page.getByLabel(/Quantidade de Receiving card/);
    // o cliente nem escolhe o que não há (pedido do dono, 30/10): a linha mostra quantas há e digitar além trava no teto com aviso
    // o N vem da própria linha: as fixtures anteriores (contas, pós-compra) já reservam peças desta receptora, então o disponível não é fixo
    const receptora = page.getByRole("listitem").filter({ hasText: "Receiving card DH7508" });
    const avail = receptora.getByTestId("estoque-disponivel");
    await expect(avail).toBeVisible();
    const N = Number(/^(\d+)/.exec((await avail.textContent()) ?? "")?.[1]);
    expect(N).toBeGreaterThanOrEqual(1);
    await qty.fill("999"); await qty.press("Enter");
    await expect(receptora.getByRole("status").filter({ hasText: `Só temos ${N} ${N === 1 ? "unidade" : "unidades"} em estoque; ajustamos a quantidade.` })).toBeVisible();
    await expect(qty).toHaveValue(String(N));                                              // travou no estoque (a recusa do servidor está em tests/db/qtd-limite-estoque)
    await expect(page.getByRole("button", { name: /Aumentar quantidade de Receiving card/ })).toBeDisabled();
    await page.getByRole("button", { name: "Remover Receiving card DH7508" }).click();
    await expect(page.getByText("1 item").first()).toBeVisible();
  });
});

test.describe("24B.1 — checkout (desktop)", () => {
  test.use({ viewport: { width: 1280, height: 900 } });

  test("E) etapas: erros por campo com foco; voltar não apaga; revisão com valores do servidor e políticas", async ({ page }) => {
    await add(page, PIXEL, /^100 unidades/);
    await page.goto("/checkout");
    await page.getByRole("button", { name: "Continuar" }).click();
    await expect(page.getByText("Informe o nome completo.")).toBeVisible();
    await expect(page.getByLabel("Nome completo")).toBeFocused();
    await toReview(page);
    const valores = page.getByRole("heading", { name: "Valores" }).locator("..");
    await expect(valores.getByText("R$ 25,00")).toBeVisible();
    await expect(valores.getByText("R$ 74,75")).toBeVisible();                              // 49,75 + 25,00 do servidor
    await expect(page.getByText("Devolução em até 7 dias após o recebimento")).toBeVisible();
    for (const n of ["Trocas e devoluções", "Envio", "Privacidade", "Termos de uso"]) await expect(page.getByRole("navigation", { name: "Políticas da loja" }).getByRole("link", { name: n })).toBeVisible();
    await page.getByRole("button", { name: "Alterar contato" }).click();
    await expect(page.getByLabel("Nome completo")).toHaveValue("Cliente E2E");             // voltar mantém tudo
    await page.getByRole("button", { name: /Revisão/ }).click();
    await expect(page.getByRole("button", { name: "Finalizar pedido" })).toBeEnabled();
  });

  test("G) CEP sem tabela: só aparece o que a integração devolve — nada vira 'grátis' por falta de cotação", async ({ page }) => {
    await add(page, PIXEL, /^100 unidades/);
    await page.goto("/checkout");
    await page.getByLabel("Nome completo").fill("Cliente E2E"); await page.getByLabel("E-mail").fill("g@exemplo.com"); await page.getByLabel("Telefone / WhatsApp").fill("11999990000");
    await page.getByRole("button", { name: "Continuar" }).click();
    await page.getByLabel("CEP").fill("123");
    await page.getByRole("button", { name: "Calcular frete" }).click();
    await expect(page.getByRole("alert").filter({ hasText: "CEP com 8 dígitos" })).toBeVisible();
    await page.getByLabel("CEP").fill("69900000");
    await expect(page.getByRole("radio", { name: /Retirar na loja/ })).toBeVisible();
    await expect(page.getByRole("radio", { name: /Envio padrão/ })).toHaveCount(0);
    await page.getByRole("button", { name: "Continuar" }).click();
    await expect(page.getByText("Informe a rua ou avenida.")).toBeVisible();              // erro de endereço não apaga o CEP
    await expect(page.getByLabel("CEP")).toHaveValue("69900-000");
  });

  test("H) duplo clique em Finalizar cria UM pedido; recarregar a confirmação não duplica", async ({ page }) => {
    await add(page, PIXEL, /^100 unidades/);
    await toReview(page, { name: "Cliente Duplo", email: "duplo.e2e@exemplo.com" });
    // nota fiscal sob pedido (PR #35): na revisão, a página de Atendimento abre em outra aba — não perde o checkout
    const aviso = page.getByTestId("aviso-nota-fiscal");
    await expect(aviso).toContainText("emitimos quando você solicitar");
    await expect(aviso.getByRole("link", { name: /página de Atendimento/ })).toHaveAttribute("target", "_blank");
    await page.getByRole("button", { name: "Finalizar pedido" }).dblclick();
    await page.waitForURL(/\/pedido\/[0-9a-f-]{36}/, { timeout: 20_000 });
    await expect(page.getByTestId("aviso-nota-fiscal")).toContainText("emitimos quando você solicitar");   // e na página do pedido
    const h1 = await page.getByRole("heading", { level: 1 }).textContent();
    await page.reload();
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(h1!);
    await expect(page.getByText(/pagamento online ainda não está ativo/i)).toBeVisible();   // sem Mercado Pago real: nada simulado
    await page.goto("/carrinho");
    await expect(page.getByRole("heading", { name: "Seu carrinho está vazio." })).toBeVisible();   // carrinho consumido uma vez
    // 24B.2: a consulta avulsa passou a exigir código por e-mail; a unicidade do pedido é provada acima (mesmo número após
    // recarregar, carrinho consumido uma vez) e em tests/db/checkout-ux.test.ts (duplo clique/replay → um pedido)
  });

  test("I) R-71: o link do pedido com cookie FABRICADO (só o UUID) não abre o pedido; o cookie emitido no checkout abre", async ({ page, browser, baseURL }) => {
    await add(page, PIXEL, /^100 unidades/);
    await toReview(page, { name: "Cliente Link R71", email: "r71.e2e@exemplo.com" });
    await page.getByRole("button", { name: "Finalizar pedido" }).click();
    await page.waitForURL(/\/pedido\/[0-9a-f-]{36}/, { timeout: 20_000 });
    const id = /\/pedido\/([0-9a-f-]{36})/.exec(page.url())![1];
    await page.reload();
    await expect(page.getByRole("heading", { level: 1 })).toContainText("Pedido nº");      // o navegador que comprou abre
    // outra pessoa com o link: sem cookie, e com o cookie montado à mão (formato antigo: o UUID puro)
    for (const forged of [null, id, `${id}.9999999999.${"A".repeat(43)}`]) {
      const ctx = await browser.newContext({ baseURL, locale: "pt-BR" });
      if (forged) await ctx.addCookies([{ name: "infinity_orders", value: forged, url: baseURL! }]);
      const other = await ctx.newPage();
      await other.goto(`/pedido/${id}`);
      await expect(other).toHaveURL(/\/meus-pedidos$/);
      await expect(other.getByText("Cliente Link R71")).toHaveCount(0);
      await ctx.close();
    }
  });
});

test.describe("24B.1 — celular", () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

  test("F) carrinho com barra de total; checkout com resumo compacto e total visível; 320 px sem overflow", async ({ page }) => {
    await add(page, PIXEL, /^500 unidades/); await add(page, RECEPTORA);
    await page.setViewportSize({ width: 390, height: 600 });                              // resumo abaixo da dobra
    await page.goto("/carrinho");
    await expect(page.getByRole("link", { name: /^Checkout/ })).toBeVisible();              // barra fixa enquanto o resumo está fora da tela
    await page.locator("#resumo-carrinho").scrollIntoViewIfNeeded();
    await expect(page.getByRole("link", { name: /^Checkout/ })).toHaveCount(0);            // resumo visível: nada duplicado
    await page.setViewportSize({ width: 390, height: 844 });
    const box = await page.getByRole("button", { name: /Aumentar quantidade de Pixel/ }).boundingBox();
    expect(box!.height).toBeGreaterThanOrEqual(44);
    await noOverflow(page);
    await toReview(page);
    await expect(page.getByText("Resumo do pedido").first()).toBeVisible();
    await expect(page.locator("summary").filter({ hasText: "Total" })).toBeVisible();
    await noOverflow(page);
    await page.setViewportSize({ width: 320, height: 700 });
    await noOverflow(page);
    await page.goto("/carrinho"); await noOverflow(page);
  });
});

/** Revisão de interface: checkout em "modo foco" — só apresentação; as saídas essenciais continuam a um toque. */
for (const vp of [{ name: "desktop", viewport: { width: 1280, height: 900 } }, { name: "celular", viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true }]) {
  test.describe(`modo foco do checkout (${vp.name})`, () => {
    test.use({ viewport: vp.viewport, hasTouch: vp.hasTouch ?? false, isMobile: vp.isMobile ?? false });

    test("cabeçalho só com a marca e 'Compra segura'; rodapé curto em nova aba; fora do checkout tudo volta", async ({ page }) => {
      await add(page, PIXEL, /^500 unidades/);
      await page.goto("/checkout");
      const header = page.getByRole("banner");
      await expect(header.getByText("Compra segura")).toBeVisible();
      await expect(header.getByRole("search")).toHaveCount(0);                                 // sem busca, menu, categorias e conta
      await expect(header.getByRole("link", { name: "Produtos" })).toHaveCount(0);
      await expect(header.getByRole("button", { name: /menu/i })).toHaveCount(0);
      await expect(header.getByRole("link", { name: /início/ })).toHaveAttribute("href", "/");   // a marca continua levando à loja
      await expect(page.getByRole("link", { name: /Voltar ao carrinho/ }).first()).toBeVisible();
      const footer = page.getByRole("contentinfo");
      for (const name of ["Trocas e devoluções", "Privacidade", "Envio", "Atendimento"])
        await expect(footer.getByRole("link", { name: new RegExp(`^${name}`) })).toHaveAttribute("target", "_blank");   // não perde o checkout
      await expect(footer.getByRole("link", { name: "Termos de uso" })).toHaveCount(0);          // sem o mapa do site inteiro
      await expect(page.getByLabel("Nome completo")).toBeVisible();                               // o formulário continua o caminho principal
      await noOverflow(page);
      await page.goto("/carrinho");                                                               // fora do checkout: cabeçalho e rodapé completos
      await expect(page.getByRole("banner").getByRole("search").first()).toBeVisible();
      await expect(page.getByRole("contentinfo").getByRole("link", { name: "Termos de uso" })).toBeVisible();
    });
  });
}
