import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { expect, test, type Browser, type Page } from "@playwright/test";
import { E2E_ACCOUNTS } from "../../scripts/e2e/accounts";

/**
 * 24B.2 — conta do cliente com senha (cenários do checkpoint). Requisitos do servidor alvo: banco `_test` com
 * scripts/e2e/prepare-db.ts + prepare-preview.ts + prepare-accounts.ts e EMAIL_TRANSPORT=outbox (os códigos de confirmação
 * e de redefinição são lidos de storage/dev-outbox — mesma máquina). Clientes fictícios: ana/bruno/carla.teste@exemplo.com,
 * com as senhas fictícias de scripts/e2e/accounts.ts.
 */
const OUTBOX = path.resolve("storage/dev-outbox");
/** Sem rolagem lateral E sem conteúdo cortado: nenhum elemento visível do <main> passa da borda (scrollWidth sozinho não pega corte). */
const noOverflow = async (page: Page) => expect(await page.evaluate((vw) => document.documentElement.scrollWidth <= vw
  && [...document.querySelectorAll("main *")].every((e) => {
    const r = e.getBoundingClientRect(); if (r.width === 0 || r.right <= vw + 1) return true;
    // dentro de faixa com rolagem lateral própria (abas da conta no celular) é intencional
    for (let a = e.parentElement; a; a = a.parentElement) if (["auto", "scroll"].includes(getComputedStyle(a).overflowX)) return true;
    return false;
  }), page.viewportSize()!.width)).toBe(true);   // viewport REAL: com isMobile o navegador reduz o zoom e innerWidth cresce junto

