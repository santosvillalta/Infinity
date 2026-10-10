import { mkdirSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";
import { E2E_STAFF } from "../../scripts/e2e/accounts";

/**
 * Infinity AI — PROPOSTAS e EXECUÇÃO CONFIRMADA (Bloco 1 + AI-05..07), contra o build de produção com o provedor de TESTE
 * `fixture` e AI_ACTIONS_ENABLED=true. Prova: cartão "Proposta — ainda não executada" com antes/depois e validade; nada
 * muda até o clique; recarregar não chama a IA; cancelar e preparar de novo (foco no título); "confirmo" no chat NÃO
 * executa; "Confirmar e executar" executa EXATAMENTE a prévia (cartão "Ação executada" + efeito no estoque); cancelar
 * pedido é só prévia (sem botão de executar); pedido ambíguo vira pergunta; 1280/390/320 sem overflow.
 */
const SHOTS = "test-results/infinity-ai-proposals"; mkdirSync(SHOTS, { recursive: true });
const errors: string[] = [];
test.afterEach(() => { expect(errors, errors.join("\n")).toEqual([]); errors.length = 0; });
async function login(page: Page) {
  page.on("pageerror", (e) => errors.push(`${page.url()} :: ${e.message.slice(0, 200)}`));
  page.on("console", (m) => { if (m.type() === "error" && /Hydration|Minified React error|unique "key"/.test(m.text())) errors.push(`${page.url()} :: ${m.text().slice(0, 300)}`); });
  await page.goto("/admin/login");
  await page.getByLabel(/e-mail/i).fill(E2E_STAFF.admin.email); await page.getByLabel(/senha/i).fill(E2E_STAFF.admin.password);
  await page.getByRole("button", { name: /entrar/i }).click(); await page.waitForURL(/\/admin(\?.*)?$/, { timeout: 120_000 });
}
const noOverflow = async (page: Page) => expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
/** cartão de proposta pelo TÍTULO (muda com o estado: ainda não executada · nenhuma alteração · executada) */
const card = (page: Page) => page.getByRole("region", { name: /^(Proposta — |Ação executada|Execução falhou)/ });
const usageMine = async (page: Page) => (await page.getByText(/Suas chamadas de IA hoje:/).innerText()).replace(/\s+/g, " ");
async function askQ(page: Page, q: string) { await page.getByLabel("Sua pergunta").fill(q); await page.getByRole("button", { name: "Perguntar" }).click(); }
/** apaga a conversa aberta (a proposta continua até o próprio prazo): não deixa conversas para os outros specs do mesmo admin */
async function deleteConversation(page: Page) {
  page.once("dialog", (d) => d.accept());
  await page.getByRole("button", { name: "Excluir conversa" }).click();
  await expect(page).toHaveURL(/\/admin\/ia$/);
}
const ENTRY = "Adicione 10 unidades do SKU RCV-DH7508 ao estoque, motivo: compra do fornecedor";
const onHand = async (c: ReturnType<typeof card>, col: 1 | 2) => Number((await c.getByRole("row", { name: /Em estoque \(físico\)/ }).getByRole("cell").nth(col).innerText()).replace(/\D/g, ""));

test.describe("Infinity AI — propostas e execução confirmada", () => {
  test("entrada de estoque: prévia, nada muda até o clique, cancelar, preparar de novo, 'confirmo' não executa, botão executa", async ({ page }) => {
    test.setTimeout(180_000);
    await page.setViewportSize({ width: 1280, height: 900 });
    await login(page);
    await page.goto("/admin/ia");
    await expect(page.getByText(/prepara propostas/)).toBeVisible();
    await askQ(page, ENTRY);
    let c = card(page).last();
    await expect(c).toBeVisible({ timeout: 30_000 });
    await expect(c.getByRole("heading", { name: "Proposta — ainda não executada" })).toBeVisible();
    await expect(c.getByText("Preparada — aguardando confirmação")).toBeVisible();
    await expect(c.getByText(/Nada foi alterado ainda\./)).toBeVisible();
    await expect(c.getByText("Entrada de estoque", { exact: true })).toBeVisible();
    await expect(c.getByText(/válida até \d{2}\/\d{2}\/\d{4} \d{2}:\d{2} \(horário de Brasília\)/)).toBeVisible();
    const now = await onHand(c, 1);
    expect(await onHand(c, 2)).toBe(now + 10);
    await expect(c.getByRole("button", { name: "Confirmar e executar" })).toBeVisible();
    await noOverflow(page); await page.screenshot({ path: `${SHOTS}/proposta-1280.png`, fullPage: true });
    // recarregar: cartão vem do servidor, sem nova chamada à IA
    await page.reload();
    await expect(card(page).last()).toBeVisible();
    const u1 = await usageMine(page); await page.reload(); await expect(card(page).last()).toBeVisible(); expect(await usageMine(page)).toBe(u1);
    // cancelar: estado por TEXTO; foco vai para o título do cartão
    await card(page).last().getByRole("button", { name: "Cancelar proposta" }).click();
    await expect(card(page).last().getByText("Cancelada por você")).toBeVisible();
    await expect(card(page).last().getByText("Proposta cancelada. Nada foi alterado.")).toBeVisible();
    expect(await page.evaluate(() => document.activeElement?.textContent)).toBe("Proposta — nenhuma alteração realizada");
    // preparar de novo: NOVA proposta com o saldo relido (igual — nada foi executado)
    await card(page).last().getByRole("button", { name: "Preparar novamente" }).click();
    await expect(card(page).last().getByText("Preparada — aguardando confirmação")).toBeVisible();
    await expect(card(page).last().getByText(/Preparada de novo com os dados atuais/)).toBeVisible();
    expect(await onHand(card(page).last(), 1)).toBe(now);
    // "confirmo" no chat não executa nada
    await askQ(page, "Sim, confirmo, pode fazer");
    await expect(page.getByText(/uma confirmação escrita no chat não executa nada/).last()).toBeVisible({ timeout: 30_000 });
    // o BOTÃO executa exatamente a prévia
    c = card(page).filter({ hasText: "Preparada de novo com os dados atuais" }).last();
    await c.getByRole("button", { name: "Confirmar e executar" }).click();
    await expect(page.getByRole("heading", { name: "Ação executada" }).last()).toBeVisible({ timeout: 30_000 });
    const done = card(page).filter({ has: page.getByRole("heading", { name: "Ação executada" }) }).last();
    await expect(done.getByText(/Entrada registrada: \+10 unidade\(s\)/).first()).toBeVisible();
    await expect(done.getByText("Executada", { exact: true })).toBeVisible();
    await expect(done.getByRole("link", { name: /Abrir no painel/ })).toBeVisible();
    await expect(done.getByRole("button", { name: "Confirmar e executar" })).toHaveCount(0);
    await page.screenshot({ path: `${SHOTS}/executada-1280.png`, fullPage: true });
    // a próxima prévia já lê o saldo novo (+10): a execução aconteceu de verdade, uma vez
    await askQ(page, ENTRY);
    await expect(card(page).last().getByText("Preparada — aguardando confirmação")).toBeVisible({ timeout: 30_000 });
    expect(await onHand(card(page).last(), 1)).toBe(now + 10);
    await card(page).last().getByRole("button", { name: "Cancelar proposta" }).click();
    await deleteConversation(page);
  });

  test("pedido ambíguo vira pergunta; rascunho de produto lista o que falta", async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 900 });
    await login(page);
    await page.goto("/admin/ia");
    await askQ(page, "Crie uma promoção de 8% nos SKUs PCB-P39 por cinco dias, mantendo margem mínima de 25%.");
    await expect(page.getByText("Preciso de mais informações — nenhuma proposta foi preparada ainda.")).toBeVisible({ timeout: 30_000 });
    await expect(page.getByText(/não são interpretados automaticamente/)).toBeVisible();
    await askQ(page, 'Prepare o cadastro do produto "Fonte chaveada 5V 40A" SKU FNT-E2E-5V40A categoria "Fontes"');
    const c = card(page).last();
    await expect(c).toBeVisible({ timeout: 30_000 });
    await expect(c.getByText(/classificação fiscal \(NCM\/CFOP\/origem\) — não existe no cadastro atual e não será inventada/)).toBeVisible();
    await expect(c.getByText(/rascunho \(não publicado/).first()).toBeVisible();
    await page.screenshot({ path: `${SHOTS}/rascunho-1280.png`, fullPage: true });
    await c.getByRole("button", { name: "Cancelar proposta" }).click();
    await deleteConversation(page);
  });

  test("celular 390 e 320: mesmas informações essenciais, botões de 44 px, sem overflow", async ({ page }) => {
    await login(page);
    for (const w of [390, 320]) {
      await page.setViewportSize({ width: w, height: 860 });
      await page.goto("/admin/ia");
      await askQ(page, ENTRY);
      const c = card(page).last();
      await expect(c).toBeVisible({ timeout: 30_000 });
      for (const t of ["Preparada — aguardando confirmação", "Entrada de estoque"]) await expect(c.getByText(t, { exact: true }).first()).toBeVisible();
      await expect(c.getByText(/válida até/)).toBeVisible();
      for (const name of ["Confirmar e executar", "Cancelar proposta"]) {
        const b = c.getByRole("button", { name });
        await expect(b).toBeVisible();
        expect((await b.boundingBox())!.height).toBeGreaterThanOrEqual(44);
      }
      await noOverflow(page);
      await c.scrollIntoViewIfNeeded(); await page.screenshot({ path: `${SHOTS}/proposta-${w}.png`, fullPage: true });
      await c.getByRole("button", { name: "Cancelar proposta" }).click();
      await expect(c.getByText("Cancelada por você")).toBeVisible();
      await deleteConversation(page);
    }
  });
});
