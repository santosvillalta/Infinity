import { expect, test, type Page } from "@playwright/test";

/**
 * 24B.1 (fechamento) — busca de endereço no checkout. DETERMINÍSTICO: exige o servidor com
 * ADDRESS_LOOKUP_PROVIDER=fixture (endereços fictícios; recusado em produção) e dados publicados (banco de E2E ou prévia `_test`).
 * CEPs especiais do fixture: 09999-998 fora do ar · 09999-997 sem resposta (timeout) · 00000-000 inexistente · 04567-001 CEP geral.
 */
const noOverflow = async (page: Page) => expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);

async function toDelivery(page: Page) {
  await page.goto("/p/pixel-led-p3-9-outdoor");
  await page.getByRole("button", { name: /Adicionar ao carrinho/ }).first().click();
  await expect(page.getByText(/Adicionado ao carrinho/)).toBeVisible();
  await page.goto("/checkout");
  await page.getByLabel("Nome completo").fill("Cliente Endereço"); await page.getByLabel("E-mail").fill("endereco.e2e@exemplo.com"); await page.getByLabel("Telefone / WhatsApp").fill("11999990000");
  await page.getByRole("button", { name: "Continuar" }).click();
  await expect(page.getByRole("heading", { name: "Entrega" })).toBeVisible();
}
const street = (page: Page) => page.getByRole("combobox", { name: "Rua / avenida" });

