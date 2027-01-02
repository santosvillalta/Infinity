/**
 * R-243 — cliques seguidos no + e no − do carrinho: o número muda na hora e a loja grava uma vez, no fim. Preço, total e estoque são
 * sempre do servidor; o checkout espera a gravação; recusa e falta de resposta voltam ao número confirmado.
 */
import { execFileSync } from "node:child_process";
import path from "node:path";
import { expect, test, type Browser, type Locator, type Page } from "@playwright/test";

const fx = (...a: string[]) => execFileSync(process.execPath, [path.resolve("node_modules/tsx/dist/cli.mjs"), "--tsconfig", "tsconfig.json", "scripts/e2e/shared-cart-fixture.ts", ...a], { encoding: "utf8" });

for (const [nome, viewport] of [["computador", { width: 1280, height: 900 }], ["celular", { width: 390, height: 844 }]] as const) {
  test.describe(`R-243 — cliques no + (${nome})`, () => {
    let marca: string;
    let unidade: { sku: string; name: string };
    let pacote: { sku: string; name: string };
    let outra: { sku: string; name: string };
    let kit: { sku: string; name: string };
    test.beforeAll(() => {
      marca = `CLQ${nome.slice(0, 3).toUpperCase()}${Date.now().toString(36).toUpperCase()}`;
      ({ unidade, pacote, outra, kit } = JSON.parse(fx("criar", marca).trim().split("\n").at(-1)!));
    });
    test.afterAll(() => { fx("retirar", marca); });

    async function carrinho(browser: Browser, ...skus: string[]) {
      const page = await (await browser.newContext({ viewport })).newPage();
      for (const sku of skus) {
        await page.goto(`/p/${sku.toLowerCase()}`);
        await page.waitForLoadState("networkidle");
        await page.getByRole("button", { name: /Adicionar ao carrinho/ }).first().click();
        await expect(page.getByText(/Adicionado ao carrinho/)).toBeVisible();
      }
      await page.goto("/carrinho");
      await page.waitForLoadState("networkidle");
      return page;
    }
    const mais = (p: Page, n: string) => p.getByRole("button", { name: `Aumentar quantidade de ${n}` });
    const campo = (p: Page, n: string) => p.getByRole("textbox", { name: new RegExp(`^Quantidade (de pacotes )?de ${n}$`) });
    const resumo = (p: Page) => p.locator("#resumo-carrinho");
    /** 5 cliques disparados dentro da página, um por vez do laço dela: não dependem da velocidade de quem testa */
    const cincoCliques = (botao: Locator) => botao.evaluate(async (b: HTMLButtonElement) => {
      b.focus();
      for (let i = 0; i < 5; i++) { b.click(); await new Promise((ok) => setTimeout(ok, 0)); }
    });
    const gravacoes = (p: Page) => {
      const n = { total: 0 };
      p.on("request", (r) => { if (r.method() === "POST" && r.headers()["next-action"]) n.total += 1; });
      return n;
    };
    /** no celular a barra fixa só aparece com o resumo fora da tela; com ele visível, o botão é o do resumo */
    const irAoCheckout = async (p: Page) => {
      const barra = p.locator(".st-buybar").getByRole("link", { name: /Checkout/ });
      return (await barra.isVisible()) ? barra : resumo(p).getByRole("link", { name: /Continuar para o checkout/ });
    };

    test("5 cliques seguidos somam 5, com uma gravação; o foco fica no botão", async ({ browser }) => {
      const p = await carrinho(browser, unidade.sku);
      const n = gravacoes(p);
      await cincoCliques(mais(p, unidade.name));
      await expect(campo(p, unidade.name)).toHaveValue("6");
      await expect(resumo(p).getByText("Atualizando…").first()).toBeVisible();
      await expect(resumo(p).getByText("Atualizando…")).toHaveCount(0, { timeout: 15_000 });
      await expect(resumo(p)).toContainText("R$ 90,00");
      await expect(mais(p, unidade.name)).toBeFocused();
      expect(n.total).toBe(1);
      await p.reload();
      await expect(campo(p, unidade.name)).toHaveValue("6");
      await p.context().close();
    });

    test("cliques e checkout em seguida: o checkout mostra o número novo", async ({ browser }) => {
      const p = await carrinho(browser, unidade.sku);
      for (let i = 0; i < 3; i++) await mais(p, unidade.name).click();
      await (await irAoCheckout(p)).click();
      await p.waitForURL(/\/checkout$/, { timeout: 30_000 });
      await expect(p.getByText("4 unidades").first()).toBeAttached();
      await p.context().close();
    });

    test("recusa do servidor: volta ao número confirmado, com a mensagem", async ({ browser }) => {
      const p = await carrinho(browser, unidade.sku);
      fx("pausar", unidade.sku);
      try {
        await mais(p, unidade.name).click();
        await mais(p, unidade.name).click();
        await expect(p.getByRole("alert").filter({ hasText: /disponível/ }).first()).toBeVisible({ timeout: 15_000 });
        await expect(campo(p, unidade.name)).toHaveValue("1");
        await expect(resumo(p).getByText("Atualizando…")).toHaveCount(0);
      } finally { fx("reativar", unidade.sku); }
      await p.context().close();
    });

    test("servidor sem resposta: sai do 'Atualizando…', avisa e mostra o que o servidor tem", async ({ browser }) => {
      test.setTimeout(60_000);
      const p = await carrinho(browser, unidade.sku);
      await p.route("**/carrinho", (route) => (route.request().method() === "POST" ? undefined : route.continue()));
      await mais(p, unidade.name).click();
      await expect(resumo(p).getByText("Atualizando…").first()).toBeVisible();
      await expect(p.getByRole("alert").filter({ hasText: "Não foi possível atualizar o carrinho" })).toBeVisible({ timeout: 30_000 });
      await expect(campo(p, unidade.name)).toHaveValue("1");
      await expect(resumo(p).getByText("Atualizando…")).toHaveCount(0);
      await p.context().close();
    });

    test("Remover cancela o que estava pendente", async ({ browser }) => {
      const p = await carrinho(browser, unidade.sku, pacote.sku);
      await mais(p, unidade.name).click();
      await p.getByRole("button", { name: `Remover ${unidade.name}` }).click();
      await expect(campo(p, unidade.name)).toHaveCount(0, { timeout: 15_000 });
      await p.waitForTimeout(1_500);
      await p.reload();
      await expect(campo(p, unidade.name)).toHaveCount(0);
      await expect(campo(p, pacote.name)).toHaveValue("1");
      await p.context().close();
    });

    test("duas linhas acima do estoque: um ajuste só", async ({ browser }) => {
      const p = await carrinho(browser, unidade.sku, outra.sku);
      for (const n of [unidade.name, outra.name]) {
        await campo(p, n).fill("9"); await campo(p, n).press("Enter");
        await expect(resumo(p).getByText("Atualizando…")).toHaveCount(0, { timeout: 15_000 });
        await p.waitForLoadState("networkidle");
      }
      fx("estoque", unidade.sku, "3"); fx("estoque", outra.sku, "4");
      try {
        const n = gravacoes(p);
        await p.reload();
        await expect(campo(p, unidade.name)).toHaveValue("3", { timeout: 15_000 });
        await expect(campo(p, outra.name)).toHaveValue("4");
        await expect(p.getByText(/O estoque diminuiu/)).toHaveCount(2);
        expect(n.total).toBe(1);
      } finally { fx("estoque", unidade.sku, "100000"); fx("estoque", outra.sku, "100000"); }
      await p.context().close();
    });

    // ——— r293 ———
    const atualizando = (p: Page) => p.getByText("Atualizando…");
    /** chega ao carrinho andando pela loja (o "voltar" do navegador volta para a vitrine sem recarregar o site) */
    async function carrinhoPelaVitrine(browser: Browser, ...skus: string[]) {
      const p = await carrinho(browser, ...skus);
      await p.goto("/c");
      await p.waitForLoadState("networkidle");
      await p.locator('a[href="/carrinho"]:visible').first().click();
      await p.waitForURL(/\/carrinho$/);
      await p.waitForLoadState("networkidle");
      return p;
    }
    /** o número do campo ou está certo, ou está coberto por "Atualizando…" — nunca um número velho parado */
    async function nuncaNumeroVelho(p: Page, nomeProduto: string, certo: string) {
      for (let i = 0; i < 12; i++) {
        const [valor, visivel, marcas] = [await campo(p, nomeProduto).inputValue().catch(() => null), await campo(p, nomeProduto).isVisible().catch(() => false), await atualizando(p).count()];
        if (visivel && valor !== certo) expect(marcas, `campo com ${valor} sem "Atualizando…"`).toBeGreaterThan(0);
        await p.waitForTimeout(100);
      }
    }
    /** a gravação passa pelo servidor na hora; só a resposta demora `ms` */
    const lento = (p: Page, ms: number) => p.route("**/carrinho", async (r) => {
      if (r.request().method() !== "POST") return r.continue();
      const resposta = await r.fetch(); await new Promise((ok) => setTimeout(ok, ms)); await r.fulfill({ response: resposta }).catch(() => undefined);
    });

    test("voltar em seguida e avançar: o número é o novo, e o clique seguinte soma nele", async ({ browser }) => {
      const p = await carrinhoPelaVitrine(browser, unidade.sku);
      for (let i = 0; i < 4; i++) await mais(p, unidade.name).click();
      await p.goBack();
      await p.waitForURL(/\/c$/);
      await p.waitForTimeout(2_000);
      await p.goForward();
      await p.waitForURL(/\/carrinho$/);
      await nuncaNumeroVelho(p, unidade.name, "5");
      await expect(campo(p, unidade.name)).toHaveValue("5");
      await expect(resumo(p)).toContainText("R$ 75,00");
      await expect(atualizando(p)).toHaveCount(0, { timeout: 15_000 });
      await mais(p, unidade.name).click();
      await expect(atualizando(p)).toHaveCount(0, { timeout: 15_000 });
      await p.reload();
      await expect(campo(p, unidade.name)).toHaveValue("6");
      await p.context().close();
    });

    test("avançar com a gravação ainda no caminho: fica 'Atualizando…' até o número certo", async ({ browser }) => {
      test.setTimeout(60_000);
      const p = await carrinhoPelaVitrine(browser, unidade.sku);
      // o pedido demora a CHEGAR ao servidor: ao avançar, o servidor ainda tem o número velho
      await p.route("**/carrinho", async (r) => {
        if (r.request().method() === "POST") await new Promise((ok) => setTimeout(ok, 3_000));
        await r.continue().catch(() => undefined);
      });
      await mais(p, unidade.name).click();
      await p.waitForTimeout(900);
      await p.goBack();
      await p.waitForURL(/\/c$/);
      await p.waitForTimeout(100);
      await p.goForward();
      await p.waitForURL(/\/carrinho$/);
      await nuncaNumeroVelho(p, unidade.name, "2");
      await expect(campo(p, unidade.name)).toHaveValue("2", { timeout: 20_000 });
      await expect(atualizando(p)).toHaveCount(0, { timeout: 20_000 });
      await p.context().close();
    });

    test("voltar pela loja (ícone do carrinho) logo depois dos cliques: número novo", async ({ browser }) => {
      const p = await carrinhoPelaVitrine(browser, unidade.sku);
      for (let i = 0; i < 2; i++) await mais(p, unidade.name).click();
      await p.goBack();
      await p.waitForURL(/\/c$/);
      await p.locator('a[href="/carrinho"]:visible').first().click();
      await p.waitForURL(/\/carrinho$/);
      await expect(campo(p, unidade.name)).toHaveValue("3");
      await expect(atualizando(p)).toHaveCount(0, { timeout: 15_000 });
      await p.context().close();
    });

    test("tela guardada pelo navegador (celular): ao voltar, o carrinho é relido", async ({ browser }) => {
      const p = await carrinho(browser, unidade.sku);
      const outraAba = await p.context().newPage();
      await outraAba.goto("/carrinho");
      await outraAba.waitForLoadState("networkidle");
      await mais(outraAba, unidade.name).click();
      await expect(atualizando(outraAba)).toHaveCount(0, { timeout: 15_000 });
      await expect(campo(p, unidade.name)).toHaveValue("1");
      await p.evaluate(() => window.dispatchEvent(new PageTransitionEvent("pageshow", { persisted: true })));
      await expect(campo(p, unidade.name)).toHaveValue("2", { timeout: 15_000 });
      await expect(atualizando(p)).toHaveCount(0, { timeout: 15_000 });
      await p.context().close();
    });

    test("com desconto de parceiro, 'Você economiza' também espera o servidor", async ({ browser }) => {
      const p = await carrinho(browser, unidade.sku);
      await p.goto("/parceiro/rgbtech?para=%2Fcarrinho");
      await p.waitForLoadState("networkidle");
      const selo = p.getByTestId("selo-economia").first();
      await expect(selo).toContainText("R$ 1,50");
      await lento(p, 2_500);
      await mais(p, unidade.name).click();
      await expect(atualizando(p).first()).toBeVisible();
      await expect(selo).toBeHidden();
      await expect(selo).toContainText("R$ 3,00", { timeout: 20_000 });
      await expect(selo).toBeVisible();
      await p.context().close();
    });

    test("resposta perdida: relê sem recarregar a página", async ({ browser }) => {
      test.setTimeout(60_000);
      const p = await carrinho(browser, unidade.sku);
      let uma = true;
      await p.route("**/carrinho", async (r) => {
        if (r.request().method() !== "POST" || !uma) return r.continue();
        uma = false; await r.fetch();                 // o servidor grava; a resposta nunca chega
      });
      await p.evaluate(() => { (window as unknown as { marca: boolean }).marca = true; });
      await mais(p, unidade.name).click();
      await expect(p.getByRole("alert").filter({ hasText: "Não foi possível atualizar o carrinho" })).toBeVisible({ timeout: 30_000 });
      await expect(campo(p, unidade.name)).toHaveValue("2", { timeout: 20_000 });
      await expect(atualizando(p)).toHaveCount(0);
      expect(await p.evaluate(() => (window as unknown as { marca?: boolean }).marca)).toBe(true);
      await p.context().close();
    });

    test("uma linha travada não perde a mudança da outra nem pergunta se quer sair", async ({ browser }) => {
      test.setTimeout(90_000);
      const p = await carrinho(browser, unidade.sku, outra.sku);
      let perguntas = 0;
      p.on("dialog", (d) => { perguntas += 1; void d.dismiss(); });
      let uma = true;
      await p.route("**/carrinho", (r) => {
        if (r.request().method() !== "POST" || !uma) return r.continue();
        uma = false; return undefined;                 // a primeira gravação nunca sai do lugar
      });
      await p.evaluate(() => { (window as unknown as { marca: boolean }).marca = true; });
      await mais(p, unidade.name).click();
      await mais(p, outra.name).click();
      await expect(p.getByRole("alert").filter({ hasText: "Não foi possível atualizar o carrinho" })).toHaveCount(1, { timeout: 30_000 });
      await expect(atualizando(p)).toHaveCount(0, { timeout: 30_000 });
      await expect(campo(p, unidade.name)).toHaveValue("1");
      await expect(campo(p, outra.name)).toHaveValue("2");
      expect(perguntas).toBe(0);
      expect(await p.evaluate(() => (window as unknown as { marca?: boolean }).marca)).toBe(true);
      await p.reload();
      await expect(campo(p, outra.name)).toHaveValue("2");
      await p.context().close();
    });

    test("Remover sem resposta: avisa e libera o botão", async ({ browser }) => {
      test.setTimeout(60_000);
      const p = await carrinho(browser, unidade.sku);
      await p.route("**/carrinho", (r) => (r.request().method() === "POST" ? undefined : r.continue()));
      const remover = p.getByRole("button", { name: `Remover ${unidade.name}` });
      await remover.click();
      await expect(p.getByRole("alert").filter({ hasText: "Não foi possível atualizar o carrinho" })).toBeVisible({ timeout: 30_000 });
      await expect(remover).toBeEnabled({ timeout: 20_000 });
      await expect(campo(p, unidade.name)).toHaveValue("1");
      await p.context().close();
    });

    test("buscar pelo topo com mudança pendente: grava antes de sair, sem pergunta", async ({ browser }) => {
      const p = await carrinho(browser, unidade.sku);
      let perguntas = 0;
      p.on("dialog", (d) => { perguntas += 1; void d.dismiss(); });
      await lento(p, 1_500);
      await mais(p, unidade.name).click();
      const busca = p.getByRole("search").locator("input:visible").first();
      if (!(await busca.count())) await p.getByRole("button", { name: /Buscar|Pesquisar|menu/i }).first().click();
      await busca.fill("peca");
      await busca.press("Enter");
      await p.waitForURL(/\/buscar\?q=peca/, { timeout: 20_000 });
      expect(perguntas).toBe(0);
      await p.unroute("**/carrinho");
      await p.goto("/carrinho");
      await expect(campo(p, unidade.name)).toHaveValue("2");
      await p.context().close();
    });

    test("kit: 5 cliques seguidos somam 5, com uma gravação", async ({ browser }) => {
      const p = await carrinho(browser, kit.sku);
      const n = gravacoes(p);
      await cincoCliques(mais(p, kit.name));
      await expect(campo(p, kit.name)).toHaveValue("6");
      await expect(atualizando(p)).toHaveCount(0, { timeout: 15_000 });
      await expect(resumo(p)).toContainText("R$ 180,00");
      expect(n.total).toBe(1);
      await p.reload();
      await expect(campo(p, kit.name)).toHaveValue("6");
      await p.context().close();
    });

    // ——— r296 (falhas de rede) ———
    const semResposta = (p: Page) => p.getByRole("alert").filter({ hasText: "Não foi possível atualizar o carrinho" });
    /** 4 cliques, a gravação sai, "voltar" e "avançar". `chega` = o servidor grava; nos dois casos a resposta nunca volta */
    async function saiEVolta(browser: Browser, chega: boolean) {
      const p = await carrinhoPelaVitrine(browser, unidade.sku);
      let uma = true;
      await p.route("**/carrinho", async (r) => {
        if (r.request().method() !== "POST" || !uma) return r.continue();
        uma = false; if (chega) await r.fetch();
      });
      for (let i = 0; i < 4; i++) await mais(p, unidade.name).click();
      await p.waitForTimeout(900);
      await p.goBack();
      await p.waitForURL(/\/c$/);
      await p.waitForTimeout(500);
      await p.goForward();
      await p.waitForURL(/\/carrinho$/);
      return p;
    }

    test("gravação feita na saída se perde: ao voltar, a linha avisa e mostra o que a loja tem", async ({ browser }) => {
      test.setTimeout(90_000);
      const p = await saiEVolta(browser, false);
      await expect(semResposta(p)).toBeVisible({ timeout: 30_000 });
      await expect(campo(p, unidade.name)).toHaveValue("1");
      await expect(atualizando(p)).toHaveCount(0, { timeout: 20_000 });
      await p.context().close();
    });

    test("gravação feita na saída vale e a resposta se perde: sem aviso falso", async ({ browser }) => {
      test.setTimeout(90_000);
      const p = await saiEVolta(browser, true);
      await expect(campo(p, unidade.name)).toHaveValue("5", { timeout: 20_000 });
      await p.waitForTimeout(12_000);   // passa do prazo da gravação antiga
      await expect(semResposta(p)).toHaveCount(0);
      await expect(campo(p, unidade.name)).toHaveValue("5");
      await p.context().close();
    });

    // ——— r306: a releitura passa do teto de 15 s e a página recarrega; o aviso não pode sumir junto ———
    /**
     * A primeira gravação fica sem resposta (`chega` = o servidor grava mesmo assim). `sai` = "voltar" e "avançar" depois dos cliques.
     * Cada pedido demora `demora` ms; `releitura` é quanto demora a releitura que vem depois de a loja perguntar se o servidor responde.
     */
    async function redeLenta(browser: Browser, o: { chega?: boolean; sai: boolean; demora: number; releitura?: number; acao?: (p: Page) => Promise<void> }) {
      const p = o.sai ? await carrinhoPelaVitrine(browser, unidade.sku) : await carrinho(browser, unidade.sku);
      let uma = true, lento = false, perguntou = false;
      await p.route("**/carrinho**", async (r) => {
        const q = r.request();
        if (q.method() === "POST" && uma) { uma = false; if (o.chega) await r.fetch(); return; }
        if (lento) {
          // depois da pergunta, o que traz a página (releitura, ou a busca antecipada que ela aproveita) demora `releitura`
          const releitura = o.releitura !== undefined && perguntou && !!q.headers()["rsc"];
          if (q.method() === "HEAD") perguntou = true;
          await new Promise((ok) => setTimeout(ok, releitura ? o.releitura : o.demora));
        }
        await r.continue().catch(() => undefined);
      });
      await p.evaluate(() => { (window as unknown as { marca: boolean }).marca = true; });
      if (!o.sai) lento = true;
      if (o.acao) await o.acao(p); else for (let i = 0; i < 4; i++) await mais(p, unidade.name).click();
      if (o.sai) {
        await p.waitForTimeout(900);
        await p.goBack();
        await p.waitForURL(/\/c$/);
        await p.waitForTimeout(500);
        lento = true;
        await p.goForward();
        await p.waitForURL(/\/carrinho$/);
      }
      return p;
    }
    const recarregou = async (p: Page) => !(await p.evaluate(() => (window as unknown as { marca?: boolean }).marca).catch(() => undefined));
    async function acabou(p: Page, numero: string, avisa: boolean) {
      await expect(atualizando(p)).toHaveCount(0, { timeout: 30_000 });
      await expect(campo(p, unidade.name)).toHaveValue(numero);
      await p.waitForTimeout(2_000);
      await expect(semResposta(p)).toHaveCount(avisa ? 1 : 0);
    }

    for (const demora of [1_500, 2_500, 3_500]) {
      test(`gravação perdida na saída com cada pedido demorando ${demora} ms: o aviso aparece e fica`, async ({ browser }) => {
        test.setTimeout(120_000);
        const p = await redeLenta(browser, { sai: true, demora });
        await p.waitForTimeout(30_000);
        await acabou(p, "1", true);
        await p.context().close();
      });
    }

    for (const [nome306, opcoes, numero, avisa] of [
      ["gravação perdida na saída: o aviso aparece depois da recarga", { sai: true }, "1", true],
      ["gravação que valeu: a recarga não inventa aviso", { sai: true, chega: true }, "5", false],
      ["carrinho aberto, sem resposta: o aviso continua depois da recarga", { sai: false }, "1", true],
    ] as const) {
      test(`releitura além de 15 s, ${nome306}`, async ({ browser }) => {
        test.setTimeout(120_000);
        const p = await redeLenta(browser, { ...opcoes, demora: 1_500, releitura: 60_000 });
        await expect.poll(() => recarregou(p), { timeout: 60_000 }).toBe(true);
        await p.waitForLoadState("load");
        await acabou(p, numero, avisa);
        await p.context().close();
      });
    }

    // ——— B1 da r308: o aviso guardado na recarga só volta se ainda vale ———
    test("aviso guardado: remover que valeu e comprar de novo não mostra o aviso velho", async ({ browser }) => {
      test.setTimeout(150_000);
      const p = await redeLenta(browser, { sai: false, chega: true, demora: 1_500, releitura: 60_000, acao: (pg) => pg.getByRole("button", { name: `Remover ${unidade.name}` }).click() });
      await expect.poll(() => recarregou(p), { timeout: 60_000 }).toBe(true);
      await p.waitForLoadState("load");
      await expect(campo(p, unidade.name)).toHaveCount(0, { timeout: 30_000 });
      await p.unrouteAll({ behavior: "ignoreErrors" });
      await p.goto(`/p/${unidade.sku.toLowerCase()}`);
      await p.waitForLoadState("networkidle");
      await p.getByRole("button", { name: /Adicionar ao carrinho/ }).first().click();
      await expect(p.getByText(/Adicionado ao carrinho/)).toBeVisible();
      await p.goto("/carrinho");
      await p.waitForLoadState("networkidle");
      await expect(campo(p, unidade.name)).toHaveValue("1");
      await expect(semResposta(p)).toHaveCount(0);
      await p.context().close();
    });

    test("aviso guardado: o que já saiu da tela não volta depois da recarga de outra linha", async ({ browser }) => {
      test.setTimeout(180_000);
      const p = await carrinho(browser, unidade.sku, outra.sku);
      let perder = true, lento = false, perguntou = false;
      await p.route("**/carrinho**", async (r) => {
        const q = r.request();
        if (q.method() === "POST" && perder) { perder = false; return; }
        if (lento) {
          const releitura = perguntou && !!q.headers()["rsc"];
          if (q.method() === "HEAD") perguntou = true;
          await new Promise((ok) => setTimeout(ok, releitura ? 60_000 : 1_500));
        }
        await r.continue().catch(() => undefined);
      });
      await mais(p, unidade.name).click();                          // linha A sem resposta
      await expect(semResposta(p)).toHaveCount(1, { timeout: 30_000 });
      await expect(atualizando(p)).toHaveCount(0, { timeout: 30_000 });
      await campo(p, unidade.name).fill("12");                      // a pessoa mexe e desfaz: o aviso some, nada é gravado
      await campo(p, unidade.name).fill("1");
      await campo(p, unidade.name).blur();
      await expect(semResposta(p)).toHaveCount(0);
      await p.evaluate(() => { (window as unknown as { marca: boolean }).marca = true; });
      perder = true; lento = true;
      await mais(p, outra.name).click();                            // linha C sem resposta, e a página recarrega
      await expect.poll(() => recarregou(p), { timeout: 60_000 }).toBe(true);
      await p.waitForLoadState("load");
      await expect(atualizando(p)).toHaveCount(0, { timeout: 30_000 });
      await p.waitForTimeout(2_000);
      await expect(semResposta(p)).toHaveCount(1);
      await p.context().close();
    });

    test("releitura que termina enquanto se pergunta ao servidor: não recarrega a página", async ({ browser }) => {
      test.setTimeout(120_000);
      // pergunta 3 s + releitura 13,5 s = 16,5 s; o teto dos 15 s pergunta de novo e só tem resposta aos 18 s
      const p = await redeLenta(browser, { sai: true, chega: true, demora: 3_000, releitura: 13_500 });
      await p.waitForTimeout(30_000);
      await acabou(p, "5", false);
      expect(await recarregou(p)).toBe(false);
      await p.context().close();
    });

    test("avançar sem internet: o carrinho fica na tela, 'Atualizando…', e se acerta quando a rede volta", async ({ browser }) => {
      test.setTimeout(90_000);
      const p = await carrinhoPelaVitrine(browser, unidade.sku);
      for (let i = 0; i < 2; i++) await mais(p, unidade.name).click();
      await p.goBack();
      await p.waitForURL(/\/c$/);
      await p.waitForTimeout(2_000);
      await p.context().setOffline(true);
      await p.goForward();
      await p.waitForTimeout(5_000);
      await expect(p.getByRole("heading", { name: "Carrinho", exact: true })).toBeVisible();
      await expect(atualizando(p).first()).toBeVisible();
      await p.context().setOffline(false);
      await expect(campo(p, unidade.name)).toHaveValue("3", { timeout: 30_000 });
      await expect(atualizando(p)).toHaveCount(0, { timeout: 30_000 });
      await p.context().close();
    });

    const foto = async (p: Page, caso: string) => {
      if (!process.env.E2E_SHOTS_DIR) return;
      await p.getByRole("button", { name: "Entendi" }).click({ timeout: 1_000 }).catch(() => undefined);   // o aviso de estatística cobre a linha
      await p.screenshot({ path: path.join(process.env.E2E_SHOTS_DIR, `${caso}-${nome}.png`) });
    };
    /** item 8: com o erro à vista e a loja fora de alcance, nada cobre o carrinho */
    const soOAviso = async (p: Page, quantidade: string) => {
      await expect(atualizando(p)).toHaveCount(0, { timeout: 10_000 });
      await expect(semResposta(p)).toHaveCount(1);
      await expect(campo(p, unidade.name)).toHaveValue(quantidade);
      for (const botao of [mais(p, unidade.name), p.getByRole("button", { name: /Remover/ }).first()]) {
        await expect(botao).toBeVisible();
        await expect(botao).toBeEnabled();
      }
      // com 1 unidade o "−" fica no limite (aria-disabled) por regra; o que importa é estar na tela
      await expect(p.getByRole("button", { name: `Diminuir quantidade de ${unidade.name}` })).toBeVisible();
    };

    test("sem internet: fica só a frase de erro, com os botões na tela; a rede volta e o carrinho se acerta", async ({ browser }) => {
      test.setTimeout(120_000);
      const p = await carrinho(browser, unidade.sku);
      await p.context().setOffline(true);
      await mais(p, unidade.name).click();
      await expect(semResposta(p)).toBeVisible({ timeout: 30_000 });
      await p.waitForTimeout(3_000);
      await foto(p, "sem-internet");
      await soOAviso(p, "1");
      await cincoCliques(mais(p, unidade.name));                      // tentar de novo ainda sem rede: um aviso, nada preso
      await p.waitForTimeout(3_000);
      await soOAviso(p, "1");
      await p.context().setOffline(false);
      await p.waitForTimeout(8_000);                                  // a loja volta a responder e o carrinho é relido
      await expect(atualizando(p)).toHaveCount(0, { timeout: 30_000 });
      await expect(campo(p, unidade.name)).toHaveValue("1");
      await mais(p, unidade.name).click();
      await expect(atualizando(p)).toHaveCount(0, { timeout: 30_000 });
      await expect(campo(p, unidade.name)).toHaveValue("2");
      await p.reload();
      await expect(campo(p, unidade.name)).toHaveValue("2");
      await p.context().close();
    });

    test("resposta perdida e a rede cai: o número confirmado com o aviso; ao voltar, mostra o que a loja gravou", async ({ browser }) => {
      test.setTimeout(120_000);
      const p = await carrinho(browser, unidade.sku);
      let fora = false, uma = true;
      await p.route("**/carrinho", async (r) => {
        const metodo = r.request().method();
        if (metodo === "POST" && uma) { uma = false; await r.fetch(); fora = true; return r.abort("internetdisconnected"); }   // a loja gravou
        if (fora && (metodo === "HEAD" || metodo === "POST")) return r.abort("internetdisconnected");
        return r.continue();
      });
      await mais(p, unidade.name).click();
      await expect(semResposta(p)).toBeVisible({ timeout: 30_000 });
      await soOAviso(p, "1");
      fora = false;
      await expect(campo(p, unidade.name)).toHaveValue("2", { timeout: 30_000 });
      await expect(atualizando(p)).toHaveCount(0, { timeout: 30_000 });
      await p.context().close();
    });

    test("resposta perdida com o servidor lento: o número antigo não fica descoberto", async ({ browser }) => {
      test.setTimeout(90_000);
      const p = await carrinho(browser, unidade.sku);
      let uma = true;
      await p.route("**/carrinho", async (r) => {
        const metodo = r.request().method();
        if (metodo === "HEAD") { await new Promise((ok) => setTimeout(ok, 4_000)); return r.continue().catch(() => undefined); }
        if (metodo !== "POST" || !uma) return r.continue();
        uma = false; await r.fetch();                 // o servidor grava; a resposta nunca chega
      });
      await mais(p, unidade.name).click();
      await expect(semResposta(p)).toBeVisible({ timeout: 30_000 });
      await expect(resumo(p).getByText("Atualizando…").first()).toBeVisible({ timeout: 1_000 });
      await expect(campo(p, unidade.name)).toHaveValue("2", { timeout: 20_000 });
      await expect(atualizando(p)).toHaveCount(0, { timeout: 20_000 });
      await p.context().close();
    });
  });
}
