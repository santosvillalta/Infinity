import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { crc32, deflateSync } from "node:zlib";
import { expect, test, type Browser, type Page } from "@playwright/test";
import { E2E_STAFF } from "../../scripts/e2e/accounts";
import { fillStepUp, staffLogin } from "./helpers/staff-login";

/**
 * Orçamento ponta a ponta pelas TELAS: cliente pede (vários itens + relato de conserto) → admin encontra, lê, precifica,
 * define validade e envia → cliente consulta (código no e-mail) e aprova → admin vê a decisão; uma aba antiga do admin
 * não altera o orçamento aprovado. Manutenção com foto: a foto aparece no painel e não é pública. Só banco `_test`.
 */
const OUTBOX = path.resolve("storage/dev-outbox");
let n = 0;
const ctxIp = (browser: Browser) => browser.newContext({ extraHTTPHeaders: { "x-forwarded-for": `198.51.100.${120 + (n++ % 50)}` } });
async function codeFor(email: string, after: number): Promise<string> {
  for (let i = 0; i < 50; i++) {
    const files = (() => { try { return readdirSync(OUTBOX).filter((f) => f.endsWith(".json")).sort().reverse(); } catch { return []; } })();
    for (const f of files) {
      const m = JSON.parse(readFileSync(path.join(OUTBOX, f), "utf8")) as { to: string; text: string; at: string };
      if (m.to === email && Date.parse(m.at) >= after && /orçamentos/.test(m.text)) return /\b(\d{6})\b/.exec(m.text)![1]!;
    }
    await new Promise((r) => setTimeout(r, 200));
  }
  throw new Error(`nenhum código para ${email}`);
}
async function login(page: Page, who: { email: string; password: string }) {
  await staffLogin(page, who);                                // B1: senha + código do aplicativo (admin de teste com 2FA)
}
async function abrirNoAdmin(page: Page, numero: string) {
  await page.goto(`/admin/orcamentos?q=${numero}`);
  await page.getByRole("link", { name: `#${numero}`, exact: true }).click();
  await expect(page.getByRole("heading", { name: `Orçamento #${numero}` })).toBeVisible();
}
function png() {
  const chunk = (t: string, d: Buffer) => { const l = Buffer.alloc(4); l.writeUInt32BE(d.length); const td = Buffer.concat([Buffer.from(t, "latin1"), d]); const c = Buffer.alloc(4); c.writeUInt32BE(crc32(td) >>> 0); return Buffer.concat([l, td, c]); };
  const ih = Buffer.alloc(13); ih.writeUInt32BE(64, 0); ih.writeUInt32BE(64, 4); ih[8] = 8; ih[9] = 2;
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk("IHDR", ih), chunk("IDAT", deflateSync(Buffer.concat(Array.from({ length: 64 }, () => Buffer.concat([Buffer.from([0]), Buffer.alloc(64 * 3, 120)]))))), chunk("IEND", Buffer.alloc(0))]);
}

