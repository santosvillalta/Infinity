import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { E2E_STAFF } from "../../scripts/e2e/accounts";
import { pastImportDate, YEAR_TURN_GUARD_MS } from "../../scripts/e2e/analytics-clock";
import { enrollMfaInUi, fillStepUp, staffLogin } from "./helpers/staff-login";

/**
 * Analytics "Este ano" (23C.1/23C.2): as vendas fictícias do ML (criadas pelo teste do importador) são alinhadas para dentro
 * do ano corrente e nunca no futuro, em qualquer dia/horário (scripts/e2e/analytics-clock.ts). O Playwright precisa do
 * DATABASE_URL `_test` (mesmo das outras fixtures).
 */
const alignAnalyticsClock = () => JSON.parse(execFileSync(process.execPath, [path.resolve("node_modules/tsx/dist/cli.mjs"), "--tsconfig", "tsconfig.json", "scripts/e2e/align-analytics-clock.ts"],
  { env: process.env, encoding: "utf8" }).trim().split("\n").pop()!) as { orderedAt: string; count: number };

/** Os dados abaixo existem só no banco de E2E (scripts/e2e/prepare-db.ts). */
const ADMIN = E2E_STAFF.admin;
const ESTOQUE = E2E_STAFF.estoque;
const ENTRADAS_DO_MENU = ["Início", "Pedidos", "Orçamentos", "Mensagens", "Produtos", "Estoque", "Promoções", "Clientes", "Relatórios", "Páginas do site", "Configurações"];
const PRODUTO = "/p/pixel-led-p3-9-outdoor";
const INTERNOS = ["unitCost", "costCents", "marginRatio", "profitCents", "stockOnHand", "stockReserved", "marketplaceFee", "gatewayFee", "needsReview", "notesInternal", "idempotencyKey", "externalPriceCents"];

async function login(page: Page, who: { email: string; password: string }) {
  await staffLogin(page, who);                                // B1: senha + código do aplicativo quando a conta tem 2FA
}

/** Log do `next start` do webServer (playwright.config.ts); com E2E_BASE_URL (servidor externo) não há log local. */
const SERVER_LOG = process.env.E2E_BASE_URL ? null
  : path.resolve(process.env.E2E_ARTIFACTS_DIR ?? `e2e-artifacts/${process.env.E2E_SUITE ?? "all"}`, "server.log");
const serverLogSize = () => (SERVER_LOG && existsSync(SERVER_LOG) ? statSync(SERVER_LOG).size : 0);

/** Nenhum erro de renderização registrado pelo servidor desde `desde` (bytes do log). */
async function semErroNoServidor(desde: number) {
  if (!SERVER_LOG || !existsSync(SERVER_LOG)) return;
  await new Promise((r) => setTimeout(r, 1000));                         // o log passa por `sed -u | tee`: dá tempo de chegar
  const novo = readFileSync(SERVER_LOG).subarray(desde).toString("utf8");
  expect(novo, "erro no log do servidor").not.toMatch(/TypeError|Cannot read properties of (null|undefined)/);
}

async function semDadosInternos(page: Page) {
  const html = await page.content();
  for (const k of INTERNOS) expect(html, `campo interno "${k}" no HTML público`).not.toContain(k);
}

test.describe.serial("loja: catálogo → carrinho → checkout → pedido", () => {
  let pedidoUrl = "";
  let numero = "";

  test("catálogo e página de produto, com preço do servidor e sem dado interno", async ({ page }) => {
    await page.goto("/");
    await expect(page.getByRole("heading", { level: 1, name: /Peças, componentes e soluções/i })).toBeVisible();
    await page.goto("/c");
    await page.getByRole("link", { name: /Pixel\/lâmpada LED P3.9 outdoor/i }).first().click();
    await expect(page).toHaveURL(new RegExp(PRODUTO));
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(/Pixel\/lâmpada LED P3.9 outdoor/);
    await expect(page.getByText("R$ 49,75").first()).toBeVisible();
    await semDadosInternos(page);
  });

  test("trocar de oferta atualiza o preço pelo servidor; adicionar ao carrinho", async ({ page }) => {
    await page.goto(PRODUTO);
    // seletor de embalagem é um grupo de rádios (24A.3B); o nome acessível começa pelo rótulo da oferta
    await page.getByRole("radio", { name: /^1\.000 unidades/ }).check();
    await expect(page.getByText("R$ 349,35").first()).toBeVisible();
    await page.getByRole("radio", { name: /^100 unidades/ }).check();
    await page.getByLabel("Quantidade").fill("2");
    await expect(page.getByText("R$ 99,50").first()).toBeVisible();
    await page.getByRole("button", { name: /Adicionar ao carrinho/i }).click();
    await expect(page.getByText(/Adicionado ao carrinho/i)).toBeVisible();
    await page.goto("/carrinho");
    await expect(page.getByText("100 unidades").first()).toBeVisible();
    await expect(page.getByText("R$ 99,50").first()).toBeVisible();
  });

  test("checkout: cotação de frete no servidor e criação do pedido", async ({ page }) => {
    await page.goto(PRODUTO);
    await page.getByRole("radio", { name: /^100 unidades/ }).check();
    await page.getByRole("button", { name: /Adicionar ao carrinho/i }).click();
    await expect(page.getByText(/Adicionado ao carrinho/i)).toBeVisible();
    // 24B.1: checkout em etapas (Identificação → Entrega → Pagamento → Revisão); o CEP ainda pode vir no link
    await page.goto("/checkout?cep=04567000");
    await page.getByLabel("Nome completo").fill("Cliente E2E");
    await page.getByLabel("E-mail").fill("cliente.e2e@exemplo.com");
    await page.getByLabel("Telefone / WhatsApp").fill("11999990000");
    await page.getByRole("button", { name: "Continuar" }).click();
    await expect(page.getByRole("radio", { name: /Envio padrão \(teste\)/ })).toBeVisible();
    await expect(page.getByRole("radio", { name: /Retirar na loja/ })).toBeVisible();
    await page.getByLabel("Rua / avenida").fill("Rua de Teste");
    await page.getByLabel("Número").fill("100");
    await page.getByLabel("Bairro").fill("Centro");
    await page.getByLabel("Cidade").fill("São Paulo");
    await page.getByLabel("Estado (UF)").fill("SP");
    await page.getByRole("radio", { name: /Envio padrão \(teste\)/ }).check();
    await page.getByRole("button", { name: "Continuar" }).click();
    await page.getByRole("button", { name: "Revisar pedido" }).click();
    await page.getByRole("button", { name: "Finalizar pedido" }).click();
    await page.waitForURL(/\/pedido\/[0-9a-f-]{36}/, { timeout: 15_000 });
    pedidoUrl = new URL(page.url()).pathname;
    const titulo = await page.getByRole("heading", { level: 1 }).textContent();
    numero = (titulo ?? "").match(/\d+/)?.[0] ?? "";
    expect(numero).not.toBe("");
    await expect(page.getByText(/Envio padrão \(teste\)/)).toBeVisible();
    await expect(page.getByText("R$ 25,00")).toBeVisible();   // 24B.1: o frete cobrado aparece no resumo do pedido
    await expect(page.getByText(/pagamento online ainda não está ativo/i)).toBeVisible(); // sem Mercado Pago real
    await semDadosInternos(page);
  });

  test("IDOR: o link do pedido sozinho não abre em outro navegador", async ({ browser }) => {
    const outro = await browser.newContext();
    const page = await outro.newPage();
    await page.goto(pedidoUrl);
    await expect(page).toHaveURL(/\/meus-pedidos/);
    await page.goto(`${pedidoUrl}?email=intruso@exemplo.com`);
    await expect(page).toHaveURL(/\/meus-pedidos/);
    // 24B.2: nem o e-mail CERTO na URL abre o pedido — a consulta sem conta exige o código enviado ao e-mail
    await page.goto(`${pedidoUrl}?email=cliente.e2e@exemplo.com`);
    await expect(page).toHaveURL(/\/meus-pedidos/);
    await outro.close();
  });

  test("meus pedidos (sem conta): resposta neutra para e-mail certo ou errado; nada do pedido aparece sem o código", async ({ browser }) => {
    const ctx = await browser.newContext(); const page = await ctx.newPage();
    for (const email of ["outra.pessoa@exemplo.com", "cliente.e2e@exemplo.com"]) {
      await page.goto("/meus-pedidos");
      await page.getByLabel("Nº do pedido").fill(numero); await page.getByLabel("E-mail usado na compra").fill(email);
      await page.getByRole("button", { name: "Consultar" }).click();
      await expect(page.getByText(/Se o número e o e-mail corresponderem a um pedido/)).toBeVisible();   // igual nos dois casos
      await expect(page.getByText(`Pedido #${numero}`)).toHaveCount(0);
      await expect(page.getByText(/Rua de Teste/)).toHaveCount(0);
    }
    await semDadosInternos(page);
    await ctx.close();
  });
});

