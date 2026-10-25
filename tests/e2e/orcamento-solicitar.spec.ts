import { execFileSync } from "node:child_process";
import path from "node:path";
import { expect, test, type Page } from "@playwright/test";

/**
 * Pedido de orçamento guiado (/orcamento): itens → contato → revisão → envio. Cobre entrada sem contexto e a partir de
 * produto, voltar/avançar sem perder dados, quantidade (− e + não enviam), erro de campo com foco, edição pela revisão,
 * vários itens de ponta a ponta e reenvio após resposta perdida SEM duplicar (mesma chave de idempotência).
 */
const fixture = (email: string) => JSON.parse(execFileSync(process.execPath,
  [path.resolve("node_modules/tsx/dist/cli.mjs"), "--tsconfig", "tsconfig.json", "scripts/e2e/quote-request-fixture.ts", "count", email],
  { env: process.env, encoding: "utf8" }).trim().split("\n").pop()!) as { count: number; items: { description: string; quantity: number; offerId: string | null }[]; zip: string | null; message: string | null };

async function contato(page: Page, email: string) {
  await page.getByLabel("Nome", { exact: true }).fill("Cliente Orçamento E2E");
  await page.getByLabel("E-mail", { exact: true }).fill(email);
  await page.getByLabel("WhatsApp / telefone").fill("11988887777");
}

test("entrada sem contexto: hierarquia, etapas, quantidade, voltar/avançar e edição pela revisão", async ({ page }) => {
  const email = `orc.guiado.${Date.now()}@exemplo.com`;
  await page.goto("/orcamento"); await page.waitForLoadState("networkidle");
  await expect(page.getByRole("heading", { level: 1, name: "Orçamento de produtos e peças" })).toBeVisible();
  await expect(page.getByRole("link", { name: /Solicitar orçamento online/ })).toBeVisible();
  await expect(page.getByRole("link", { name: /Já enviou um pedido\? Acompanhar solicitação/ })).toHaveAttribute("href", "/orcamento?acompanhar=1");
  await expect(page.getByRole("heading", { level: 2, name: "O que você precisa?" })).toBeVisible();
  // nada de perguntas de manutenção
  await expect(page.getByText(/sintoma|Não sei identificar|Fotos do problema/i)).toHaveCount(0);

  // avançar vazio: não sai da etapa e leva o foco ao campo com erro
  await page.getByRole("button", { name: "Continuar" }).click();
  await expect(page.getByLabel("Produto ou peça")).toBeFocused();
  await expect(page.getByText(/Informe o produto ou a peça: o que é/)).toBeVisible();

  await page.getByLabel("Produto ou peça").fill("Módulo P3.9 outdoor 500×500 mm");
  // − e + não enviam o formulário; − não passa de 1
  const qtd = page.getByLabel("Quantidade", { exact: true });
  await expect(page.getByRole("button", { name: "Diminuir quantidade" })).toBeDisabled();
  await page.getByRole("button", { name: "Aumentar quantidade" }).click();
  await page.getByRole("button", { name: "Aumentar quantidade" }).click();
  await expect(qtd).toHaveValue("3");
  await expect(page.getByRole("heading", { level: 2, name: "O que você precisa?" })).toBeVisible();
  await qtd.fill("12a");
  await expect(qtd).toHaveValue("12");

  // segundo item, de ponta a ponta
  await page.getByRole("button", { name: "Adicionar outro item" }).click();
  await expect(page.getByLabel("Produto ou peça").nth(1)).toBeFocused();
  await page.getByLabel("Produto ou peça").nth(1).fill("Fonte 5 V 40 A");
  await page.getByLabel("Quantidade do item 2").fill("4");
  // conserto (opcional) no item 1: o que está acontecendo + condições do material
  await page.getByLabel("O que está acontecendo do item 1").fill("Metade do módulo apagou");
  const cond1 = page.getByRole("group", { name: /Condições do material do item 1/ });
  await cond1.getByRole("checkbox", { name: "CI danificado" }).check();
  await cond1.getByRole("checkbox", { name: "Trilha rompida ou danificada" }).check();
  await page.getByLabel(/Algo mais que devemos saber/).fill("Entrega em Campinas");
  await page.getByRole("button", { name: "Continuar" }).click();

  await expect(page.getByRole("heading", { level: 2, name: "Para quem enviamos o orçamento?" })).toBeFocused();
  await page.getByRole("button", { name: "Revisar pedido" }).click();
  await expect(page.getByText("Informe seu nome.")).toBeVisible();
  await contato(page, email);
  await page.getByLabel(/CEP de entrega/).fill("123");
  await page.getByRole("button", { name: "Revisar pedido" }).click();
  await expect(page.getByLabel(/CEP de entrega/)).toBeFocused();
  await page.getByLabel(/CEP de entrega/).fill("01310-100");

  // voltar não apaga nada
  await page.getByRole("button", { name: "Voltar" }).click();
  await expect(page.getByLabel("Produto ou peça").first()).toHaveValue("Módulo P3.9 outdoor 500×500 mm");
  await expect(page.getByLabel("Quantidade do item 1")).toHaveValue("12");
  await page.getByRole("button", { name: "Continuar" }).click();
  await expect(page.getByLabel("Nome", { exact: true })).toHaveValue("Cliente Orçamento E2E");
  await page.getByRole("button", { name: "Revisar pedido" }).click();

  // revisão → Alterar itens → "Voltar à revisão"
  const revisao = page.getByRole("heading", { level: 2, name: "Confira e envie" });
  await expect(revisao).toBeVisible();
  await expect(page.getByText("Fonte 5 V 40 A")).toHaveCount(2);
  await expect(page.getByText("Condições: CI danificado, Trilha rompida ou danificada")).toBeVisible();   // revisão + resumo lateral (desktop) ou só revisão
  await page.getByRole("button", { name: "Alterar itens" }).click();
  await page.getByLabel("Quantidade do item 2").fill("5");
  await page.getByRole("button", { name: "Voltar à revisão" }).click();
  await expect(revisao).toBeVisible();
  await expect(page.getByRole("button", { name: /Enviar pedido de orçamento/ })).toBeVisible();

  await page.getByRole("button", { name: /Enviar pedido de orçamento/ }).click();
  await expect(page.getByRole("heading", { name: "Recebemos seu pedido de orçamento." })).toBeFocused();
  const r = fixture(email);
  expect(r.count).toBe(1);
  expect(r.items.map((i) => [i.description, i.quantity]).sort()).toEqual([["Fonte 5 V 40 A", 5], ["Módulo P3.9 outdoor 500×500 mm", 12]]);
  expect(r.zip).toBe("01310100");
  expect(r.message).toBe("Entrega em Campinas\n\nItens para conserto — relato do cliente (não é diagnóstico):\n• Item 1 — 12× Módulo P3.9 outdoor 500×500 mm\nO que está acontecendo: Metade do módulo apagou\nCondições informadas: CI danificado, Trilha rompida ou danificada");
  const numero = await page.locator("[data-quote-number]").getAttribute("data-quote-number");
  await expect(page.getByRole("link", { name: "Acompanhar solicitação", exact: true })).toHaveAttribute("href", `/orcamento?numero=${numero}`);
});

