import { expect, test, type Page } from "@playwright/test";
import { E2E_STAFF } from "../../scripts/e2e/accounts";
import { staffLogin } from "./helpers/staff-login";

/**
 * R-235 (docs/03-funcionalidades/PESO_UM_LUGAR.md): o peso do frete é editado num lugar só (aba "Frete e medidas"), em gramas; a aba Venda só mostra;
 * mudança de 10× ou mais pede confirmação "de X para Y". Computador e celular. Devolve o peso do seed no fim (banco compartilhado).
 */
async function abaFrete(page: Page) {
  await page.goto("/admin/produtos?q=PIX-P39-OUT");
  await page.getByRole("link", { name: /Pixel\/lâmpada LED P3.9 outdoor/ }).first().click();
  await page.getByRole("navigation", { name: "Seções do produto" }).getByRole("link", { name: "Frete e medidas" }).click();
}

for (const [nome, viewport] of [["computador", { width: 1280, height: 900 }], ["celular", { width: 390, height: 844 }]] as const) {
  test.describe(nome, () => {
    test.use({ viewport });

    test("um lugar só: resumo, peça em gramas, pacote de cada opção; a aba Venda só mostra e leva para cá", async ({ page }) => {
      await staffLogin(page, E2E_STAFF.admin);
      await abaFrete(page);
      await expect(page.getByRole("heading", { name: "O que o frete vai usar agora" })).toBeVisible({ timeout: 60_000 });
      await expect(page.getByLabel("Peso de 1 peça (g)")).toBeVisible({ timeout: 60_000 });
      await expect(page.getByRole("heading", { name: /Pacote pronto de cada opção/ })).toBeVisible({ timeout: 60_000 });
      await expect(page.getByLabel("Peso (kg)")).toHaveCount(0);
      // aba Venda: sem formulário de peso, com o atalho
      await page.getByRole("navigation", { name: "Seções do produto" }).getByRole("link", { name: "Venda" }).click();
      await expect(page.getByLabel("Peso do pacote (g)")).toHaveCount(0);
      await expect(page.getByText(/Frete usa:/).first()).toBeVisible({ timeout: 60_000 });
      await page.getByRole("link", { name: "mudar em Frete e medidas" }).first().click();
      await expect(page).toHaveURL(/aba=medidas#opcao-/);
    });

    test("aviso 'de X para Y': 2 g → 2.000 g não grava sem confirmar; 'Voltar e corrigir' mantém o valor; 'Sim, salvar' grava; volta ao do seed", async ({ page }) => {
      await staffLogin(page, E2E_STAFF.admin);
      await abaFrete(page);
      const campo = page.getByLabel("Peso de 1 peça (g)");
      const original = await campo.inputValue();
      expect(original).toBe("2");
      try {
        await campo.fill("2000");
        await page.getByRole("button", { name: "Salvar peça" }).click();
        const aviso = page.getByTestId("aviso-peso");
        await expect(aviso).toContainText("de 2 g para 2 kg");
        await expect(aviso).toContainText("1.000 vezes maior");
        await expect(page.getByText("Alterações salvas.")).toHaveCount(0);           // nada foi ao servidor
        // com o aviso aberto, "Salvar peça" de novo (clique ou Enter no campo) NÃO salva sem a confirmação
        await page.getByRole("button", { name: "Salvar peça" }).click();
        await campo.press("Enter");
        await page.waitForTimeout(1500);
        await expect(page).not.toHaveURL(/msg=/);
        await expect(aviso).toBeVisible();
        await aviso.getByRole("button", { name: "Voltar e corrigir" }).click();
        await expect(aviso).toHaveCount(0);
        await expect(campo).toHaveValue("2000");
        await campo.fill("20");                                                      // 10× exato = pede confirmação; 19 não
        await page.getByRole("button", { name: "Salvar peça" }).click();
        await expect(page.getByTestId("aviso-peso")).toContainText("10 vezes maior");
        await campo.fill("19");
        await page.getByRole("button", { name: "Salvar peça" }).click();
        await page.waitForURL(/msg=/, { timeout: 90_000 });                          // sem aviso abaixo de 10×: gravou direto
        await expect(page.getByText("Alterações salvas.")).toBeVisible({ timeout: 60_000 });
        await expect(page.getByLabel("Peso de 1 peça (g)")).toHaveValue("19");
        await page.getByLabel("Peso de 1 peça (g)").fill("1900");
        await page.getByRole("button", { name: "Salvar peça" }).click();
        await page.getByRole("button", { name: /Sim, salvar 1,9 kg/ }).click();
        await page.waitForURL(/msg=/, { timeout: 90_000 });
        await expect(page.getByText("Alterações salvas.")).toBeVisible({ timeout: 60_000 });
        await expect(page.getByLabel("Peso de 1 peça (g)")).toHaveValue("1900");
      } finally {
        await abaFrete(page);
        const c = page.getByLabel("Peso de 1 peça (g)");
        if ((await c.inputValue()) !== original) {
          await c.fill(original);
          await page.getByRole("button", { name: "Salvar peça" }).click();
          const sim = page.getByRole("button", { name: /^Sim, salvar/ });
          if (await sim.isVisible().catch(() => false)) await sim.click();
          await page.waitForURL(/msg=/).catch(() => undefined);
        }
      }
    });

    test("a confirmação vale só para o valor do aviso: mudar o campo depois, ou envio barrado pelo navegador, avisa de novo (r273)", async ({ page }) => {
      await staffLogin(page, E2E_STAFF.admin);
      await abaFrete(page);
      const campo = page.getByLabel("Peso de 1 peça (g)");
      const original = await campo.inputValue();
      try {
        // caso 1: o aviso mostra 2 kg; o campo muda para outro valor → o aviso some e "Sim, salvar 2 kg" não existe mais para gravar outro número
        await campo.fill("2000");
        await page.getByRole("button", { name: "Salvar peça" }).click();
        await expect(page.getByTestId("aviso-peso")).toContainText("de 2 g para 2 kg");
        await campo.fill("200000");
        await expect(page.getByTestId("aviso-peso")).toHaveCount(0);
        await page.getByRole("button", { name: "Salvar peça" }).click();
        await expect(page.getByTestId("aviso-peso")).toContainText("para 200 kg");   // aviso NOVO, com o valor novo
        await expect(page).not.toHaveURL(/msg=/);
        // caso 2: confirma, mas o navegador barra o envio (prazo 0 < mínimo 1) → a confirmação não pode sobrar
        await campo.fill("2000");
        await page.getByRole("button", { name: "Salvar peça" }).click();
        await expect(page.getByTestId("aviso-peso")).toContainText("para 2 kg");
        await page.getByLabel("Prazo para despachar (dias úteis)").fill("0");        // não mexe no campo do peso: o aviso continua aberto
        await page.getByRole("button", { name: /^Sim, salvar 2 kg/ }).click();
        await page.waitForTimeout(1500);
        await expect(page).not.toHaveURL(/msg=/);                                    // barrado pelo navegador: nada foi enviado
        await page.getByLabel("Prazo para despachar (dias úteis)").fill("3");
        await campo.fill("300000");
        await page.getByRole("button", { name: "Salvar peça" }).click();
        await expect(page.getByTestId("aviso-peso")).toContainText("para 300 kg");   // pergunta de novo; não grava 300.000 g sem avisar
        await expect(page).not.toHaveURL(/msg=/);
        // e a confirmação sobrada no mesmo valor: confirma 2 kg barrado, corrige o prazo e salva o MESMO 2000 → ainda pergunta
        await campo.fill("2000");
        await page.getByLabel("Prazo para despachar (dias úteis)").fill("0");
        await page.getByRole("button", { name: "Salvar peça" }).click();
        await page.getByRole("button", { name: /^Sim, salvar 2 kg/ }).click();       // o navegador barra (prazo 0)
        await page.waitForTimeout(1000);
        await page.getByLabel("Prazo para despachar (dias úteis)").fill("3");
        await page.getByRole("button", { name: "Salvar peça" }).click();
        await expect(page.getByTestId("aviso-peso")).toContainText("para 2 kg");
        await expect(page).not.toHaveURL(/msg=/);
      } finally {
        await abaFrete(page);
        const c = page.getByLabel("Peso de 1 peça (g)");
        expect(await c.inputValue()).toBe(original);                                  // nada foi gravado em nenhum dos passos
      }
    });

    test("Testar frete pede gramas e cota; decimal é recusado", async ({ page }) => {
      await staffLogin(page, E2E_STAFF.admin);
      await page.goto("/admin/frete");
      await page.getByText("Ou informe o pacote manualmente").click();
      await expect(page.getByLabel("Peso (kg)")).toHaveCount(0);
      for (const [campo, v] of [["Peso (g)", "500"], ["Altura (cm)", "10"], ["Largura (cm)", "10"], ["Comprimento (cm)", "10"], ["CEP de destino", "04567-000"]] as const) await page.getByLabel(campo).fill(v);
      await page.getByRole("button", { name: "Testar frete" }).click();
      await expect(page.getByText("Envio padrão (teste)")).toBeVisible({ timeout: 90_000 });
      await page.getByLabel("Peso (g)").fill("0,5");
      await page.getByRole("button", { name: "Testar frete" }).click();
      await expect(page.getByText(/só números inteiros, em gramas/)).toBeVisible({ timeout: 60_000 });
    });

    test("decimal em gramas é recusado com texto claro", async ({ page }) => {
      await staffLogin(page, E2E_STAFF.admin);
      await abaFrete(page);
      await page.getByLabel("Peso de 1 peça (g)").fill("0,250");
      await page.getByRole("button", { name: "Salvar peça" }).click();
      await page.waitForURL(/erro=/, { timeout: 90_000 });
      await expect(page.getByText(/só números inteiros, em gramas/)).toBeVisible({ timeout: 60_000 });
    });
  });
}