test("orçamento: cliente → admin → cliente → admin, com relatos por item e tela antiga do admin", async ({ browser }) => {
  const email = `ciclo.${Date.now()}@exemplo.com`;
  // ---- cliente pede: 2 itens livres, relato de conserto no 1º
  const cli = await ctxIp(browser); const c = await cli.newPage();
  await c.goto("/orcamento"); await c.waitForLoadState("networkidle");
  await c.getByRole("button", { name: "Adicionar outro item" }).click();
  await c.getByLabel("Produto ou peça").nth(0).fill("Módulo P3.9 outdoor (E2E)");
  await c.getByLabel("Quantidade do item 1").fill("12");
  await c.getByLabel("O que está acontecendo do item 1").fill("metade apagou depois da chuva");
  await c.getByRole("group", { name: /Condições do material do item 1/ }).getByRole("checkbox", { name: "CI danificado" }).check();
  await c.getByLabel("Produto ou peça").nth(1).fill("Fonte 5 V 40 A (E2E)");
  await c.getByLabel("Quantidade do item 2").fill("4");
  await c.getByLabel(/Algo mais que devemos saber/).fill("Entrega em Campinas");
  await c.getByRole("button", { name: "Continuar" }).click();
  await c.getByLabel("Nome", { exact: true }).fill("Cliente Ciclo E2E");
  await c.getByLabel("E-mail", { exact: true }).fill(email);
  await c.getByLabel("WhatsApp / telefone").fill("11988887777");
  await c.getByRole("button", { name: "Revisar pedido" }).click();
  await c.getByRole("button", { name: /Enviar pedido de orçamento/ }).click();
  await expect(c.getByRole("heading", { name: "Recebemos seu pedido de orçamento." })).toBeVisible();
  const numero = (await c.locator("[data-quote-number]").getAttribute("data-quote-number"))!;

  // ---- admin encontra e lê: itens, quantidades, contato e o relato ORIGINAL marcado como tal
  const adm = await browser.newContext(); const a = await adm.newPage();
  await login(a, E2E_STAFF.admin);
  await abrirNoAdmin(a, numero);
  const msg = a.getByText(/Mensagem original do cliente/).locator("..");
  await expect(msg).toContainText("Entrega em Campinas");
  await expect(msg).toContainText("• Item 1 — 12× Módulo P3.9 outdoor (E2E)");
  await expect(msg).toContainText("O que está acontecendo: metade apagou depois da chuva");
  await expect(msg).toContainText("Condições informadas: CI danificado");
  await expect(msg).toContainText("Relato não é diagnóstico");
  // o e-mail aparece DUAS vezes de propósito: nos dados do cliente e no bloco "Falar com o cliente" (#62), que diz para onde vai o aviso
  await expect(a.getByRole("definition").filter({ hasText: email })).toBeVisible();
  await expect(a.getByTestId("conversa-destino")).toContainText(email);
  const itens = a.locator("li").filter({ has: a.getByRole("button", { name: "Salvar item" }) });
  await expect(itens).toHaveCount(2);
  // precifica, define validade, analisa e envia (cada ação com o estado visto)
  // cada ação do painel redireciona para a mesma página: espera o EFEITO (não o aviso, que já estava na tela)
  await a.getByRole("button", { name: "Começar análise" }).click();
  await expect(a.getByRole("button", { name: "Marcar como enviado ao cliente" })).toBeVisible();
  await expect(a.getByText("sem preço", { exact: true })).toHaveCount(2);
  for (let k = 0; k < 2; k++) {
    const li = itens.filter({ has: a.getByText("sem preço", { exact: true }) }).first();
    await li.getByLabel("Preço un. (R$)").fill("100,00");
    await li.getByRole("button", { name: "Salvar item" }).click();
    await expect(a.getByText("sem preço", { exact: true })).toHaveCount(1 - k);
  }
  const validade = new Date(Date.now() + 5 * 86_400_000).toISOString().slice(0, 10);
  await a.getByLabel("Desconto (R$)").fill("20,00");
  await a.getByLabel("Válido até").fill(validade);
  await a.getByRole("button", { name: "Salvar condições" }).click();
  await expect(a.getByText(/^−\sR\$\s20,00$/)).toBeVisible();                            // resumo do painel
  // R-73(e): sem frete o envio é recusado — o painel avisa antes e o servidor explica; com 0 (retirada) envia
  await expect(a.getByTestId("falta-frete")).toHaveText("Falta definir o frete para enviar.");
  await expect(a.getByText("não definido", { exact: true })).toBeVisible();                // resumo: frete vazio
  await expect(a.getByText("obrigatório para enviar · 0 = retirada ou por conta do cliente")).toBeVisible();
  await fillStepUp(a);                                                                       // revisão do #69 (P-2): enviar pede o código (se venceu)
  await a.getByRole("button", { name: "Marcar como enviado ao cliente" }).click();
  await expect(a.getByText(/Defina o frete antes de enviar: o valor, ou 0 se for retirada ou por conta do cliente/)).toBeVisible();
  await a.getByLabel("Frete (R$)").fill("0,00");
  await a.getByRole("button", { name: "Salvar condições" }).click();
  await expect(a.getByTestId("falta-frete")).toHaveCount(0);
  await fillStepUp(a);
  await a.getByRole("button", { name: "Marcar como enviado ao cliente" }).click();
  await expect(a.getByText(/Aguardando resposta do cliente/)).toBeVisible();
  // 12×100 + 4×100 − 20 = 1.580,00 — calculado no SERVIDOR e mostrado igual nos dois lados
  await expect(a.getByText(/^R\$\s1\.580,00$/)).toBeVisible();
  // aba ANTIGA do admin, aberta com o orçamento "enviado"
  const antiga = await adm.newPage(); await abrirNoAdmin(antiga, numero);

  // ---- cliente consulta pelo e-mail e vê os MESMOS valores; aprova
  await c.goto(`/orcamento?numero=${numero}`);
  const t0 = Date.now();
  await c.getByLabel("E-mail usado na solicitação").fill(email);
  await c.getByRole("button", { name: "Receber código" }).click();
  await c.getByLabel("Código de 6 dígitos").fill(await codeFor(email, t0));
  await c.getByRole("button", { name: "Ver meus orçamentos" }).click();
  await expect(c.getByRole("heading", { name: `Orçamento #${numero}` })).toBeVisible();
  await expect(c.getByText("Total sem frete")).toHaveCount(0);                             // R-73(e): o cliente vê o frete antes de aprovar
  await expect(c.getByText("A combinar", { exact: true })).toHaveCount(0);
  await expect(c.locator("dt", { hasText: /^Frete$/ }).locator("xpath=following-sibling::dd[1]")).toHaveText(/^R\$\s0,00$/);   // o frete do envio
  await expect(c.getByText(/^−\sR\$\s20,00$/)).toBeVisible();
  await expect(c.getByText(/^R\$\s1\.580,00$/)).toBeVisible();
  await expect(c.getByText("Como enviadas no pedido")).toBeVisible();
  // trocar o número na URL por um orçamento de OUTRO e-mail não abre nada dele (a sessão só vê o próprio e-mail)
  const outro = String(Number(numero) - 1);
  await c.goto(`/orcamento?numero=${outro}`);
  await expect(c.getByRole("heading", { name: `Orçamento #${outro}` })).toHaveCount(0);
  await expect(c.getByText(`O orçamento #${outro} não está entre os orçamentos deste e-mail.`)).toBeVisible();
  expect(c.url()).not.toMatch(/@|%40|codigo|code=/i);
  await c.goto(`/orcamento?numero=${numero}`);
  await c.getByRole("button", { name: "Aprovar orçamento" }).click();
  await expect(c.getByText("Aprovado por você").first()).toBeVisible();

  // ---- aba antiga do admin tenta mudar frete/recusar: conflito, nada muda; recarregada mostra a decisão do cliente
  await antiga.getByLabel("Frete (R$)").fill("999,00");
  await antiga.getByRole("button", { name: "Salvar condições" }).click();
  await expect(antiga.getByText(/mudou desde que você abriu a página/)).toBeVisible();
  await a.reload();
  await expect(a.getByText("Aceito", { exact: true }).first()).toBeVisible();
  await expect(a.getByLabel("Frete (R$)")).toHaveValue("0,00");                            // o frete do envio, intacto
  // R-102 (revisão do PR #43, M1): aceito = valores travados com aviso; não é "expirado"; reabrir pede confirmação
  await expect(a.getByTestId("valores-travados")).toBeVisible();
  await expect(a.getByLabel("Frete (R$)")).toHaveAttribute("readonly", "");
  await expect(a.getByText(/Orçamento expirado/)).toHaveCount(0);
  await expect(a.getByText("Cliente aprovou — converta em pedido abaixo.")).toBeVisible();
  await expect(a.locator('[aria-label="Etapas do orçamento"] [aria-current="step"]')).toContainText("Aceito");   // etapa atual
  await expect(a.getByText(/\d+ × R\$/).first()).toBeVisible();                           // itens com quantidade × preço
  a.once("dialog", (d) => d.dismiss());                                                    // "Reabrir?" → Cancelar: nada muda
  await a.getByRole("button", { name: "Reabrir para análise" }).click();
  await a.waitForTimeout(500);
  await expect(a.locator('[aria-label="Etapas do orçamento"] [aria-current="step"]')).toContainText("Aceito");   // continua aceito
  await expect(a.getByTestId("valores-travados")).toBeVisible();
  await expect(a.getByTitle("quote.status.accepted")).toBeVisible();                       // histórico: decisão do cliente
  await c.reload();
  await expect(c.getByText("Aprovado por você").first()).toBeVisible();
  await expect(c.getByText("A combinar", { exact: true })).toHaveCount(0);
  await cli.close(); await adm.close();
});

