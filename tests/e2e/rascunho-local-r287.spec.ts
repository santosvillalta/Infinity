import { expect, test, type Locator, type Page, type Route } from "@playwright/test";
import { E2E_STAFF } from "../../scripts/e2e/accounts";
import { staffLogin } from "./helpers/staff-login";

/**
 * r287 (reconferência do #278): a causa comum era agir sobre "o texto da tela" ou a posição na lista; agora tudo age sobre a IDENTIDADE do texto.
 * Cada caso é do revisor (T1, T2, T3, T5, T5b, T6), no navegador e em build de produção, em computador e celular. Falham no código de antes.
 */
const CHAVE = "infinity:rascunho:v1:";
const unico = () => `${Date.now().toString(36)}${Math.floor(Math.random() * 1e4).toString(36)}`.toUpperCase();
const D = 'textarea[name="descriptionHtml"]';

/** Os textos de cada chave (o mais novo primeiro), só o campo pedido; a marca de dono `__quem` não conta. */
const textos = (page: Page, campo: string) => page.evaluate(([p, c]) => Object.entries(localStorage)
  .filter(([k]) => k.startsWith(p) && !/__(saiu|quem)$/.test(k))
  .flatMap(([, v]) => { const e = JSON.parse(v) as { fields: Record<string, string>; older?: { fields: Record<string, string> }[] }; return [e, ...(e.older ?? [])].map((t) => t.fields[c]).filter((x) => x !== undefined); }), [CHAVE, campo] as const);
const marca = (page: Page) => page.evaluate((p) => (sessionStorage.getItem(`${p}__enviado`) ? "com marca" : "sem marca"), CHAVE);
const faixa = (page: Page) => page.getByText(/Recuperamos o que você digitava às \d{2}:\d{2}\./);
const abrirTudo = (campo: Locator) => campo.evaluate((t) => { for (let d = t.closest("details"); d; d = d.parentElement?.closest("details") ?? null) d.setAttribute("open", ""); });
const restaurar = (page: Page) => page.getByRole("button", { name: /^Restaurar/ }).click();
const salvar = (page: Page) => page.locator("form", { has: page.locator(D) }).getByRole("button", { name: /^Salvar/ });

async function produtoNovo(page: Page): Promise<string> {
  const sku = `R7-${unico()}`;
  await page.goto("/admin/produtos/novo");
  await expect(page.locator('input[name="name"]')).toBeVisible({ timeout: 90_000 });
  await abrirTudo(page.locator(D));
  await page.locator('input[name="name"]').fill(`Produto ${sku}`); await page.locator('input[name="sku"]').fill(sku);
  await page.locator(D).fill(`${sku} original`);
  await page.getByRole("button", { name: /^Criar produto/ }).click();
  await page.waitForURL(/produtos\/[0-9a-f-]{36}/, { timeout: 90_000 });
  const url = `${new URL(page.url()).pathname}?aba=informacoes`;
  await page.goto(url); await expect(page.locator(D)).toBeAttached({ timeout: 90_000 }); await page.waitForTimeout(2500); await abrirTudo(page.locator(D));
  return url;
}
/** Digita e espera guardar (pausa de 1 s); se a página ainda não "acordou", limpa e digita de novo. */
async function digitar(page: Page, campo: Locator, texto: string) {
  await expect(async () => { await campo.fill(""); await campo.fill(texto); await page.waitForTimeout(1500); expect((await textos(page, await campo.getAttribute("name") ?? "")).includes(texto)).toBe(true); }).toPass({ timeout: 90_000 });
}
/** O POST fica preso, sem resposta (a rede caiu no meio): `solta` libera no fim. */
async function prender(page: Page) {
  const presas: Route[] = [];
  await page.route("**/admin/**", (r) => { if (r.request().method() === "POST") { presas.push(r); return; } return r.continue(); });
  return async () => { for (const r of presas) await r.abort().catch(() => undefined); await page.unroute("**/admin/**"); };
}
async function criarParceiro(page: Page) {
  const id = unico().toLowerCase();
  await page.goto("/admin/parceiros/novo");
  await expect(page.locator('input[name="name"]')).toBeVisible({ timeout: 90_000 });
  await page.waitForTimeout(2000);
  await page.locator('input[name="name"]').fill(`Parceiro ${id}`);
  await page.locator('input[name="slug"]').fill(`p${id}`.slice(0, 30));
  await page.locator('input[name="percent"]').fill("5");
  await page.getByRole("button", { name: "Criar parceiro" }).click();
  await expect(page).toHaveURL(/\/admin\/parceiros\/[0-9a-f-]{36}/, { timeout: 60_000 });
  await page.waitForTimeout(2500);
}