test.describe("endereço — desktop", () => {
  test.use({ viewport: { width: 1280, height: 900 } });

  test("A) CEP → rua, bairro, cidade e UF preenchidos; número/complemento não; tudo editável", async ({ page }) => {
    await toDelivery(page);
    await page.getByLabel("CEP", { exact: true }).fill("04567000");
    await expect(page.getByText("Endereço preenchido pelo CEP. Confira e informe o número.")).toBeVisible();
    await expect(street(page)).toHaveValue("Rua Teste Alfa");
    await expect(page.getByLabel("Bairro")).toHaveValue("Bairro Teste Um");
    await expect(page.getByLabel("Cidade")).toHaveValue("São Paulo");
    await expect(page.getByLabel("Estado (UF)")).toHaveValue("SP");
    await expect(page.getByLabel("Número")).toHaveValue("");
    await expect(page.getByLabel("Complemento (opcional)")).toHaveValue("");
    await expect(page.getByRole("radio", { name: /Envio padrão \(teste\)/ })).toBeVisible();      // frete continua vindo do servidor
    await expect(street(page)).toBeEditable();
  });

  test("B) rua → sugestões (sem escolher sozinho); teclado seleciona; CEP/bairro/cidade/UF preenchidos; contexto filtra outra cidade", async ({ page }) => {
    await toDelivery(page);
    await page.getByLabel("Cidade").fill("São Paulo"); await page.getByLabel("Estado (UF)").fill("SP");
    await street(page).fill("Rua Teste");
    const list = page.getByRole("listbox", { name: "Endereços sugeridos" });
    await expect(list.getByRole("option")).toHaveCount(2);                                       // "Campinas" (outra cidade) não aparece
    await expect(page.getByText("2 endereços encontrados", { exact: false })).toBeVisible();
    await expect(page.getByLabel("CEP", { exact: true })).toHaveValue("");                                          // nada escolhido automaticamente
    await expect(list.getByRole("option").first()).toContainText("CEP 04567-000");
    await street(page).press("ArrowDown"); await street(page).press("ArrowDown");
    await expect(list.getByRole("option").nth(1)).toHaveAttribute("aria-selected", "true");
    await street(page).press("Enter");
    await expect(list).toBeHidden();
    await expect(page.getByLabel("CEP", { exact: true })).toHaveValue("04567-100");
    await expect(page.getByLabel("Bairro")).toHaveValue("Bairro Teste Dois");
    await expect(page.getByLabel("Número")).toHaveValue("");
    await expect(page.getByRole("radio", { name: /Envio padrão \(teste\)/ })).toBeVisible();
    // Escape fecha; nenhum resultado informa sem travar
    await street(page).fill("Avenida Teste");
    await expect(list.getByRole("option")).toHaveCount(1);
    await street(page).press("Escape"); await expect(list).toBeHidden();
    await street(page).fill("Rua Que Nao Existe");
    await expect(page.getByText(/Nenhum endereço encontrado nesta cidade/)).toBeVisible();
  });

  test("sem cidade/UF a busca por rua não roda e explica o que falta", async ({ page }) => {
    await toDelivery(page);
    await street(page).fill("Rua Teste");
    await expect(page.getByText("Para sugerir endereços, informe a cidade e a UF.")).toBeVisible();
    await expect(page.getByRole("listbox", { name: "Endereços sugeridos" })).toBeHidden();
  });

  test("C) provedor fora do ar / lento / CEP inexistente / CEP geral: aviso, preenchimento manual e o checkout continua", async ({ page }) => {
    await toDelivery(page);
    await page.getByLabel("CEP", { exact: true }).fill("00000000");
    await expect(page.getByText(/Não encontramos este CEP/)).toBeVisible();
    await page.getByLabel("CEP", { exact: true }).fill("04567001");
    await expect(page.getByText("CEP geral da cidade: informe a rua e o bairro.")).toBeVisible();
    await expect(page.getByLabel("Cidade")).toHaveValue("São Paulo");
    await page.getByLabel("CEP", { exact: true }).fill("09999997");
    await expect(page.getByText(/Não conseguimos preencher o endereço automaticamente/)).toBeVisible({ timeout: 10_000 });   // timeout do serviço
    await page.getByLabel("CEP", { exact: true }).fill("09999998");
    await expect(page.getByText(/Não conseguimos preencher o endereço automaticamente/)).toBeVisible();
    await street(page).fill("Rua Manual"); await page.getByLabel("Número").fill("5"); await page.getByLabel("Bairro").fill("Centro");
    await page.getByLabel("Cidade").fill("São Paulo"); await page.getByLabel("Estado (UF)").fill("SP");
    await page.getByRole("radio", { name: /Envio padrão \(teste\)/ }).check();
    await page.getByRole("button", { name: "Continuar" }).click();
    await page.getByRole("button", { name: "Revisar pedido" }).click();
    await expect(page.getByText(/Rua Manual, 5/)).toBeVisible();
    await expect(page.getByRole("button", { name: "Finalizar pedido" })).toBeEnabled();
  });

  test("D) preenchido pelo CEP → cliente corrige rua e bairro → revisão usa o corrigido", async ({ page }) => {
    await toDelivery(page);
    await page.getByLabel("CEP", { exact: true }).fill("04567000");
    await expect(street(page)).toHaveValue("Rua Teste Alfa");
    await street(page).fill("Rua Teste Alfa, fundos"); await street(page).press("Escape");
    await page.getByLabel("Bairro").fill("Bairro Corrigido");
    await page.getByLabel("Número").fill("123");
    await page.getByRole("radio", { name: /Envio padrão \(teste\)/ }).check();
    await page.getByRole("button", { name: "Continuar" }).click();
    await page.getByRole("button", { name: "Revisar pedido" }).click();
    await expect(page.getByText(/Rua Teste Alfa, fundos, 123 · Bairro Corrigido/)).toBeVisible();
    await expect(page.getByRole("button", { name: "Finalizar pedido" })).toBeEnabled();
  });
});

test.describe("endereço — celular", () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
  test("sugestões tocáveis (≥ 44 px), dentro da tela, sem overflow em 390 e 320", async ({ page }) => {
    await toDelivery(page);
    for (const w of [390, 320]) {
      await page.setViewportSize({ width: w, height: 700 });
      await page.getByLabel("Cidade").fill("São Paulo"); await page.getByLabel("Estado (UF)").fill("SP");
      await street(page).fill(""); await street(page).fill("Rua Teste");
      const opts = page.getByRole("listbox", { name: "Endereços sugeridos" }).getByRole("option");
      await expect(opts).toHaveCount(2);
      for (const b of [await opts.first().boundingBox(), await opts.last().boundingBox()]) {
        expect(b!.height).toBeGreaterThanOrEqual(44); expect(b!.x).toBeGreaterThanOrEqual(0); expect(b!.x + b!.width).toBeLessThanOrEqual(w);
      }
      await noOverflow(page);
      await opts.first().tap();
      await expect(page.getByLabel("CEP", { exact: true })).toHaveValue("04567-000");
      await noOverflow(page);
    }
  });
});