test("orçamento público: solicitar e acompanhar", async ({ page }) => {
  await page.goto("/orcamento");
  await page.waitForLoadState("networkidle");   // fluxo guiado: clique só depois da hidratação
  await page.getByLabel("Produto ou peça").fill("Módulo P3.9 outdoor — 20 peças");
  await page.getByLabel("Quantidade", { exact: true }).fill("20");
  await page.getByRole("button", { name: "Continuar" }).click();
  await page.getByLabel("Nome", { exact: true }).fill("Empresa E2E");
  await page.getByLabel("E-mail", { exact: true }).fill("orcamento.e2e@exemplo.com");
  await page.getByLabel("WhatsApp / telefone").fill("11988887777");
  await page.getByRole("button", { name: "Revisar pedido" }).click();
  await page.getByRole("button", { name: /Enviar pedido de orçamento/ }).click();
  await expect(page.getByRole("heading", { name: "Recebemos seu pedido de orçamento." })).toBeVisible();
  const numero = (await page.locator("[data-quote-number]").getAttribute("data-quote-number")) ?? "";
  expect(numero).toBeTruthy();
  // SEC-01/01B: número + e-mail na URL não abrem nada (código no e-mail — jornada completa em orcamento-acesso.spec.ts)
  await page.goto(`/orcamento?numero=${numero}&email=orcamento.e2e@exemplo.com`);
  await expect(page.getByRole("heading", { name: `Orçamento #${numero}` })).toHaveCount(0);
  await expect(page.getByText("Módulo P3.9 outdoor — 20 peças")).toHaveCount(0);
  await expect(page.getByLabel("E-mail usado na solicitação")).toBeVisible();   // SEC-01B: só o e-mail, sem número
});