for (const [nome, viewport] of [["computador", { width: 1280, height: 900 }], ["celular", { width: 390, height: 844 }]] as const) {
  test.describe(`r287 — ${nome}`, () => {
    test.use({ viewport });
    test.beforeEach(async ({ page }) => { test.setTimeout(180_000); await staffLogin(page, E2E_STAFF.admin); });

    for (const modo of ["recarregou", "foi pelo menu"] as const) {
      test(`T1 salvar sem resposta, ${modo}, e OUTRA tela dá certo: o texto do produto continua`, async ({ page }) => {
        const url = await produtoNovo(page);
        const texto = `T1 texto que NÃO chegou ao servidor ${unico()}`;
        await digitar(page, page.locator(D), texto);
        const solta = await prender(page);
        await salvar(page).click(); await page.waitForTimeout(2500);
        expect(await marca(page)).toBe("com marca");                                                     // enviou e a resposta não veio
        if (modo === "recarregou") await page.goto(url);
        else {                                                                                             // o menu: o Next só navega depois da ação em andamento; sem resposta, a pessoa acaba abrindo a tela pelo endereço
          await page.evaluate(() => (document.querySelector('a[href="/admin/parceiros"]') as HTMLElement | null)?.click()); await page.waitForTimeout(3000);
          if (!/\/admin\/parceiros(\?.*)?$/.test(page.url())) await page.goto("/admin/parceiros");
        }
        await solta(); await page.waitForTimeout(2500);
        expect(await marca(page)).toBe("sem marca");                                                     // a resposta se perdeu: a marca sai
        await criarParceiro(page);                                                                         // outra coisa que dá certo (?msg/?ok)
        expect(await textos(page, "descriptionHtml")).toEqual([texto]);                                    // o texto do produto continua no aparelho
        await page.goto(url);
        await expect(faixa(page)).toBeVisible({ timeout: 60_000 });                                       // e é oferecido de volta
      });
    }

    test("T1b qualquer envio de formulário apaga a marca anterior, mesmo sem texto longo", async ({ page }) => {
      const url = await produtoNovo(page);
      await digitar(page, page.locator(D), `T1b ${unico()} texto longo`);
      const solta = await prender(page);
      await salvar(page).click(); await page.waitForTimeout(2000);
      expect(await marca(page)).toBe("com marca");
      await page.evaluate(() => { const f = document.createElement("form"); f.addEventListener("submit", (e) => e.preventDefault()); document.body.appendChild(f); f.requestSubmit(); });
      expect(await marca(page)).toBe("sem marca");
      await solta(); await page.goto(url);
    });

    test("T2 duas abas no mesmo formulário: digitar numa não apaga o texto da outra", async ({ page, context }) => {
      const url = await produtoNovo(page);
      const b = await context.newPage(); await b.goto(url); await expect(b.locator(D)).toBeAttached({ timeout: 90_000 }); await b.waitForTimeout(2500); await abrirTudo(b.locator(D));
      const t1 = `T2 texto da ABA 1 ${unico()}`, t2 = `T2 texto da ABA 2 ${unico()}`;
      await page.locator(D).fill(t1); await page.waitForTimeout(1500);
      await b.locator(D).fill(t2); await b.waitForTimeout(1500);
      expect((await textos(page, "descriptionHtml")).sort()).toEqual([t1, t2].sort());
      await page.locator(D).pressSequentially("!"); await page.waitForTimeout(1500);                       // mais uma letra na aba 1
      expect((await textos(page, "descriptionHtml")).sort()).toEqual([`${t1}!`, t2].sort());              // o da aba 2 continua
      await b.close({ runBeforeUnload: false });
      const c = await context.newPage(); await c.goto(url);
      await expect(faixa(c)).toBeVisible({ timeout: 60_000 });                                            // a aba 2 caiu e voltou: o texto dela está lá
      await c.close();
    });

    test("T3 duas abas com a faixa aberta: Descartar numa nunca apaga o que a outra digitou depois", async ({ page, context }) => {
      const url = await produtoNovo(page);
      const antigo = `T3 ANTIGO ${unico()}`, novo = `T3 NOVO da aba 1 ${unico()}`;
      await page.locator(D).fill(antigo); await page.waitForTimeout(1500);
      await page.goto(url); await expect(faixa(page)).toBeVisible({ timeout: 60_000 }); await abrirTudo(page.locator(D));
      const b = await context.newPage(); await b.goto(url); await expect(faixa(b)).toBeVisible({ timeout: 60_000 });
      await page.locator(D).fill(novo); await page.waitForTimeout(1500);                                  // a aba 1 digita um texto NOVO
      await b.getByRole("button", { name: "Descartar" }).click(); await b.waitForTimeout(800);            // a faixa da aba 2 falava do ANTIGO
      expect(await textos(page, "descriptionHtml")).toEqual([novo]);                                      // só o ANTIGO saiu
      await b.close();
    });

    test("T5 campo vazio troca direto, sem frase; o que não ficou guardado pede o aviso e o segundo clique troca mesmo", async ({ page }) => {
      await page.goto("/admin/parceiros/novo");
      const T = page.locator('textarea[name="text_email"]');
      await expect(T).toBeVisible({ timeout: 90_000 }); await abrirTudo(T);
      const antigo = `T5 texto antigo do e-mail ${unico()}`;
      await digitar(page, T, antigo);
      await page.reload(); await expect(faixa(page)).toBeVisible({ timeout: 60_000 }); await abrirTudo(T);
      const meu = "Fale com ana@exemplo.com";                                                              // dado de pessoa: não fica guardado
      await T.fill(meu); await page.waitForTimeout(1500);
      await restaurar(page);
      await expect(page.locator("[data-draft-kept]")).toBeVisible(); await expect(T).toHaveValue(meu);     // 1º clique: avisa e não troca
      await restaurar(page);
      await expect(T).toHaveValue(antigo);                                                                 // 2º clique: troca mesmo (a frase passa a ser verdadeira)
      await expect(page.locator("[data-draft-kept]")).toHaveCount(0);
      await T.fill(""); await page.waitForTimeout(1500);                                                   // campo VAZIO: troca direto, sem frase
      if (await faixa(page).count()) { await restaurar(page); await expect(page.locator("[data-draft-kept]")).toHaveCount(0); }
    });

    test("T5b produto: faixa aberta, apagou o campo todo e clicou em Restaurar → troca direto, sem a frase", async ({ page }) => {
      const url = await produtoNovo(page);
      const antigo = `T5b texto antigo ${unico()}`;
      await digitar(page, page.locator(D), antigo);
      await page.goto(url); await expect(faixa(page)).toBeVisible({ timeout: 60_000 }); await abrirTudo(page.locator(D));
      await page.locator(D).fill(""); await page.waitForTimeout(1500);
      await restaurar(page);
      await expect(page.locator(D)).toHaveValue(antigo);
      await expect(page.locator("[data-draft-kept]")).toHaveCount(0);
    });

    test("T6 guia: o que se digita enquanto o salvamento anda continua guardado quando a resposta chega", async ({ page }) => {
      await page.goto("/admin/guias");
      await page.getByRole("button", { name: "Novo guia", exact: true }).click();
      await expect(page).toHaveURL(/\/admin\/guias\/(?!textos)[^/]+$/, { timeout: 60_000 });
      const titulo = page.getByLabel("Título da página");
      await expect(titulo).toBeVisible({ timeout: 90_000 }); await page.waitForTimeout(2500);
      const url = page.url();
      const primeira = `T6 primeira ${unico()}`, segunda = `${primeira} + segunda, digitada enquanto salvava`;
      await titulo.fill(primeira); await page.waitForTimeout(1500);
      await page.route("**/admin/**", async (r) => { if (r.request().method() === "POST") await new Promise((ok) => setTimeout(ok, 5000)); await r.continue(); });
      await page.getByRole("button", { name: "Salvar rascunho" }).last().click(); await page.waitForTimeout(700);
      await titulo.fill(segunda); await page.waitForTimeout(1500);                                         // digitou durante o salvamento
      await expect(page.getByText("Rascunho salvo. A loja não mudou.")).toBeVisible({ timeout: 30_000 });
      await page.unroute("**/admin/**"); await page.waitForTimeout(2000);
      const guardados = (await textos(page, "payload")).join("|");
      expect(guardados).toContain("enquanto salvava");                                                     // o que foi digitado depois continua guardado
      await page.goto(url);
      await expect(faixa(page)).toBeVisible({ timeout: 60_000 });                                         // a tela caiu e voltou: a oferta tem o texto novo
    });
  });
}