test("entrada por produto: contexto visível, sem pedir descrição de novo", async ({ page }) => {
  await page.goto("/p/pixel-led-p3-9-outdoor"); await page.waitForLoadState("networkidle");
  // PR 1 (dúvida sobre produto): "Pedir ajuda" do quadro de ajuda virou "Tire sua dúvida"; a entrada do orçamento por produto segue no painel
  // de compra nos DOIS estados — comprável ("Comprar em quantidade? Peça um orçamento") ou não ("Solicitar orçamento" / "Pedir orçamento") — para não depender do estoque/preço do seed
  const href = await page.getByRole("link", { name: /Peça um orçamento|^(Solicitar|Pedir) orçamento$/ }).first().getAttribute("href");
  expect(href).toMatch(/^\/orcamento\?produto=[0-9a-f-]{36}$/);
  await page.goto(href!); await page.waitForLoadState("networkidle");
  await expect(page.getByRole("heading", { level: 2, name: "Confirme o produto e a quantidade" })).toBeVisible();
  await expect(page.getByText("Produto do catálogo")).toBeVisible();
  await expect(page.getByLabel("Produto ou peça")).toHaveCount(0);
  // produto inexistente/formato inválido: entrada sem contexto, sem erro
  await page.goto("/orcamento?produto=nao-existe");
  await expect(page.getByRole("heading", { level: 2, name: "O que você precisa?" })).toBeVisible();
});