test("manutenção com foto: chega ao painel com a foto; a foto não é pública nem aberta a papel sem orçamentos", async ({ browser }) => {
  const email = `manut.${Date.now()}@exemplo.com`;
  const cli = await ctxIp(browser); const c = await cli.newPage();
  await c.goto("/manutencao"); await c.waitForLoadState("networkidle");
  await c.getByRole("button", { name: /Parte apagada ou sem imagem/ }).click();
  await c.getByRole("checkbox", { name: "Um módulo apagado", exact: true }).check();
  await c.getByRole("button", { name: "Continuar", exact: true }).click();
  await c.getByRole("button", { name: /Pular esta etapa|Continuar/ }).last().click();
  await c.locator("#fotos").setInputFiles({ name: "painel.png", mimeType: "image/png", buffer: png() });
  await expect(c.getByAltText("Foto 1 escolhida")).toBeVisible({ timeout: 15_000 });
  await c.getByRole("button", { name: "Continuar", exact: true }).click();
  await c.getByLabel("Nome").fill("Cliente Manutenção E2E"); await c.getByLabel("WhatsApp / telefone").fill("(11) 90000-0000"); await c.getByLabel("E-mail").fill(email);
  await c.getByRole("button", { name: "Solicitar avaliação" }).click();
  await expect(c.getByRole("heading", { name: "Recebemos sua solicitação." })).toBeVisible({ timeout: 20_000 });
  const numero = (await c.getByText(/^#\d+$/).textContent())!.slice(1);

  const adm = await browser.newContext(); const a = await adm.newPage();
  await login(a, E2E_STAFF.admin);
  await abrirNoAdmin(a, numero);
  await expect(a.getByText("Sintomas observados pelo cliente — não é diagnóstico.")).toBeVisible();
  await expect(a.getByText("Um módulo apagado")).toBeVisible();
  const foto = a.getByAltText("Foto 1 enviada pelo cliente");
  await expect(foto).toBeVisible();
  expect(await foto.evaluate((img: HTMLImageElement) => img.complete && img.naturalWidth > 0)).toBe(true);
  const src = (await foto.getAttribute("src"))!;
  // sem sessão do painel: vai para o login; papel sem permissão de orçamentos (estoque): o middleware manda para /admin.
  // Em nenhum dos dois casos sai imagem (o service também exige a permissão: 404 se o middleware fosse contornado).
  const anon = await c.request.get(src, { maxRedirects: 0 });
  expect(anon.headers()["content-type"] ?? "").not.toMatch(/^image\//);
  expect([302, 303, 307, 308, 401, 403, 404]).toContain(anon.status());
  const est = await browser.newContext(); const e = await est.newPage();
  await login(e, E2E_STAFF.estoque);
  const r = await e.request.get(src, { maxRedirects: 0 });
  expect([302, 303, 307, 308, 403, 404]).toContain(r.status());
  expect(r.headers()["content-type"] ?? "").not.toMatch(/^image\//);
  if (r.status() >= 300 && r.status() < 400) expect(new URL(r.headers().location!, "http://x").pathname).toBe("/admin");
  // quem pode ver recebe a imagem com proteções (sem cache público, sem sniffing)
  const ok = await a.request.get(src);
  expect(ok.status()).toBe(200);
  expect(ok.headers()).toMatchObject({ "content-type": expect.stringMatching(/^image\//), "x-content-type-options": "nosniff", "cache-control": expect.stringContaining("no-store") });
  await cli.close(); await adm.close(); await est.close();
});
