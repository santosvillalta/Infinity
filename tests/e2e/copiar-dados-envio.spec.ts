import { execFileSync } from "node:child_process";
import path from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { E2E_STAFF } from "../../scripts/e2e/accounts";
import { staffLogin } from "./helpers/staff-login";

/**
 * R-237 P1 (docs/03-funcionalidades/COPIAR_DADOS_ENVIO.md): quadro "Dados para a etiqueta do Melhor Envio" no pedido. Alvo: prévia preparada por
 * scripts/e2e/prepare-stage25.ts (cliente FICTÍCIO). Os números dos pedidos vêm do MAPA gravado pela fixture (`--json`, como o stage25.spec.ts): nunca um número fixo,
 * porque a ordem das suítes muda a numeração (revisão r275, MÉDIA 2). A = enviado com rastreio (o quadro aparece, sem CPF/CNPJ); D = entregue (não aparece).
 * Só lê e copia no navegador: o teste confere o que foi para a área de transferência e que NENHUMA chamada de rede nasce do clique.
 */
const fixture = (arg: string) => JSON.parse(execFileSync(process.execPath, [path.resolve("node_modules/tsx/dist/cli.mjs"), "--tsconfig", "tsconfig.json", "scripts/e2e/prepare-stage25.ts", arg],
  { env: process.env, encoding: "utf8" }).trim().split("\n").pop()!) as Record<string, string | number>;
let MAPA: Record<string, string | number> = {};
test.beforeAll(() => { MAPA = fixture("--json"); expect(MAPA?.A, "rode scripts/e2e/prepare-stage25.ts antes").toBeTruthy(); expect(MAPA?.D).toBeTruthy(); });
const ENVIADO = () => Number(MAPA.A);
const ENTREGUE = () => Number(MAPA.D);

async function abrirPedido(page: Page, numero: number) {
  await page.goto("/admin/pedidos");
  await page.getByRole("link", { name: `#${numero}`, exact: true }).first().click();
  await page.waitForURL(/\/admin\/pedidos\/[0-9a-f-]{36}/);
}

for (const [nome, viewport] of [["computador", { width: 1280, height: 900 }], ["celular", { width: 390, height: 844 }]] as const) {
  test.describe(nome, () => {
    test.use({ viewport });

    test("pedido enviado: quadro com avisos, copiar tudo e campo por campo; o clique não faz chamada de rede", async ({ page, context, baseURL }) => {
      // o endereço é o da PRÓPRIA página (a verificação abre o site em outra porta que a de uso local)
      await context.grantPermissions(["clipboard-read", "clipboard-write"], { origin: new URL(baseURL!).origin });
      await staffLogin(page, E2E_STAFF.admin);
      await abrirPedido(page, ENVIADO());
      const quadro = page.getByRole("region", { name: "Dados para a etiqueta do Melhor Envio" });
      await expect(quadro).toBeVisible({ timeout: 60_000 });
      await expect(quadro.getByText(/Nada é enviado a lugar nenhum/)).toBeVisible();
      await expect(quadro.getByText(/Falta o CPF ou CNPJ/)).toBeVisible();
      await expect(quadro.getByText(/não compre a etiqueta ainda/)).toBeVisible();
      await expect(quadro.getByText("Pacote — cadastro de hoje")).toBeVisible();
      await expect(quadro.getByText(/confirme com o seu contador/)).toBeVisible();
      const abrir = quadro.getByRole("link", { name: /Abrir o Melhor Envio/ });
      await expect(abrir).toHaveAttribute("href", "https://melhorenvio.com.br");
      await expect(abrir).toHaveAttribute("rel", "noopener noreferrer");
      await expect(abrir).toHaveAttribute("target", "_blank");

      const chamadas: string[] = [];
      page.on("request", (r) => { if (r.method() !== "GET" || /clipboard|etiqueta|copi/i.test(r.url())) chamadas.push(`${r.method()} ${r.url()}`); });
      // no build de produção da verificação o primeiro clique pode chegar ANTES de a página "acordar" (hidratar) e não fazer nada: repete o clique até aparecer o aviso
      await expect(async () => {
        await quadro.getByRole("button", { name: "Copiar tudo" }).click();
        await expect(quadro.getByText(/Copiado! Serve para ter tudo à mão/)).toBeVisible({ timeout: 4000 });
      }).toPass({ timeout: 30_000 });
      const tudo = await page.evaluate(() => navigator.clipboard.readText());
      expect(tudo).toContain("DESTINATÁRIO");
      expect(tudo).toContain("CEP: ");
      expect(tudo).toContain("CPF/CNPJ: (não informado)");
      expect(tudo).toContain("Pacote — cadastro de hoje".toUpperCase());
      expect(tudo).not.toMatch(/<[a-z]/i);

      // campo a campo: o que a tela mostra é o que vai para a área de transferência (telefone só com dígitos)
      await quadro.getByRole("button", { name: "Copiar Telefone" }).click();
      expect(await page.evaluate(() => navigator.clipboard.readText())).toMatch(/^\d{10,11}$/);
      await quadro.getByRole("button", { name: "Copiar CEP" }).click();
      expect(await page.evaluate(() => navigator.clipboard.readText())).toMatch(/^\d{8}$/);
      await quadro.getByRole("button", { name: "Copiar Volume 1 — quantidade de pacotes iguais" }).click();   // r275: a quantidade de pacotes também se copia
      expect(await page.evaluate(() => navigator.clipboard.readText())).toBe("1");
      await expect(quadro.getByRole("button", { name: "Copiar CPF/CNPJ" })).toBeDisabled();
      expect(chamadas, chamadas.join("\n")).toEqual([]);                                   // nada saiu do navegador (nenhuma chamada nova)
      expect(page.url()).not.toMatch(/telefone|cep|cpf|nome/i);                           // nada de dado na URL
      if (nome === "celular") expect(await page.evaluate((vw) => document.documentElement.scrollWidth <= vw, viewport.width)).toBe(true);
    });

    test("navegador nega a área de transferência: o texto aparece selecionado numa caixa", async ({ page }) => {
      await staffLogin(page, E2E_STAFF.admin);
      await abrirPedido(page, ENVIADO());
      const quadro = page.getByRole("region", { name: "Dados para a etiqueta do Melhor Envio" });
      await expect(quadro).toBeVisible({ timeout: 60_000 });
      await page.evaluate(() => { Object.defineProperty(navigator, "clipboard", { value: { writeText: () => Promise.reject(new Error("negado")) }, configurable: true }); });
      await quadro.getByRole("button", { name: "Copiar tudo" }).click();
      const caixa = page.getByRole("textbox", { name: /O navegador não deixou copiar/ });
      await expect(caixa).toBeVisible();
      await expect(caixa).toHaveValue(/DESTINATÁRIO/);
      await expect(page.getByText(/Error|negado/)).toHaveCount(0);                         // sem erro técnico na tela
    });

    test("pedido entregue: o quadro não aparece", async ({ page }) => {
      await staffLogin(page, E2E_STAFF.admin);
      await abrirPedido(page, ENTREGUE());
      await expect(page.getByRole("heading", { name: "Expedição" })).toBeVisible({ timeout: 60_000 });
      await expect(page.getByRole("region", { name: "Dados para a etiqueta do Melhor Envio" })).toHaveCount(0);
    });
  });
}