test("resposta perdida no envio: dados ficam, nova tentativa não duplica o pedido", async ({ page }) => {
  const email = `orc.reenvio.${Date.now()}@exemplo.com`;
  await page.goto("/orcamento"); await page.waitForLoadState("networkidle");
  await page.getByLabel("Produto ou peça").fill("Controladora Novastar");
  await page.getByRole("button", { name: "Continuar" }).click();
  await contato(page, email);
  await page.getByRole("button", { name: "Revisar pedido" }).click();
  // a 1ª chamada chega ao servidor, mas a resposta "se perde"
  let lost = false;
  await page.route("**/orcamento**", async (route) => {
    if (!lost && route.request().method() === "POST" && route.request().headers()["next-action"]) { lost = true; await route.fetch(); await route.abort("connectionreset"); return; }
    await route.continue();
  });
  await page.getByRole("button", { name: /Enviar pedido de orçamento/ }).click();
  await expect(page.getByText(/Seus dados continuam aqui/)).toBeVisible();
  await expect(page.getByRole("heading", { level: 2, name: "Confira e envie" })).toBeVisible();
  expect(fixture(email).count).toBe(1);
  await page.getByRole("button", { name: /Enviar pedido de orçamento/ }).click();
  await expect(page.getByRole("heading", { name: "Recebemos seu pedido de orçamento." })).toBeVisible();
  expect(fixture(email).count).toBe(1);
});

test("relatos de conserto acima do limite das observações: erro claro antes do envio, nada é apagado", async ({ page }) => {
  await page.goto("/orcamento"); await page.waitForLoadState("networkidle");
  const longo = "a".repeat(300);
  for (let k = 1; k < 4; k++) await page.getByRole("button", { name: "Adicionar outro item" }).click();
  for (let k = 0; k < 4; k++) {
    await page.getByLabel("Produto ou peça").nth(k).fill(`Módulo ${k + 1}`);
    await page.getByLabel(`O que está acontecendo do item ${k + 1}`).fill(longo);
  }
  await expect(page.getByText(/Observações \+ relatos de conserto: .* — acima do limite/)).toBeVisible();
  await page.getByRole("button", { name: "Continuar" }).click();
  const erro = page.getByText(/somam mais que os 1\.000 caracteres aceitos/);
  await expect(erro).toBeVisible();
  await expect(erro).toBeFocused();
  await expect(page.getByRole("heading", { level: 2, name: "O que você precisa?" })).toBeVisible();
  for (let k = 0; k < 4; k++) await expect(page.getByLabel(`O que está acontecendo do item ${k + 1}`)).toHaveValue(longo);
  // resumir resolve
  for (let k = 2; k < 4; k++) await page.getByLabel(`O que está acontecendo do item ${k + 1}`).fill("apagou");
  await page.getByRole("button", { name: "Continuar" }).click();
  await expect(page.getByRole("heading", { level: 2, name: "Para quem enviamos o orçamento?" })).toBeVisible();
});

/**
 * Mesmo bug do /manutencao (demo do dono): um erro no envio aparecia só no topo do formulário, fora da tela de quem estava
 * no botão "Enviar pedido de orçamento". Agora o aviso aparece JUNTO DO BOTÃO e recebe o foco. A chamada é cortada no
 * navegador (nada chega ao servidor, nada é gravado).
 */
for (const [nome, uso] of [
  ["tela larga", { viewport: { width: 1920, height: 1080 } }],
  ["celular", { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true }],
] as const) {
  test.describe(`orçamento — erro ao enviar fica à vista (${nome})`, () => {
    test.use(uso);
    test("falha no envio: o aviso aparece junto do botão, com foco, e o botão continua à vista", async ({ page }) => {
      await page.goto("/orcamento"); await page.waitForLoadState("networkidle");
      await page.getByLabel("Produto ou peça").fill("Controladora Novastar");
      await page.getByRole("button", { name: "Continuar" }).click();
      await contato(page, `orc.erro.${Date.now()}@exemplo.com`);
      await page.getByRole("button", { name: "Revisar pedido" }).click();
      await expect(page.getByRole("heading", { level: 2, name: "Confira e envie" })).toBeVisible();
      await page.route("**/orcamento**", (route) =>
        route.request().method() === "POST" && route.request().headers()["next-action"] ? route.abort("connectionreset") : route.continue());
      const enviar = page.getByRole("button", { name: /Enviar pedido de orçamento/ });
      await enviar.scrollIntoViewIfNeeded();
      await enviar.click();
      const alerta = page.getByRole("alert").filter({ hasText: /Seus dados continuam aqui/ });
      await expect(alerta).toBeFocused();
      await expect(alerta).toBeInViewport();
      await expect(enviar).toBeInViewport();
      // aviso logo acima do botão (0 a 120 px); as duas posições no MESMO quadro (a rolagem suave pode estar em curso)
      const gap = await alerta.evaluate((el) => {
        const btn = [...document.querySelectorAll("button")].find((b) => b.textContent?.includes("Enviar pedido de orçamento"))!;
        return btn.getBoundingClientRect().top - el.getBoundingClientRect().bottom;
      });
      expect(gap).toBeGreaterThanOrEqual(0);
      expect(gap).toBeLessThan(120);
      await expect(page.getByRole("heading", { level: 2, name: "Confira e envie" })).toBeVisible();   // continua na revisão
    });
  });
}
