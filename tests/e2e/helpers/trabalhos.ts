/** Ajudantes dos E2E de Trabalhos (tests/e2e/trabalhos*.spec.ts — TRABALHOS_E_MANUTENCAO.md §12): vídeo e fotos de EXEMPLO, login e cadastro. */
import { readFileSync } from "node:fs";
import { expect, test, type Browser, type BrowserContext, type Page } from "@playwright/test";
import { E2E_STAFF } from "../../../scripts/e2e/accounts";
import { staffLogin } from "./staff-login";

export const VIDEO = readFileSync("tests/fixtures/trabalhos/exemplo-h264.mp4");
export const DESKTOP = { viewport: { width: 1440, height: 900 } };
export const PHONE = { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 3 };

/** foto de EXEMPLO desenhada no próprio navegador (nada de foto de cliente) */
export async function examplePhoto(page: Page, label: string): Promise<Buffer> {
  const url = await page.evaluate((label) => {
    const c = document.createElement("canvas"); c.width = 800; c.height = 600; const g = c.getContext("2d")!;
    g.fillStyle = "#1b1e24"; g.fillRect(0, 0, 800, 600);
    for (let y = 0; y < 8; y++) for (let x = 0; x < 12; x++) { g.fillStyle = `hsl(${x * 30 + y * 9} 80% 55%)`; g.fillRect(60 + x * 57, 90 + y * 55, 44, 42); }
    g.fillStyle = "#facc15"; g.fillRect(560, 20, 220, 56); g.fillStyle = "#111"; g.font = "bold 36px sans-serif"; g.fillText("EXEMPLO", 580, 60);
    g.fillStyle = "#fff"; g.fillText(label, 60, 60);
    return c.toDataURL("image/jpeg", 0.85);
  }, label);
  return Buffer.from(url.split(",")[1], "base64");
}

/** brilho médio e variação da imagem num endereço (prova de que a capa não é o quadro preto) */
export const imageStats = (page: Page, src: string) => page.evaluate(async (src) => {
  const bmp = await createImageBitmap(await (await fetch(src, { cache: "no-store" })).blob());
  const c = document.createElement("canvas"); c.width = 64; c.height = 36; const g = c.getContext("2d")!; g.drawImage(bmp, 0, 0, 64, 36);
  const d = g.getImageData(0, 0, 64, 36).data; let s = 0, s2 = 0; const n = d.length / 4;
  for (let i = 0; i < d.length; i += 4) { const y = 0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2]; s += y; s2 += y * y; }
  const mean = s / n; return { mean, sd: Math.sqrt(s2 / n - mean * mean), width: bmp.width };
}, src);

export async function adminPage(browser: Browser, opts: object): Promise<{ ctx: BrowserContext; page: Page }> {
  const ctx = await browser.newContext({ baseURL: test.info().project.use.baseURL, locale: "pt-BR", ...opts });
  const page = await ctx.newPage();
  await staffLogin(page, E2E_STAFF.admin);
  return { ctx, page };
}

export async function createInstallation(page: Page, panelType: string) {
  await page.goto("/admin/trabalhos/novo");
  await page.getByLabel("Tipo de painel").fill(panelType);
  await page.getByText("Instalação", { exact: true }).click();                       // botão do tipo (rádio escondido, rótulo clicável)
  await expect(page.getByLabel("O que o cliente precisava")).toBeVisible();           // os campos mudam de nome com o tipo
  await page.getByLabel("O que o cliente precisava").fill("Fachada nova, sem painel, e vontade de chamar atenção à noite.");
  await page.getByLabel("O que foi feito").fill("Painel outdoor P10 de 3×2 m com estrutura metálica e controle pela internet.");
  await page.getByRole("button", { name: "Criar e enviar fotos" }).click();
  await page.waitForURL(/\/admin\/trabalhos\/[0-9a-f-]{36}/);
  await expect(page.getByText(/Como estava antes do serviço/)).toBeVisible();         // dica do lado "Antes" de tipo que não é manutenção
  // abre a página do trabalho LIMPA: o aviso "Trabalho criado" mexe no endereço e o Next remonta a tela ~1 s depois — um arquivo escolhido
  // nesse intervalo se perderia (comportamento anterior a este PR, anotado para a coordenação)
  const id = /trabalhos\/([0-9a-f-]{36})/.exec(page.url())![1];
  await page.goto(`/admin/trabalhos/${id}`);
  await page.waitForLoadState("networkidle");
  // a tela já "acordou" (o envio é JavaScript): o React já ligou o campo de arquivo — senão a escolha do arquivo se perde
  await page.waitForFunction(() => [...document.querySelectorAll("input[type=file][multiple]")].every((el) => Object.keys(el).some((k) => k.startsWith("__reactProps"))));
  return id;
}