test.describe.serial("painel administrativo", () => {
  test("login e lista de pedidos mostra o pedido da loja", async ({ page }) => {
    await login(page, ADMIN);
    await page.goto("/admin/pedidos");
    await expect(page.getByText("cliente.e2e@exemplo.com").first()).toBeVisible();
    await page.getByRole("link", { name: /^#\d+$/ }).first().click();
    await expect(page.getByRole("heading", { name: /Pedido #\d+/ })).toBeVisible();
    await expect(page.getByRole("heading", { name: "Expedição" })).toBeVisible();
  });

  test("importação: prévia não grava nada; confirmação cria os pedidos; reimportar não duplica", async ({ page }) => {
    await login(page, ADMIN);
    // data SEMPRE no passado (dia de SP de agora − 36 h): o importador grava 12:00 desse dia — nunca uma venda no futuro.
    // Este teste cobre o IMPORTADOR; o período "Este ano" dos blocos 23C.1/23C.2 é garantido pelo alinhamento deles.
    const dia = pastImportDate(new Date());
    const csv = ["date,line,sku,qty,unitPrice,fee,shipping",
      `${dia},9100000000001,DH,1,197.5,35.55,12.00`,
      `${dia},9100000000002-A,DH,1,197.5,35.55,-0.99`,
      `${dia},9100000000002-B,RCV-NOVA-MRV208N,1,270,40,0`,
      `${dia},9100000000003,SKU-QUE-NAO-EXISTE,1,10,1,1`].join("\n");
    const enviar = async () => {
      await page.goto("/admin/importacao");
      await page.locator('input[type="file"]').setInputFiles({ name: "vendas-e2e.csv", mimeType: "text/csv", buffer: Buffer.from(csv) });
      await page.getByRole("button", { name: "Gerar prévia" }).click();
      await expect(page.getByText("Prévia do relatório de vendas. Nada foi gravado ainda.")).toBeVisible();
    };
    const cartao = (rotulo: string) => page.getByText(rotulo, { exact: true }).locator("..");   // os 4 números do topo da prévia
    await enviar();
    await expect(cartao("Prontas para entrar")).toContainText("2 vendas");
    await expect(cartao("Falta ligar o produto")).toContainText("1 venda");
    // código desconhecido aparece SEM ligação: nada é adivinhado, a pessoa é quem escolhe
    const desconhecido = page.getByRole("listitem").filter({ hasText: "SKU-QUE-NAO-EXISTE" });
    await expect(desconhecido.getByRole("button", { name: "Confirmar" })).toBeVisible();
    await expect(desconhecido.getByText("✓")).toHaveCount(0);
    // a prévia não grava: recalculada do banco, continua sem nenhuma venda "já importada"
    await page.reload();
    await expect(cartao("Prontas para entrar")).toContainText("2 vendas");
    await expect(cartao("Já importadas")).toContainText("0 vendas");
    await page.getByRole("button", { name: "Importar 2 vendas" }).click();
    // o pacote -A/-B entra UMA vez só, com os dois itens
    await expect(page.getByText("9100000000001", { exact: true })).toBeVisible();
    await expect(page.getByText("9100000000002", { exact: true })).toHaveCount(1);
    await expect(page.getByRole("row").filter({ hasText: "9100000000002" }).first()).toContainText("2 itens");
    await expect(page.getByText(/Nenhum alias cadastrado para este identificador/).first()).toBeVisible();   // L3: a tela mostra a frase, sem o código (NEEDS_REVIEW)

    await enviar();                                                                  // reenviar: não há o que criar, e a tela diz isso
    await expect(cartao("Prontas para entrar")).toContainText("0 vendas");
    await expect(cartao("Já importadas")).toContainText("2 vendas");
    await expect(page.getByRole("button", { name: "Importar 0 vendas" })).toBeDisabled();
  });

  test("RBAC: operador de estoque não abre financeiro, importação nem integrações por URL direta", async ({ page }) => {
    await login(page, ESTOQUE);
    for (const rota of ["/admin/financeiro", "/admin/importacao", "/admin/integracoes", "/admin/pedidos", "/admin/orcamentos", "/admin/frete"]) {
      await page.goto(rota);
      await expect(page, rota).toHaveURL(/\/admin\?sem-permissao=1/);
      await expect(page.getByText(/não tem acesso|não tem permissão/i)).toBeVisible();
    }
    await page.goto("/admin/estoque");
    await expect(page.getByRole("heading", { level: 1, name: "Estoque" })).toBeVisible();
    const menu = page.getByRole("navigation", { name: "Seções do painel" });
    for (const rota of ["/admin/financeiro", "/admin/importacao"]) await expect(page.locator(`a[href="${rota}"]`), rota).toHaveCount(0);   // nem no menu, nem em aba
    await expect(menu.getByText("Relatórios", { exact: true })).toHaveCount(0);
    await expect(menu.getByRole("link", { name: "Estoque" })).toBeVisible();
  });

  test("HUD: navegação agrupada, item ativo marcado, sidebar recolhe e trilha aparece", async ({ page }) => {
    await login(page, ADMIN);
    const menu = page.getByRole("navigation", { name: "Seções do painel" });
    for (const entrada of ENTRADAS_DO_MENU) {   // o menu em 11 entradas (PAINEL_MENU.md)
      await expect(menu.getByText(entrada, { exact: true })).toBeVisible();
    }
    // pelo ENDEREÇO da entrada: o nome acessível leva o contador ("Pedidos 3 pendente(s)")
    const pedidos = menu.locator('a[href="/admin/pedidos"]');
    await expect(pedidos).toHaveCount(1);
    await expect(pedidos).toContainText("Pedidos");
    await pedidos.click();
    await expect(page).toHaveURL(/\/admin\/pedidos/);
    await expect(pedidos).toHaveAttribute("aria-current", "page");
    await page.getByRole("link", { name: /^#\d+$/ }).first().click();
    await expect(page.getByRole("navigation", { name: "Trilha de navegação" })).toBeVisible();
    await page.getByRole("button", { name: "Recolher menu" }).click();
    await expect(page.getByRole("button", { name: "Expandir menu" })).toBeVisible();
  });

  test("HUD no celular: menu vira gaveta e a tabela não estoura a tela", async ({ browser }) => {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
    const page = await ctx.newPage();
    await login(page, ADMIN);
    await page.goto("/admin/pedidos");
    const menu = page.getByRole("navigation", { name: "Seções do painel" });
    await expect(menu).toBeHidden();                                   // sidebar não ocupa a tela
    await page.getByRole("button", { name: "Abrir menu" }).click();
    const gaveta = page.getByRole("dialog", { name: "Menu do painel" });
    await expect(gaveta).toBeVisible();
    await page.keyboard.press("Escape");                                // fecha pelo teclado
    await expect(gaveta).toBeHidden();
    const larguraPagina = await page.evaluate(() => document.documentElement.scrollWidth);
    expect(larguraPagina).toBeLessThanOrEqual(390 + 1);                 // nada estourando na horizontal
    await ctx.close();
  });

  for (const width of [390, 1366]) {
    test(`menu do painel a ${width}px: abas da entrada e busca "Ir para uma tela"`, async ({ browser }) => {
      const ctx = await browser.newContext({ viewport: { width, height: 844 } });
      const page = await ctx.newPage();
      await login(page, ADMIN);
      // abas: a tela escolhida é marcada e o endereço é o de sempre
      await page.goto("/admin/pedidos");
      const abas = page.getByRole("navigation", { name: "Telas de Pedidos" });
      await expect(abas.locator("a")).toHaveCount(3);
      await abas.locator('a[href="/admin/operacao"]').click();
      await expect(page.getByRole("heading", { level: 1, name: "Despachar hoje" })).toBeVisible();
      await expect(abas.locator('a[href="/admin/operacao"]')).toHaveAttribute("aria-current", "page");
      if (width < 640) expect((await abas.locator('a[href="/admin/pedidos"]').boundingBox())!.height).toBeGreaterThanOrEqual(44);
      // a entrada com mais abas quebra a linha em vez de estourar a tela
      await page.goto("/admin/financeiro");
      await expect(page.getByRole("navigation", { name: "Telas de Relatórios" }).locator("a")).toHaveCount(6);
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width + 1);
      // busca: sem acento, pelo nome antigo, e Enter abre o primeiro resultado
      if (width < 768) await page.getByRole("button", { name: "Abrir menu" }).click();
      const busca = page.getByRole("searchbox", { name: "Ir para uma tela" });
      await busca.fill("pos venda");
      await expect(page.getByRole("list", { name: "Telas encontradas" }).locator('a[href="/admin/pos-venda"]')).toBeVisible();
      await busca.press("Enter");
      await expect(page).toHaveURL(/\/admin\/pos-venda$/);
      await expect(page.getByRole("heading", { level: 1, name: "Cancelamentos e devoluções" })).toBeVisible();
      await expect(page.getByRole("dialog", { name: "Menu do painel" })).toHaveCount(0);   // no celular a gaveta fecha ao mudar de tela
      await ctx.close();
    });
  }

  test("abas e busca só mostram o que a pessoa pode abrir (Estoque)", async ({ page }) => {
    await login(page, ESTOQUE);
    await page.goto("/admin/produtos");
    const abas = page.getByRole("navigation", { name: "Telas de Produtos" });
    await expect(abas.locator('a[href="/admin/custos"]')).toBeVisible();
    await page.goto("/admin/promocoes");                                   // das 3 abas de Promoções ele só tem 1: não há faixa
    await expect(page.getByRole("navigation", { name: "Telas de Promoções" })).toHaveCount(0);
    for (const rota of ["/admin/cupons", "/admin/parceiros"]) await expect(page.locator(`a[href="${rota}"]`), rota).toHaveCount(0);
    const busca = page.getByRole("searchbox", { name: "Ir para uma tela" });
    for (const [palavra, rota] of [["cupom", "/admin/cupons"], ["lucro", "/admin/financeiro"], ["frete", "/admin/frete"]]) {
      await busca.fill(palavra!);
      await expect(page.locator(`a[href="${rota}"]`), palavra).toHaveCount(0);
    }
  });

  test("sem sessão, qualquer rota do painel manda para o login", async ({ page }) => {
    for (const rota of ["/admin", "/admin/pedidos", "/admin/financeiro"]) {
      await page.goto(rota);
      await expect(page).toHaveURL(/\/admin\/login/);
    }
  });
});

test("acessibilidade do painel: pular para o conteúdo, rótulos e situação com texto", async ({ page }) => {
  await login(page, ADMIN);
  await page.goto("/admin/pedidos");
  await page.keyboard.press("Tab");
  await expect(page.getByRole("link", { name: /Ir para o conteúdo/i })).toBeFocused();
  await expect(page.locator("main#conteudo")).toBeVisible();
  // situação exibida por texto em português: o enum cru pode existir em URL de filtro, nunca no texto visível
  const visivel = await page.locator("main#conteudo").innerText();
  for (const enumCru of ["awaiting_payment", "in_analysis", "draft", "preparing"]) expect(visivel, enumCru).not.toContain(enumCru);
  await expect(page.getByText("Aguardando pagamento").first()).toBeVisible();
  await page.goto("/admin/produtos");
  const produtos = await page.locator("main#conteudo").innerText();
  for (const enumCru of ["draft", "active", "archived", "simple", "bundle"]) expect(produtos, enumCru).not.toContain(enumCru);
});

test.describe.serial("23B — autonomia do administrador", () => {
  // PNG 1×1 válido: só para exercitar o envio real de foto pela interface
  const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==", "base64");

  test("rascunho → publicado só pela interface: checklist, preço, medidas, estoque e foto", async ({ page }) => {
    await login(page, ADMIN);
    await page.goto("/admin/produtos?q=PCB-P39");
    await page.getByRole("link", { name: /PCB\/módulo/i }).first().click();
    await expect(page.getByRole("heading", { name: "O que falta para publicar" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Publicar na loja" })).toBeDisabled();

    // Informações: tirar a marca de revisão
    await page.getByLabel(/Precisa de revisão/).uncheck();
    await page.getByRole("button", { name: "Salvar informações" }).click();
    await expect(page.getByText("Alterações salvas.")).toBeVisible();

    // Venda: preço da opção existente (mesmo service da tela de Preços)
    await page.getByRole("navigation", { name: "Seções do produto" }).getByRole("link", { name: "Venda" }).click();
    await page.getByLabel(/^Preço de /).first().fill("350,00");
    await fillStepUp(page);                                    // revisão do #69 (P-2): preço pede o código (se a confirmação venceu)
    await page.getByRole("button", { name: "Salvar" }).first().click();
    await expect(page.getByText(/Preço salvo/)).toBeVisible();

    // Frete e medidas: peso em gramas, medidas em cm (R-235)
    await page.getByRole("navigation", { name: "Seções do produto" }).getByRole("link", { name: "Frete e medidas" }).click();
    await page.getByLabel("Peso de 1 peça (g)").fill("500");
    await page.locator(`input[name="heightCm"]`).fill("5");
    await page.locator(`input[name="widthCm"]`).fill("20");
    await page.locator(`input[name="lengthCm"]`).fill("35");
    await page.getByRole("button", { name: "Salvar peça" }).click();
    await expect(page.getByText("Alterações salvas.")).toBeVisible();
    await expect(page.getByLabel("Peso de 1 peça (g)")).toHaveValue("500");

    // Estoque: entrada com motivo vira movimento no histórico
    await page.getByRole("navigation", { name: "Seções do produto" }).getByRole("link", { name: "Estoque" }).click();
    await page.getByLabel("Quantidade").fill("12");
    await page.getByLabel("Motivo").fill("compra do fornecedor");
    await page.getByRole("button", { name: "Registrar ajuste" }).click();
    await expect(page.getByText("Entrada registrada.")).toBeVisible();
    await expect(page.getByRole("cell", { name: /compra do fornecedor/ }).or(page.getByText("compra do fornecedor")).first()).toBeVisible();

    // Fotos: envio real pelo storage
    await page.getByRole("navigation", { name: "Seções do produto" }).getByRole("link", { name: "Fotos" }).click();
    await page.locator('input[type="file"][name="file"]').setInputFiles({ name: "pcb.png", mimeType: "image/png", buffer: PNG });
    await page.getByRole("button", { name: "Enviar foto", exact: true }).click();   // L4: 1 arquivo → "Enviar foto"
    await expect(page.getByText("1 foto enviada.")).toBeVisible();                   // L4: plural certo; Arquiteto 13: rota própria, uma por vez
    await expect(page.getByText("Principal", { exact: true })).toBeVisible();

    // tudo resolvido: publicar e conferir na loja
    await expect(page.getByRole("heading", { name: "Pronto para publicar" })).toBeVisible();
    await page.getByRole("button", { name: "Publicar na loja" }).click();
    await expect(page.getByRole("status").filter({ hasText: /Produto publicado: já aparece na loja/ })).toBeVisible();
    await expect(page.getByRole("heading", { name: "Produto publicado" })).toBeVisible();
    const loja = await page.request.get("/p/pcb-modulo-led-p3-9");
    expect(loja.status()).toBe(200);
    const html = await loja.text();
    expect(html).toMatch(/R\$\s350,00/);                                    // espaço não separável do formato BRL
    for (const k of INTERNOS) expect(html).not.toContain(k);
    expect(html).not.toMatch(/\[CONFIGURAR|\[CONFIRMAR/);                    // marcador de pendência nunca vai ao cliente
  });

  test("frete: testar CEP coberto e não coberto — sem cotação nunca vira grátis", async ({ page }) => {
    await login(page, ADMIN);
    await page.goto("/admin/frete");
    const PRODUTO = "Pixel/lâmpada LED P3.9 outdoor — 100 unidades";
    await page.getByLabel("CEP de destino").fill("04567-000");
    await page.getByLabel("Produto").selectOption({ label: PRODUTO });
    await page.getByLabel("Quantidade").fill("2");
    const resultado = page.locator('form [aria-live="polite"]');
    // só confere depois que O NOVO resultado chegou (o anterior fica na tela, desatualizado, até lá)
    const testar = async (cep: string) => {
      await page.getByRole("button", { name: "Testar frete" }).click();
      await expect(resultado.getByText(`Resultado para o CEP ${cep}`)).toBeVisible();
      await expect(resultado).toHaveAttribute("aria-busy", "false");
      await expect(page.getByRole("button", { name: "Testar frete" })).toBeEnabled();
    };
    await testar("04567-000");
    await expect(resultado.getByText("Envio padrão (teste)")).toBeVisible();
    await expect(resultado.getByText(/R\$\s25,00/)).toBeVisible();
    await page.getByLabel("CEP de destino").fill("69900-000");
    await testar("69900-000");
    // o formulário NÃO perde produto e quantidade entre um teste e outro
    await expect(page.getByLabel("Produto").locator("option:checked")).toHaveText(PRODUTO);
    await expect(page.getByLabel("Quantidade")).toHaveValue("2");
    await expect(resultado.getByText(/Não foi possível|Escolha um produto/)).toHaveCount(0);
    // CEP fora da tabela: a tabela não cota; sobra só a retirada (configurada no banco de teste), rotulada como tal
    await expect(resultado.getByText("Retirar na loja")).toBeVisible();
    await expect(resultado.getByText("Sem custo (cliente retira)")).toBeVisible();
    await expect(resultado.getByText("Envio padrão (teste)")).toHaveCount(0);
    await expect(resultado.getByText(/R\$\s25,00/)).toHaveCount(0);
    await expect(resultado.getByText(/Grátis/)).toHaveCount(0);              // ausência de cotação nunca vira "grátis"

    // sem produto e sem pacote: a mensagem certa, vinda do servidor
    await page.getByLabel("Produto").selectOption("");
    await page.getByRole("button", { name: "Testar frete" }).click();
    await expect(resultado.getByText("Escolha um produto ou informe peso e as três medidas do pacote.")).toBeVisible();
    await expect(resultado).toHaveAttribute("aria-busy", "false");
    // pacote manual: peso e medidas também sobrevivem a um novo teste só trocando o CEP
    await page.getByText("Ou informe o pacote manualmente").click();
    for (const [campo, v] of [["Peso (kg)", "0,5"], ["Altura (cm)", "10"], ["Largura (cm)", "10"], ["Comprimento (cm)", "10"]] as const) await page.getByLabel(campo).fill(v);
    await page.getByLabel("CEP de destino").fill("04567-000");
    await testar("04567-000");
    await expect(resultado.getByText("Envio padrão (teste)")).toBeVisible();
    await page.getByLabel("CEP de destino").fill("69900-000");
    await testar("69900-000");
    for (const [campo, v] of [["Peso (kg)", "0,5"], ["Altura (cm)", "10"], ["Largura (cm)", "10"], ["Comprimento (cm)", "10"]] as const) await expect(page.getByLabel(campo)).toHaveValue(v);
    await expect(resultado.getByText("Envio padrão (teste)")).toHaveCount(0);
    await expect(resultado.getByText("Retirar na loja")).toBeVisible();
  });

  test("dados da empresa: CNPJ inválido é explicado; dado salvo aparece no rodapé da loja", async ({ page }) => {
    await login(page, ADMIN);
    await page.goto("/admin/empresa");
    await page.getByLabel(/^CNPJ/).fill("11.111.111/1111-11");
    await fillStepUp(page);                                    // B1: dados da Empresa (e WhatsApp) pedem o código do aplicativo
    await page.getByRole("button", { name: "Salvar dados" }).click();
    await expect(page.getByText(/CNPJ inválido/)).toBeVisible();
    await page.getByLabel(/^CNPJ/).fill("");
    await page.getByLabel(/^Razão social/).fill("Razão Social de Teste E2E");
    await fillStepUp(page);
    await page.getByRole("button", { name: "Salvar dados" }).click();
    await expect(page.getByText(/Salvo: Razão social/)).toBeVisible();
    await page.goto("/");
    await expect(page.locator("footer")).toContainText("Razão Social de Teste E2E");
    await expect(page.locator("footer")).not.toContainText("CNPJ");       // não preenchido: não aparece
  });

  test("usuários: senha provisória aparece uma vez e funciona; desativar encerra o acesso", async ({ page, browser }) => {
    // V-54: ~10 s com o PC calmo, mas faz várias rodadas de argon2 (senha provisória, troca, login), o cadastro do 2FA e 3 contextos de
    // navegador — com os 2 runners do CI em E2E ao mesmo tempo passou de 60 s em 4 CIs (falso vermelho). `slow` triplica SÓ o tempo deste
    // teste; nenhuma asserção muda (o que ele prova continua inteiro)
    test.slow();
    await login(page, ADMIN);
    await page.goto("/admin/usuarios");
    const novo = page.getByRole("region").or(page.locator("form")).filter({ has: page.getByRole("button", { name: "Criar usuário" }) }).last();
    await novo.getByLabel("Nome completo").fill("Atendente E2E");
    await novo.getByLabel("E-mail (login)").fill("atendente.e2e@exemplo.com");
    await novo.getByLabel(/Atendimento/).check();
    await fillStepUp(page);                                    // B1: usuários e papéis pedem o código do aplicativo
    await novo.getByRole("button", { name: "Criar usuário" }).click();
    const codigo = page.locator("code").first();
    await expect(codigo).toBeVisible();
    const senha = (await codigo.textContent())!.trim();
    expect(senha).toHaveLength(16);
    expect(await page.content()).not.toMatch(/\$argon2/);
    await page.reload();
    await expect(page.getByText(senha)).toHaveCount(0);                    // só aparece uma vez

    const outro = await browser.newContext(); const p2 = await outro.newPage();
    // 1º acesso com senha provisória: vai direto para a troca obrigatória
    await p2.goto("/admin/login");
    await p2.getByLabel(/e-mail/i).fill("atendente.e2e@exemplo.com");
    await p2.getByLabel(/senha/i).fill(senha);
    await p2.getByRole("button", { name: /entrar/i }).click();
    await p2.waitForURL(/\/admin\/trocar-senha/);
    await expect(p2.getByRole("heading", { name: "Defina sua senha" })).toBeVisible();
    await expect(p2.getByRole("navigation", { name: "Seções do painel" })).toHaveCount(0);   // sem menu
    // tentar pular a troca por URL direta não funciona
    for (const rota of ["/admin/pedidos", "/admin", "/admin/usuarios"]) {
      await p2.goto(rota);
      await expect(p2, rota).toHaveURL(/\/admin\/trocar-senha/);
    }
    // nem forjando o cabeçalho interno de rota
    await p2.setExtraHTTPHeaders({ "x-admin-pathname": "/admin/trocar-senha" });
    await p2.goto("/admin/pedidos");
    await expect(p2).toHaveURL(/\/admin\/trocar-senha/);
    await p2.setExtraHTTPHeaders({});
    // senha fraca é recusada com explicação
    await p2.getByLabel(/Senha atual/).fill(senha);
    await p2.getByLabel(/^Nova senha/).fill("fraca");
    await p2.getByLabel("Confirme a nova senha").fill("fraca");
    await p2.locator("form").evaluate((f) => f.setAttribute("novalidate", ""));            // ignora a validação do navegador
    await p2.getByRole("button", { name: "Definir nova senha" }).click();
    await expect(p2.getByText(/pelo menos 14 caracteres/)).toBeVisible();
    // troca válida → sessão encerrada → entra com a nova senha
    const nova = "Atendente-E2E-Forte-2026!";
    await p2.getByLabel(/Senha atual/).fill(senha);
    await p2.getByLabel(/^Nova senha/).fill(nova);
    await p2.getByLabel("Confirme a nova senha").fill(nova);
    await p2.getByRole("button", { name: "Definir nova senha" }).click();
    await p2.waitForURL(/\/admin\/login\?senha=trocada/);
    await expect(p2.getByText("Senha definida. Entre com a nova senha.")).toBeVisible();
    // revisão do #69 (P-1): Atendimento tem ação crítica → com a senha nova, só a ativação obrigatória do 2FA; depois, o painel
    await p2.goto("/admin/login");
    await p2.getByLabel(/e-mail/i).fill("atendente.e2e@exemplo.com");
    await p2.getByLabel(/senha/i).fill(nova);
    await p2.getByRole("button", { name: /entrar/i }).click();
    await enrollMfaInUi(p2);
    await p2.goto("/admin/pedidos");
    await expect(p2.getByRole("heading", { level: 1, name: "Pedidos" })).toBeVisible();

    const sessaoAtendente = await outro.storageState();                    // o MESMO JWT, reaproveitado após a desativação

    const cartao = page.locator("div").filter({ hasText: "atendente.e2e@exemplo.com" }).filter({ has: page.getByText("Gerenciar acesso") }).last();
    await cartao.getByText("Gerenciar acesso").click();
    await fillStepUp(page);
    page.once("dialog", (d) => d.accept());
    await cartao.getByRole("button", { name: "Desativar" }).click();
    await expect(page.getByText(/desativado: o acesso foi encerrado/)).toBeVisible();
    const logAntes = serverLogSize();
    await p2.goto("/admin/pedidos");                                        // mesmo JWT, próxima requisição
    await expect(p2).toHaveURL(/\/admin\/login/);
    await outro.close();
    // /admin (Visão geral) não exige permissão no middleware: a PÁGINA também precisa tratar o usuário desativado
    // (layout e página renderizam em paralelo — antes a página lia `permissions` de null e o servidor registrava TypeError)
    const terceiro = await browser.newContext({ storageState: sessaoAtendente }); const p3 = await terceiro.newPage();
    await p3.goto("/admin");
    await expect(p3).toHaveURL(/\/admin\/login/);
    // o layout costuma vencer: encerra a sessão (Etapa 23B) → confirmação de saída com retorno ao login; senão, a página → login
    const destino = new URL(p3.url());
    expect(destino.pathname === "/admin/login" || (destino.pathname === "/api/auth/signout" && destino.searchParams.get("callbackUrl") === "/admin/login"),
      `destino inesperado: ${destino.pathname}${destino.search}`).toBe(true);
    await expect(p3.getByRole("heading", { name: "Visão geral" })).toHaveCount(0);              // nada do painel
    await expect(p3.getByRole("navigation", { name: "Seções do painel" })).toHaveCount(0);
    await terceiro.close();
    await semErroNoServidor(logAntes);
  });

  test("produto no celular: abas e formulários sem estouro horizontal", async ({ browser }) => {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
    const page = await ctx.newPage();
    await login(page, ADMIN);
    await page.goto("/admin/produtos?q=PCB-P39");
    await page.getByRole("link", { name: /PCB\/módulo/i }).first().click();
    for (const aba of ["venda", "estoque", "fotos", "medidas", "seo"]) {
      await page.goto(page.url().replace(/\?.*$/, "") + `?aba=${aba}`);
      const largura = await page.evaluate(() => document.documentElement.scrollWidth);
      expect(largura, aba).toBeLessThanOrEqual(391);
    }
    await ctx.close();
  });
});

test.describe.serial("23C.1 — visão geral e drill-down", () => {
  // vendas fictícias do ML dentro de "Este ano" e nunca no futuro (perto da virada do ano o alinhamento espera o ano novo)
  test.beforeAll(() => { test.setTimeout(YEAR_TURN_GUARD_MS + 60_000); const a = alignAnalyticsClock(); expect(a.count).toBe(2); expect(Date.parse(a.orderedAt)).toBeLessThanOrEqual(Date.now()); });
  test("card → detalhe: total do card = soma das linhas; pedido do detalhe abre", async ({ page }) => {
    await login(page, ADMIN);
    await page.goto("/admin?periodo=ano");
    const card = page.getByRole("link", { name: /^Faturamento/ });
    const valorCard = ((await card.locator("p").nth(1).textContent()) ?? "").trim();
    await card.click();
    await expect(page).toHaveURL(/\/admin\/indicadores\/faturamento\?periodo=ano/);
    await expect(page.getByRole("heading", { level: 1, name: "Faturamento" })).toBeVisible();
    const totalLinha = page.getByRole("row").filter({ hasText: /^Total/ }).or(page.locator("tr").filter({ hasText: "Total (" }));
    await expect(totalLinha.first()).toContainText(valorCard);
    await expect(page.getByText(/A soma das linhas não bate/)).toHaveCount(0);
    // no banco do E2E as vendas pagas são as importadas do Mercado Livre: aparecem identificadas, sem link próprio
    await expect(page.getByRole("table").getByText(/^ML 91000000000/).first()).toBeVisible();
    const linkSite = page.getByRole("table").getByRole("link", { name: /^#\d+$/ });
    if (await linkSite.count()) { await linkSite.first().click(); await expect(page.getByRole("heading", { name: /Pedido #\d+/ })).toBeVisible(); }
  });

  test("filtros no detalhe e navegação por teclado até um card", async ({ page }) => {
    await login(page, ADMIN);
    await page.goto("/admin/indicadores/pedidos?periodo=ano&canal=site");
    await expect(page.getByRole("link", { name: "Este ano" })).toHaveAttribute("aria-current", "page");
    await page.goto("/admin/indicadores/pedidos?periodo=personalizado&de=2020-01-01&ate=2026-12-31");
    await expect(page.getByText(/período máximo é de 366 dias/)).toBeVisible();     // entrada abusiva recusada com explicação
    await page.goto("/admin");
    const alvo = page.getByRole("region", { name: "Situação geral" }).getByRole("link", { name: /^Pedidos/ });
    for (let i = 0; i < 60 && !(await alvo.evaluate((el) => el === document.activeElement)); i++) await page.keyboard.press("Tab");
    await expect(alvo).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(page).toHaveURL(/\/admin\/indicadores\/pedidos/);
  });

  test("operação de hoje: pedido e item clicáveis; contexto do item sem endereço completo", async ({ page }) => {
    await login(page, ADMIN);
    await page.goto("/admin/operacao?filtro=todos");
    await expect(page.getByRole("heading", { level: 1, name: "Despachar hoje" })).toBeVisible();
    await expect(page.getByText("Próxima ação").first()).toBeVisible();
    await page.locator("main table a").first().click();
    await expect(page).toHaveURL(/\/admin\/pedidos\/[0-9a-f-]{36}\/itens\/[0-9a-f-]{36}/);
    await expect(page.getByRole("heading", { name: "Destino e envio" })).toBeVisible();
    await expect(page.locator("main")).not.toContainText("Rua de Teste");            // endereço completo só no pedido
  });

  test("sem acesso financeiro: sem cards de faturamento e detalhe bloqueado por URL", async ({ page }) => {
    await login(page, ESTOQUE);
    await page.goto("/admin");
    await expect(page.getByRole("link", { name: /^Faturamento/ })).toHaveCount(0);
    await page.goto("/admin/indicadores/lucro");
    await expect(page).toHaveURL(/\/admin\?sem-permissao=1/);
    await page.goto("/admin/operacao");
    await expect(page).toHaveURL(/\/admin\?sem-permissao=1/);
  });

  test("visão geral e operação no celular sem estouro horizontal", async ({ browser }) => {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
    const page = await ctx.newPage();
    await login(page, ADMIN);
    for (const rota of ["/admin?periodo=ano", "/admin/operacao?filtro=todos", "/admin/indicadores/faturamento?periodo=ano"]) {
      await page.goto(rota);
      expect(await page.evaluate(() => document.documentElement.scrollWidth), rota).toBeLessThanOrEqual(391);
    }
    await ctx.close();
  });
});

test.describe.serial("23C.2 — analytics, funil e canais", () => {
  // vendas fictícias do ML dentro de "Este ano" e nunca no futuro (perto da virada do ano o alinhamento espera o ano novo)
  test.beforeAll(() => { test.setTimeout(YEAR_TURN_GUARD_MS + 60_000); const a = alignAnalyticsClock(); expect(a.count).toBe(2); expect(Date.parse(a.orderedAt)).toBeLessThanOrEqual(Date.now()); });
  test("visita real ao produto cria sessão pseudônima (httpOnly); Sec-GPC não cria nada", async ({ browser }) => {
    const ctx = await browser.newContext();
    const p = await ctx.newPage();
    const beacon = p.waitForRequest((r) => r.url().endsWith("/api/analytics") && r.method() === "POST");
    await p.goto(PRODUTO);
    await beacon;
    await expect.poll(async () => (await ctx.cookies()).find((c) => c.name === "infinity_sid")?.httpOnly).toBe(true);
    await ctx.close();
    const gpc = await browser.newContext({ extraHTTPHeaders: { "Sec-GPC": "1" } });
    const g = await gpc.newPage();
    await g.goto(PRODUTO);
    await g.waitForTimeout(800);
    expect((await gpc.cookies()).find((c) => c.name === "infinity_sid")).toBeUndefined();
    await gpc.close();
  });

  test("navegador não fabrica compra: evento forjado é ignorado e o funil não muda", async ({ page, request }) => {
    await login(page, ADMIN);
    await page.goto("/admin/analytics?periodo=hoje");
    const comprou = page.getByRole("link", { name: /5\. Comprou/ });
    const antes = await comprou.innerText();
    const pid = (await (await request.get(PRODUTO)).text()).match(/"productId":"([0-9a-f-]{36})"/)?.[1] ?? "00000000-0000-4000-8000-000000000000";
    for (const type of ["purchase_completed", "payment_started", "add_to_cart"]) {
      const r = await request.post("/api/analytics", { data: { type, eventId: crypto.randomUUID(), productId: pid } });
      expect(r.status()).toBe(204);                                          // sempre 204: não revela nada
    }
    await page.reload();
    expect(await page.getByRole("link", { name: /5\. Comprou/ }).innerText()).toBe(antes);
  });

  test("visão geral → canal → detalhe; Mercado Livre sem métricas inventadas; etapa e comparação abrem", async ({ page }) => {
    await login(page, ADMIN);
    await page.goto("/admin?periodo=ano");
    const porCanal = page.getByRole("region", { name: "Por canal" });
    await porCanal.getByRole("link", { name: "Mercado Livre" }).click();
    await expect(page).toHaveURL(/\/admin\/canais\/mercado_livre/);
    await expect(page.getByRole("heading", { name: "Dados ainda não disponíveis nesta integração" })).toBeVisible();
    await expect(page.getByText("Visualizações dos anúncios")).toBeVisible();
    await expect(page.getByRole("heading", { name: "Funil de compra" })).toHaveCount(0);
    await page.goto("/admin/canais?periodo=ano");
    await expect(page.getByRole("cell", { name: "Total" })).toBeVisible();
    await page.goto("/admin/analytics?periodo=ano");
    await page.getByRole("link", { name: /1\. Visualizou produto/ }).click();
    await expect(page).toHaveURL(/\/admin\/analytics\/etapa\/view/);
    await expect(page.getByRole("heading", { name: "Por produto" })).toBeVisible();
    await page.goto("/admin/analytics/produtos?periodo=ano");
    await expect(page.getByRole("heading", { level: 1, name: "Comparar produtos" })).toBeVisible();
    const res = await page.request.get("/admin/analytics");
    expect(res.headers()["cache-control"]).toMatch(/private.*no-store/);
  });

  test("aba Desempenho do produto abre com funil, estoque e vendas", async ({ page }) => {
    await login(page, ADMIN);
    await page.goto("/admin/produtos?q=PIX-P39-OUT");
    await page.getByRole("link", { name: /Pixel\/lâmpada LED P3.9 outdoor/ }).first().click();
    await page.getByRole("navigation", { name: "Seções do produto" }).getByRole("link", { name: "Desempenho" }).click();
    await expect(page.getByRole("heading", { name: "Onde as sessões param" })).toBeVisible();
    await expect(page.getByText("Sessões que viram o produto")).toBeVisible();
    await expect(page.getByText("Estoque disponível")).toBeVisible();
  });

  test("RBAC e celular: estoque não abre analytics nem canais; páginas cabem na tela", async ({ page, browser }) => {
    await login(page, ESTOQUE);
    for (const rota of ["/admin/analytics", "/admin/analytics/produtos", "/admin/canais", "/admin/canais/site"]) {
      await page.goto(rota);
      await expect(page, rota).toHaveURL(/sem-permissao=1/);
    }
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
    const m = await ctx.newPage();
    await login(m, ADMIN);
    for (const rota of ["/admin/canais?periodo=ano", "/admin/analytics?periodo=ano", "/admin/canais/site?periodo=ano"]) {
      await m.goto(rota);
      expect(await m.evaluate(() => document.documentElement.scrollWidth), rota).toBeLessThanOrEqual(391);
    }
    await ctx.close();
  });
});

test("SEO com domínio provisório: robots bloqueia tudo e páginas privadas são noindex", async ({ page, request }) => {
  const robots = await (await request.get("/robots.txt")).text();
  expect(robots).toContain("Disallow: /");
  // loja FECHADA: as páginas públicas também saem noindex (antes, produto/categoria saíam `index` e furavam a porta)
  for (const rota of ["/carrinho", "/", "/c", PRODUTO, "/manutencao", "/institucional/contato"]) {
    await page.goto(rota);
    await expect(page.locator('meta[name="robots"]'), rota).toHaveAttribute("content", /noindex/);
  }
  const sitemap = await (await request.get("/sitemap.xml")).text();
  for (const privada of ["/admin", "/carrinho", "/checkout", "/meus-pedidos", "/orcamento"]) expect(sitemap).not.toContain(privada);
  // loja fechada: sitemap vazio (nem o catálogo vaza para quem tem o endereço)
  expect(sitemap).not.toContain(PRODUTO);
  expect(sitemap).not.toContain("<url>");
});