const SUBJECT = { lookup: "Seu código de acesso à Infinity", confirm: "Confirme seu e-mail na Infinity", reset: "Redefinição de senha na Infinity" };
/** Código do e-mail mais recente (daquele assunto) para o destinatário. A caixa também recebe "pedido recebido" etc. */
async function codeFor(email: string, after: number, subject = SUBJECT.lookup): Promise<string> {
  for (let i = 0; i < 50; i++) {
    const files = (() => { try { return readdirSync(OUTBOX).filter((f) => f.endsWith(".json")).sort().reverse(); } catch { return []; } })();
    for (const f of files) {
      const m = JSON.parse(readFileSync(path.join(OUTBOX, f), "utf8")) as { to: string; subject: string; text: string; at: string };
      if (m.to === email && m.subject === subject && Date.parse(m.at) >= after) return /\b(\d{6})\b/.exec(m.text)![1]!;
    }
    await new Promise((r) => setTimeout(r, 200));
  }
  throw new Error(`nenhum código para ${email}`);
}
async function login(page: Page, email: string, password: string, back = "") {
  await page.goto(`/entrar${back ? `?voltar=${back}` : ""}`);
  // espera a página hidratar: preenchido antes, o React zera os campos e o "Entrar" sai vazio (falha intermitente no CI do #103)
  await page.waitForLoadState("networkidle");
  await page.getByLabel("E-mail").fill(email);
  await page.getByLabel("Senha", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Entrar", exact: true }).click();
}
/** Sessões reaproveitadas na rodada (menos logins repetidos contra o limite real por IP+e-mail). */
const sessions = new Map<string, Awaited<ReturnType<import("@playwright/test").BrowserContext["storageState"]>>>();
async function asCustomer(browser: Browser, email: string, viewport = { width: 1280, height: 900 }, reuse = true) {
  const saved = reuse ? sessions.get(email) : undefined;
  const ctx = await browser.newContext({ viewport, locale: "pt-BR", ...(saved ? { storageState: saved } : {}) });
  const page = await ctx.newPage();
  if (saved) { await page.goto("/minha-conta"); if (!page.url().includes("/entrar")) return { ctx, page }; }
  await login(page, email, E2E_ACCOUNTS[email as keyof typeof E2E_ACCOUNTS]);
  await page.waitForURL(/\/minha-conta/);
  if (reuse) sessions.set(email, await ctx.storageState());
  return { ctx, page };
}
async function buyAsGuest(page: Page, email: string) {
  await page.goto("/p/pixel-led-p3-9-outdoor"); await page.waitForLoadState("networkidle");   // clique só depois da hidratação
  await page.getByRole("button", { name: /Adicionar ao carrinho/ }).first().click();
  await expect(page.getByText(/Adicionado ao carrinho/)).toBeVisible();
  await page.goto("/checkout");
  await expect(page.getByText("Entre na sua conta")).toBeVisible();                  // incentivo, sem obrigar
  await expect(page.getByText("Ou continue sem cadastro.")).toBeVisible();
  await page.getByLabel("Nome completo").fill("Visitante E2E"); await page.getByLabel("E-mail").fill(email); await page.getByLabel("Telefone / WhatsApp").fill("11999990000");
  await page.getByRole("button", { name: "Continuar" }).click();
  await page.getByLabel("CEP", { exact: true }).fill("04567000");
  await expect(page.getByRole("radio", { name: /Envio padrão \(teste\)/ })).toBeVisible();
  await page.getByRole("combobox", { name: "Rua / avenida" }).fill("Rua de Teste"); await page.keyboard.press("Escape");
  await page.getByLabel("Número").fill("100"); await page.getByLabel("Bairro").fill("Centro"); await page.getByLabel("Cidade").fill("São Paulo"); await page.getByLabel("Estado (UF)").fill("SP");
  await page.getByRole("radio", { name: /Envio padrão \(teste\)/ }).check();
  await page.getByRole("button", { name: "Continuar" }).click();
  await page.getByRole("button", { name: "Revisar pedido" }).click();
  await page.getByRole("button", { name: "Finalizar pedido" }).click();
  await page.waitForURL(/\/pedido\/[0-9a-f-]{36}/, { timeout: 20_000 });
  return /\d+/.exec((await page.getByRole("heading", { level: 1 }).textContent()) ?? "")![0];
}

test.describe("conta — desktop", () => {
  test.use({ viewport: { width: 1280, height: 900 } });

  test("A+B) visitante compra sem conta → confirmação explica o acompanhamento → cria conta depois e o pedido aparece MARCADO", async ({ page }) => {
    const email = `visitante.${Date.now()}@exemplo.com`;
    const numero = await buyAsGuest(page, email);
    await expect(page.getByText("Pedido confirmado.")).toBeVisible();
    await expect(page.getByText(/atualizações importantes deste pedido são enviadas para o e-mail/)).toBeVisible();
    await expect(page.getByText(/WhatsApp/)).toHaveCount(0);                             // sem integração: nada prometido
    await page.getByRole("link", { name: "Criar conta para os próximos pedidos" }).click();   // R-87 (revisão M-3)
    await page.waitForURL(/\/criar-conta/);
    const t0 = Date.now() - 1000;
    await page.getByLabel("Nome", { exact: true }).fill("Visitante E2E"); await page.getByLabel("E-mail").fill(email);
    await page.getByLabel("Senha", { exact: true }).fill("minha frase de teste e2e"); await page.getByLabel("Confirmar senha", { exact: true }).fill("minha frase de teste e2e");
    await page.getByRole("button", { name: "Criar conta" }).click();
    await page.waitForURL(/\/confirmar-email/);
    await page.getByLabel("Código de 6 dígitos").fill(await codeFor(email, t0, SUBJECT.confirm));
    await page.getByRole("button", { name: "Confirmar e entrar" }).click();
    await page.waitForURL(/\/minha-conta\/pedidos/);
    await expect(page.getByRole("heading", { name: `Pedido #${numero}` })).toBeVisible();   // vinculado após comprovar o e-mail
    // R-87: feito sem entrar na conta → aparece MARCADO (sem endereço nem ações; pagar/pós-venda pelo código de "Meus pedidos")
    const card = page.getByRole("article", { name: `Pedido #${numero}` });
    await expect(card.getByTestId("pedido-sem-conta")).toHaveText("Feito sem entrar na conta.");
  });

  test("consulta sem conta: número + e-mail → código → pedido (e-mail sozinho não abre)", async ({ page, browser }) => {
    const email = `consulta.${Date.now()}@exemplo.com`;
    const numero = await buyAsGuest(page, email);
    const ctx = await browser.newContext({ locale: "pt-BR" }); const p = await ctx.newPage();
    await p.goto("/meus-pedidos");
    await expect(p.getByRole("heading", { name: "Entre para acompanhar todos os seus pedidos" })).toBeVisible();
    await p.getByLabel("Nº do pedido").fill(numero); await p.getByLabel("E-mail usado na compra").fill(email);
    const t0 = Date.now() - 1000;
    await p.getByRole("button", { name: "Consultar" }).click();
    await expect(p.getByText(/Se o número e o e-mail corresponderem/)).toBeVisible();
    await p.getByLabel("Código de 6 dígitos").fill("000000"); await p.getByRole("button", { name: "Ver pedido" }).click();
    await expect(p.getByRole("alert").filter({ hasText: "Código inválido ou expirado." })).toBeVisible();
    await p.getByLabel("Código de 6 dígitos").fill(await codeFor(email, t0)); await p.getByRole("button", { name: "Ver pedido" }).click();
    await p.waitForURL(/\/pedido\//);
    await expect(p.getByRole("heading", { level: 1 })).toContainText(numero);
    await ctx.close();
  });

  test("C+D) cliente entra; conta sem pedidos mostra estado vazio útil", async ({ browser }) => {
    const { ctx, page } = await asCustomer(browser, "ana.teste@exemplo.com", undefined, false);   // este teste faz logout
    await expect(page.getByRole("heading", { name: "Olá, Ana" })).toBeVisible();
    await expect(page.getByText("Você ainda não fez nenhum pedido.")).toBeVisible();
    await expect(page.getByRole("link", { name: /Ver produtos/ })).toBeVisible();
    await page.getByRole("button", { name: /Minha conta/ }).click();
    await page.getByRole("button", { name: "Sair" }).first().click();
    await page.waitForURL((u) => u.pathname === "/");
    await page.goto("/minha-conta");
    await expect(page).toHaveURL(/\/entrar\?voltar=/);                                 // sessão encerrada de verdade
    await ctx.close();
  });

  test("E+F+H+I) vários pedidos em cards; detalhe com etapas, histórico real, itens, endereço e documentos", async ({ browser }) => {
    const { ctx, page } = await asCustomer(browser, "bruno.teste@exemplo.com");
    await expect(page.getByRole("heading", { name: "Pedidos em andamento" })).toBeVisible();
    await page.goto("/minha-conta/pedidos");
    const cards = page.getByRole("article");
    await expect(cards).toHaveCount(4);
    await expect(page.getByText("Pagamento pendente.")).toBeVisible();                   // ação destacada
    for (const s of ["Aguardando pagamento", "Em preparação", "Em transporte", "Entregue"]) await expect(cards.filter({ hasText: s }).first()).toBeVisible();
    await expect(page.getByText("2 pacotes × 500 unidades · 1.000 unidades")).toBeVisible();
    // entregue (com documento de fixture)
    await cards.filter({ hasText: "Entregue" }).getByRole("link", { name: /Ver detalhes/ }).click();
    await expect(page.getByRole("heading", { name: "Andamento" })).toBeVisible();
    await expect(page.getByText("Postado na transportadora")).toBeVisible();
    await expect(page.getByText("Ambiente de teste: documento fictício, sem valor fiscal.")).toBeVisible();
    const danfe = page.getByRole("link", { name: "Baixar DANFE (PDF)" });
    const res = await page.request.get((await danfe.getAttribute("href"))!);
    expect(res.status()).toBe(200); expect(res.headers()["content-type"]).toBe("application/pdf");
    expect(res.headers()["cache-control"]).toContain("no-store");
    // nenhuma chave interna de armazenamento / caminho físico vaza: nome de arquivo derivado do nº do pedido
    expect(res.headers()["content-disposition"]).toMatch(/^attachment; filename="pedido-\d+-danfe\.pdf"$/);
    expect(JSON.stringify(res.headers())).not.toMatch(/order-documents|storage\/|private-preview|private-test|[A-Za-z]:\\\\/);   // ("private" sozinho é do Cache-Control)
    const docHref = (await danfe.getAttribute("href"))!;
    // em preparação: sem documento, sem botão falso
    await page.goto("/minha-conta/pedidos");
    await cards.filter({ hasText: "Em preparação" }).getByRole("link", { name: /Ver detalhes/ }).click();
    await expect(page.getByText("Nenhuma nota fiscal disponível para este pedido até o momento.")).toBeVisible();
    await expect(page.getByRole("link", { name: /Baixar/ })).toHaveCount(0);
    await ctx.close();
    // G/H) outra conta com a URL do documento → 404
    const other = await asCustomer(browser, "ana.teste@exemplo.com");
    expect((await other.page.request.get(docHref)).status()).toBe(404);
    await other.ctx.close();
  });

  test("G) cliente não abre pedido de outro cliente (número, UUID) nem o painel", async ({ browser }) => {
    const carla = await asCustomer(browser, "carla.teste@exemplo.com");
    await carla.page.goto("/minha-conta/pedidos");
    const numero = /\d+/.exec((await carla.page.getByRole("heading", { level: 2 }).first().textContent())!)![0];
    await carla.page.getByRole("link", { name: /Ver detalhes|Ver e pagar/ }).first().click();   // ação principal do card (depende da situação)
    await carla.page.getByRole("link", { name: /Ver e pagar|Meus pedidos/ }).first().waitFor();
    await carla.ctx.close();
    const bruno = await asCustomer(browser, "bruno.teste@exemplo.com");
    await bruno.page.goto(`/minha-conta/pedidos/${numero}`);
    await expect(bruno.page.getByRole("heading", { name: "Não foi possível acessar este pedido." })).toBeVisible();
    await bruno.page.goto("/admin");
    await expect(bruno.page).toHaveURL(/\/admin\/login/);                                // conta de cliente não é sessão do painel
    await bruno.ctx.close();
  });
});

test.describe("conta — senha (cenários A–J da prévia)", () => {
  test.use({ viewport: { width: 1280, height: 900 } });

  test("criar conta → confirmar e-mail → entrar/errar senha → esqueci → redefinir → nova vale, antiga não → trocar logado → sair e entrar", async ({ browser }) => {
    const email = `senha.${Date.now()}@exemplo.com`;
    const S1 = "primeira frase de teste", S2 = "segunda frase de teste", S3 = "terceira frase de teste";
    const ctx = await browser.newContext({ locale: "pt-BR" }); const page = await ctx.newPage();
    // A) criar conta: sem botão de Google quebrado; senha fraca recusada no servidor
    await page.goto("/entrar");
    await expect(page.getByText(/Google/)).toHaveCount(0);
    await page.getByRole("link", { name: "Criar conta" }).click();
    await page.getByLabel("Nome", { exact: true }).fill("Teste de Senha"); await page.getByLabel("E-mail").fill(email);
    await page.getByLabel("Senha", { exact: true }).fill("1234567890"); await page.getByLabel("Confirmar senha", { exact: true }).fill("1234567890");
    await page.getByRole("button", { name: "Criar conta" }).click();
    await expect(page.locator("main").getByRole("alert")).toContainText("fácil de adivinhar");
    const t0 = Date.now() - 1000;
    await page.getByLabel("Senha", { exact: true }).fill(S1); await page.getByLabel("Confirmar senha", { exact: true }).fill(S1);
    await page.getByRole("button", { name: "Criar conta" }).click();
    await page.waitForURL(/\/confirmar-email/);
    // antes de confirmar, a conta não entra
    await page.goto("/minha-conta"); await expect(page).toHaveURL(/\/entrar/);
    // B) confirmar e-mail (código errado → neutro; certo → entra)
    await page.goto("/confirmar-email");
    await page.getByLabel("Código de 6 dígitos").fill("000000"); await page.getByRole("button", { name: "Confirmar e entrar" }).click();
    await expect(page.locator("main").getByRole("alert")).toContainText("Código inválido ou expirado.");
    await page.getByLabel("Código de 6 dígitos").fill(await codeFor(email, t0, SUBJECT.confirm));
    await page.getByRole("button", { name: "Confirmar e entrar" }).click();
    await page.waitForURL(/\/minha-conta$/);
    await expect(page.getByRole("heading", { name: "Olá, Teste" })).toBeVisible();
    const cookies = await ctx.cookies();
    expect(cookies.find((c) => c.name === "infinity_conta")).toMatchObject({ httpOnly: true, sameSite: "Lax" });
    expect(cookies.some((c) => c.name === "infinity_confirmacao")).toBe(false);          // vínculo de confirmação descartado
    await page.getByRole("navigation", { name: "Minha conta" }).getByRole("button", { name: "Sair" }).click();
    await page.waitForURL((u) => u.pathname === "/"); await page.waitForLoadState("networkidle");
    // D) errar senha: mensagem neutra, igual à de um e-mail que não existe
    await login(page, email, "senha errada de teste");
    await expect(page.locator("main").getByRole("alert")).toHaveText("E-mail ou senha inválidos.");
    await login(page, `ninguem.${Date.now()}@exemplo.com`, "senha errada de teste");
    await expect(page.locator("main").getByRole("alert")).toHaveText("E-mail ou senha inválidos.");
    // C) entrar com senha
    await login(page, email, S1); await page.waitForURL(/\/minha-conta/);
    const outroAparelho = await browser.newContext({ locale: "pt-BR" }); const p2 = await outroAparelho.newPage();
    await login(p2, email, S1); await p2.waitForURL(/\/minha-conta/);
    // I) alterar senha logado: exige a atual; mantém esta sessão e derruba a do outro aparelho
    await page.goto("/minha-conta/seguranca");
    await page.getByLabel("Senha atual", { exact: true }).fill("não é a atual mesmo"); await page.getByLabel("Nova senha", { exact: true }).fill(S2); await page.getByLabel("Confirmar nova senha", { exact: true }).fill(S2);
    await page.getByRole("button", { name: "Alterar senha" }).click();
    await expect(page.locator("main").getByRole("alert")).toHaveText("A senha atual não confere.");
    await page.getByLabel("Senha atual", { exact: true }).fill(S1);
    await page.getByRole("button", { name: "Alterar senha" }).click();
    await expect(page.getByText(/Senha alterada\./)).toBeVisible();
    await page.goto("/minha-conta"); await expect(page).toHaveURL(/\/minha-conta$/);   // esta sessão continua
    await p2.goto("/minha-conta"); await expect(p2).toHaveURL(/\/entrar/);              // a outra caiu
    await outroAparelho.close();
    // J) sair e entrar de novo com a senha nova
    await page.getByRole("navigation", { name: "Minha conta" }).getByRole("button", { name: "Sair" }).click();
    await page.waitForURL((u) => u.pathname === "/"); await page.waitForLoadState("networkidle");
    await login(page, email, S2); await page.waitForURL(/\/minha-conta/);
    // E+F) esqueci minha senha (em outro aparelho): resposta neutra → código → nova senha → sessões antigas caem
    const rec = await browser.newContext({ locale: "pt-BR" }); const r = await rec.newPage();
    await r.goto("/entrar"); await r.getByRole("link", { name: "Esqueci minha senha" }).click(); await r.waitForURL(/\/esqueci-minha-senha/);
    const t1 = Date.now() - 1000;
    await r.getByLabel("E-mail").fill(email); await r.getByRole("button", { name: "Enviar código" }).click();
    await expect(r.getByText(/Se houver uma conta com/)).toBeVisible();
    await r.getByLabel("Código de 6 dígitos").fill(await codeFor(email, t1, SUBJECT.reset));
    await r.getByLabel("Nova senha", { exact: true }).fill(S3); await r.getByLabel("Confirmar nova senha", { exact: true }).fill(S3);
    await r.getByRole("button", { name: "Redefinir senha" }).click();
    await expect(r.getByRole("heading", { name: "Senha redefinida" })).toBeVisible();
    await page.goto("/minha-conta"); await expect(page).toHaveURL(/\/entrar/);          // sessão de antes da redefinição caiu
    // H) senha antiga não entra; G) senha nova entra
    await login(r, email, S2); await expect(r.locator("main").getByRole("alert")).toHaveText("E-mail ou senha inválidos.");
    await login(r, email, S3); await r.waitForURL(/\/minha-conta/);
    await rec.close(); await ctx.close();
  });

  test("checkout: 'Entrar ou criar conta' leva ao login com senha e volta ao checkout; comprar sem conta continua", async ({ page }) => {
    await page.goto("/p/pixel-led-p3-9-outdoor"); await page.waitForLoadState("networkidle");
    await page.getByRole("button", { name: /Adicionar ao carrinho/ }).first().click(); await expect(page.getByText(/Adicionado ao carrinho/)).toBeVisible();
    await page.goto("/checkout");
    await expect(page.getByText("Ou continue sem cadastro.")).toBeVisible();
    await page.getByRole("link", { name: "Entrar ou criar conta" }).click();
    await expect(page).toHaveURL(/\/entrar\?voltar=%2Fcheckout|\/entrar\?voltar=\/checkout/);
    await expect(page.getByRole("link", { name: "Criar conta" })).toHaveAttribute("href", /\/criar-conta\?voltar=%2Fcheckout/);
    await page.getByLabel("E-mail").fill("carla.teste@exemplo.com"); await page.getByLabel("Senha", { exact: true }).fill(E2E_ACCOUNTS["carla.teste@exemplo.com"]);
    await page.getByRole("button", { name: "Entrar", exact: true }).click();
    await page.waitForURL(/\/checkout/);
    await expect(page.getByText(/Você está comprando com a sua conta/)).toBeVisible();
  });
});

test.describe("conta — sessão e CSRF (verificação final)", () => {
  test("cookie da conta: httpOnly, SameSite=Lax, path /, com validade; distinto do cookie do painel", async ({ browser }) => {
    const { ctx } = await asCustomer(browser, "carla.teste@exemplo.com");
    const cookies = await ctx.cookies();
    const conta = cookies.find((c) => c.name === "infinity_conta")!;
    expect(conta).toMatchObject({ httpOnly: true, sameSite: "Lax", path: "/" });
    expect(conta.expires).toBeGreaterThan(Date.now() / 1000 + 25 * 86_400);           // ~30 dias (Secure só em produção: NODE_ENV)
    expect(cookies.some((c) => /authjs|next-auth/.test(c.name))).toBe(false);        // nenhuma sessão do painel foi criada
    await ctx.close();
  });

  test("CSRF: a ação real 'remover endereço' com Origin de outro site é abortada; da mesma origem funciona", async ({ browser }) => {
    // Carla (o Bruno tem nº fixo de pedidos em outro teste). Compra logada cria um endereço salvo novo → teste repetível.
    const { ctx, page } = await asCustomer(browser, "carla.teste@exemplo.com");
    await page.goto("/p/pixel-led-p3-9-outdoor"); await page.waitForLoadState("networkidle");
    await page.getByRole("button", { name: /Adicionar ao carrinho/ }).first().click(); await expect(page.getByText(/Adicionado ao carrinho/)).toBeVisible();
    await page.goto("/checkout"); await page.getByRole("button", { name: "Continuar" }).click();
    await page.getByLabel("CEP", { exact: true }).fill("04567000"); await expect(page.getByRole("radio", { name: /Envio padrão \(teste\)/ })).toBeVisible();
    await page.getByRole("combobox", { name: "Rua / avenida" }).fill("Rua CSRF Teste"); await page.keyboard.press("Escape");
    await page.getByLabel("Número").fill(String(Date.now() % 100000)); await page.getByLabel("Bairro").fill("Centro"); await page.getByLabel("Cidade").fill("São Paulo"); await page.getByLabel("Estado (UF)").fill("SP");
    await page.getByRole("radio", { name: /Envio padrão \(teste\)/ }).check(); await page.getByRole("button", { name: "Continuar" }).click();
    await page.getByRole("button", { name: "Revisar pedido" }).click(); await page.getByRole("button", { name: "Finalizar pedido" }).click();
    await page.waitForURL(/\/pedido\//, { timeout: 20_000 });
    // R-96: comprado COM a conta → a página abre pela sessão; nenhuma permissão portadora que sobreviveria ao "Sair"
    expect((await ctx.cookies()).some((c) => c.name === "infinity_orders")).toBe(false);
    await expect(page.getByRole("heading", { level: 1 })).toContainText(/Pedido/);
    await page.goto("/minha-conta/dados");
    const form = page.locator("form").filter({ has: page.getByRole("button", { name: /Remover endereço/ }) }).first();
    const antes = await page.getByRole("button", { name: /Remover endereço/ }).count();
    expect(antes).toBeGreaterThan(0);
    // o formulário progressivo traz o id da Server Action e o id do endereço — é o que um atacante copiaria
    const fields = await form.evaluate((f) => Object.fromEntries([...new FormData(f as HTMLFormElement).entries()].map(([k, v]) => [k, String(v)])));
    const post = (origin: string) => page.request.post("/minha-conta/dados", { multipart: fields, headers: { Origin: origin }, maxRedirects: 0, failOnStatusCode: false });
    const forjado = await post("http://site-malicioso.example");
    expect(forjado.status()).toBeGreaterThanOrEqual(400);
    await page.reload();
    expect(await page.getByRole("button", { name: /Remover endereço/ }).count()).toBe(antes);   // nada removido
    // controle positivo: o MESMO formulário enviado pelo próprio navegador (Origin legítimo, como um usuário real)
    const legitimo = await form.evaluate(async (f) => (await fetch("/minha-conta/dados", { method: "POST", body: new FormData(f as HTMLFormElement), redirect: "manual" })).status);
    expect(legitimo).toBeLessThan(400);
    await page.reload();
    expect(await page.getByRole("button", { name: /Remover endereço/ }).count()).toBe(antes - 1);
    await ctx.close();
  });
});

test.describe("conta — celular", () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
  test("J) conta, lista e detalhe sem overflow em 390 e 320; ações tocáveis", async ({ browser }) => {
    const { ctx, page } = await asCustomer(browser, "bruno.teste@exemplo.com", { width: 390, height: 844 });
    for (const w of [390, 320]) {
      await page.setViewportSize({ width: w, height: 760 });
      for (const url of ["/minha-conta", "/minha-conta/pedidos", "/minha-conta/dados", "/minha-conta/seguranca"]) { await page.goto(url); await noOverflow(page); }
      await page.goto("/minha-conta/pedidos");
      const btn = page.getByRole("link", { name: /Ver detalhes|Ver e pagar/ }).first();
      expect((await btn.boundingBox())!.height).toBeGreaterThanOrEqual(44);
      await btn.click(); await noOverflow(page);
    }
    await ctx.close();
  });
  test("telas de entrar/criar conta/recuperar sem overflow em 390 e 320; campos e botões tocáveis", async ({ browser }) => {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, locale: "pt-BR" }); const page = await ctx.newPage();
    for (const w of [390, 320]) {
      await page.setViewportSize({ width: w, height: 760 });
      for (const url of ["/entrar", "/criar-conta", "/esqueci-minha-senha", "/redefinir-senha", "/confirmar-email"]) {
        await page.goto(url); await noOverflow(page);
        const b = page.locator("main form button[class*='st-btn'], main a.st-btn").first();
        expect((await b.boundingBox())!.height).toBeGreaterThanOrEqual(44);
      }
    }
    await page.goto("/entrar");
    const eye = page.getByRole("button", { name: "Mostrar senha" });
    expect((await eye.boundingBox())!.height).toBeGreaterThanOrEqual(40);
    await page.getByLabel("Senha", { exact: true }).fill("abc");
    await eye.tap();
    await expect(page.getByLabel("Senha", { exact: true })).toHaveAttribute("type", "text");
    await ctx.close();
  });
});
