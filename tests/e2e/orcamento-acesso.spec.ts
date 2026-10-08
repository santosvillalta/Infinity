import { execFileSync } from "node:child_process";
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { expect, test, type Browser, type Request } from "@playwright/test";

/**
 * SEC-01 — acompanhar orçamento no NAVEGADOR: número + e-mail não abrem nada (nem o link antigo com `?email=`); código no
 * e-mail (lido de storage/dev-outbox, EMAIL_TRANSPORT=outbox) → permissão em cookie httpOnly; aceitar/recusar só com essa
 * permissão; CSRF (outra origem) e replay sem cookie não mudam nada; clique duplo e duas abas não duplicam a resposta.
 * Cada contexto tem IP próprio (x-forwarded-for) para não dividir o limite por IP com as outras suítes (R-33).
 */
const OUTBOX = path.resolve("storage/dev-outbox");
const SUBJECT = "Seu código de acesso à Infinity";
const EMAIL = "orcamento.sec01@exemplo.com";
const ITEM = "Módulo P3.9 outdoor — 10 peças (SEC-01)";
async function codeFor(email: string, after: number): Promise<string> {
  for (let i = 0; i < 50; i++) {
    const files = (() => { try { return readdirSync(OUTBOX).filter((f) => f.endsWith(".json")).sort().reverse(); } catch { return []; } })();
    for (const f of files) {
      const m = JSON.parse(readFileSync(path.join(OUTBOX, f), "utf8")) as { to: string; subject: string; text: string; at: string };
      if (m.to === email && m.subject === SUBJECT && Date.parse(m.at) >= after && /orçamento/.test(m.text)) return /\b(\d{6})\b/.exec(m.text)![1]!;
    }
    await new Promise((r) => setTimeout(r, 200));
  }
  throw new Error(`nenhum código para ${email}`);
}
const fixture = (mode: "send" | "state", numero: string) => JSON.parse(execFileSync(process.execPath,
  [path.resolve("node_modules/tsx/dist/cli.mjs"), "--tsconfig", "tsconfig.json", "scripts/e2e/quote-access-fixture.ts", mode, numero],
  { env: process.env, encoding: "utf8" }).trim().split("\n").pop()!) as { status: string; accepted: number; rejected: number };
let n = 0;
const context = (browser: Browser) => browser.newContext({ extraHTTPHeaders: { "x-forwarded-for": `198.51.100.${200 + (n++ % 50)}` } });

test.describe("SEC-01 — acesso público a orçamento", () => {
  let numero = "";   // preenchido no início do teste

  test("número + e-mail (inclusive o link antigo ?email=) não abrem; código abre só neste navegador; CSRF, replay, clique duplo e duas abas", async ({ browser }) => {
    const ctx = await context(browser); const page = await ctx.newPage();
    await page.goto("/orcamento");
    await page.waitForLoadState("networkidle");   // fluxo guiado: clique só depois da hidratação
    await page.getByLabel("Produto ou peça").fill("Módulo P3.9 outdoor — 10 peças (SEC-01)");
    await page.getByLabel("Quantidade", { exact: true }).fill("10");
    await page.getByRole("button", { name: "Continuar" }).click();
    await page.getByLabel("Nome", { exact: true }).fill("Empresa SEC01");
    await page.getByLabel("E-mail", { exact: true }).fill(EMAIL);
    await page.getByLabel("WhatsApp / telefone").fill("11988887777");
    await page.getByRole("button", { name: "Revisar pedido" }).click();
    await page.getByRole("button", { name: /Enviar pedido de orçamento/ }).click();
    await expect(page.getByRole("heading", { name: "Recebemos seu pedido de orçamento." })).toBeVisible();
    numero = (await page.locator("[data-quote-number]").getAttribute("data-quote-number")) ?? "";
    expect(numero).toBeTruthy();
    expect(fixture("send", numero).status).toBe("sent");

    // SEC-01B: link antigo com número/e-mail na URL NÃO abre; a consulta pede SÓ o e-mail (sem número)
    await page.goto(`/orcamento?numero=${numero}&email=${EMAIL}`);
    await expect(page.getByRole("heading", { name: `Orçamento #${numero}` })).toHaveCount(0);
    await expect(page.getByText(ITEM)).toHaveCount(0);                       // nada do conteúdo do orçamento
    await expect(page.getByLabel("Número")).toHaveCount(0);
    await expect(page.getByRole("button", { name: /Aprovar|Aceitar/ })).toHaveCount(0);

    // e-mail sem orçamento → mesma tela neutra e nenhum código sai; e-mail certo → código → LISTA dos orçamentos
    const t0 = Date.now();
    await page.getByLabel("E-mail usado na solicitação").fill("outra.pessoa@exemplo.com");
    await page.getByRole("button", { name: "Receber código" }).click();
    await expect(page.getByText(/Se houver orçamentos para/)).toBeVisible();
    await page.getByRole("button", { name: "Usar outro e-mail" }).click();
    await page.getByLabel("E-mail usado na solicitação").fill(EMAIL);
    await page.getByRole("button", { name: "Receber código" }).click();
    await expect(page.getByText(/Se houver orçamentos para/)).toBeVisible();
    const code = await codeFor(EMAIL, t0);
    await page.getByLabel("Código de 6 dígitos").fill(code === "000000" ? "111111" : "000000");
    await page.getByRole("button", { name: "Ver meus orçamentos" }).click();
    await expect(page.getByText("Código inválido ou expirado.")).toBeVisible();
    await page.getByLabel("Código de 6 dígitos").fill(code);
    await page.getByRole("button", { name: "Ver meus orçamentos" }).click();
    // veio por ?numero=: depois do código, abre direto o orçamento (que o servidor autorizou)
    await expect(page.getByRole("heading", { name: `Orçamento #${numero}` })).toBeVisible();
    await expect(page.getByText(ITEM)).toBeVisible();
    expect(page.url()).not.toContain("email");
    expect(page.url()).not.toContain("@");
    const cookie = (await ctx.cookies()).find((c) => c.name === "infinity_orcamentos_sessao");
    expect(cookie).toMatchObject({ httpOnly: true, sameSite: "Lax", path: "/orcamento" });
    expect(cookie!.value).not.toContain("@");

    // código reutilizado em OUTRO navegador: não vale (uso único) e lá a lista não aparece
    const outro = await context(browser); const p2 = await outro.newPage();
    await p2.goto(`/orcamento?numero=${numero}`);
    await expect(p2.getByRole("heading", { name: `Orçamento #${numero}` })).toHaveCount(0);
    await p2.getByLabel("E-mail usado na solicitação").fill(EMAIL);
    await p2.getByRole("button", { name: "Receber código" }).click();
    await p2.getByLabel("Código de 6 dígitos").fill(code);
    await p2.getByRole("button", { name: "Ver meus orçamentos" }).click();
    await expect(p2.getByText("Código inválido ou expirado.")).toBeVisible();
    await expect(p2.getByRole("heading", { name: `Orçamento #${numero}` })).toHaveCount(0);
    await expect(p2.getByText(ITEM)).toHaveCount(0);
    await outro.close();

    // ---- aceitar/recusar. Captura o POST legítimo do botão (sem deixá-lo chegar ao servidor) para os ataques abaixo.
    let captured: Request | null = null;
    await page.route(/\/orcamento/, async (route) => {
      if (route.request().method() === "POST" && route.request().headers()["next-action"] && !captured) { captured = route.request(); await route.abort(); return; }
      await route.continue();
    });
    await page.getByRole("button", { name: "Aprovar orçamento" }).click();
    await expect.poll(() => captured).not.toBeNull();
    await page.unroute(/\/orcamento/);
    const req = captured!;
    const body = req.postDataBuffer()!;
    const headers = Object.fromEntries(Object.entries(req.headers()).filter(([k]) => ["next-action", "content-type", "accept", "next-router-state-tree"].includes(k)));
    const url = req.url();

    // CSRF: o mesmo POST (com o cookie do dono) vindo de outra origem, de origem do MESMO site (outra porta), SEM Origin,
    // com Origin "null" ou com X-Forwarded-Host forjado casando com a origem atacante (passa na checagem do Next, que
    // confia nesse header) — nada muda. O contrato comprovado: Origin presente e igual a NEXT_PUBLIC_SITE_URL.
    const site = new URL(url).origin;
    const sameSiteOtherOrigin = `${new URL(url).protocol}//${new URL(url).hostname}:${Number(new URL(url).port) + 1}`;
    const ataques: Record<string, string>[] = [
      { origin: "https://atacante.exemplo" },
      { origin: sameSiteOtherOrigin },
      {},                                                         // sem Origin (POST manual)
      { origin: "null" },
      { origin: "https://atacante.exemplo", "x-forwarded-host": "atacante.exemplo", "x-forwarded-proto": "https" },
    ];
    for (const extra of ataques) {
      const h = { ...headers, ...extra };
      await ctx.request.post(url, { headers: h, data: body, failOnStatusCode: false });
      expect(fixture("state", numero), JSON.stringify(extra)).toEqual({ status: "sent", accepted: 0, rejected: 0 });
    }
    expect(site).toBe(new URL(process.env.NEXT_PUBLIC_SITE_URL ?? site).origin);
    // replay SEM a permissão (outro navegador, mesma origem): não muda nada
    const semCookie = await context(browser);
    await semCookie.request.post(url, { headers: { ...headers, origin: new URL(url).origin }, data: body, failOnStatusCode: false });
    expect(fixture("state", numero)).toEqual({ status: "sent", accepted: 0, rejected: 0 });
    await semCookie.close();

    // duas abas no mesmo navegador: a 2ª fica com a tela antiga (ainda "aguardando")
    const aba2 = await ctx.newPage();
    await aba2.goto(`/orcamento?numero=${numero}`);
    await expect(aba2.getByRole("button", { name: "Recusar orçamento" })).toBeVisible();
    // clique duplo no aceitar (aba 1)
    await page.reload();
    await page.getByRole("button", { name: "Aprovar orçamento" }).dblclick();
    await expect(page.getByText(/Orçamento aprovado|Aprovado por você/).first()).toBeVisible();
    await expect.poll(() => fixture("state", numero)).toEqual({ status: "accepted", accepted: 1, rejected: 0 });
    // aba 2 tenta recusar o que já foi aceito → mensagem clara, nada muda
    // recusar exige confirmação; a 1ª etapa não envia nada
    await aba2.getByRole("button", { name: "Recusar orçamento" }).click();
    await expect(aba2.getByRole("heading", { name: `Recusar o orçamento #${numero}?` })).toBeFocused();
    expect(fixture("state", numero)).toEqual({ status: "accepted", accepted: 1, rejected: 0 });
    await aba2.getByRole("button", { name: "Sim, recusar orçamento" }).click();
    await expect(aba2.getByText(/não está aguardando sua resposta/)).toBeVisible();
    // conflito entre abas: a mensagem oferece ver a situação atual, que passa a mostrar o orçamento aprovado
    await aba2.getByRole("button", { name: "Ver situação atual" }).click();
    await expect(aba2.getByText("Aprovado por você").first()).toBeVisible();
    await expect(aba2.getByRole("button", { name: "Recusar orçamento" })).toHaveCount(0);
    expect(fixture("state", numero)).toEqual({ status: "accepted", accepted: 1, rejected: 0 });
    // refresh e replay legítimo (mesma origem, com cookie): idempotente, sem nova auditoria
    await page.reload();
    await expect(page.getByText("Aprovado por você").first()).toBeVisible();
    await expect(page.getByRole("button", { name: /Aprovar/ })).toHaveCount(0);
    await ctx.request.post(url, { headers: { ...headers, origin: new URL(url).origin }, data: body, failOnStatusCode: false });
    expect(fixture("state", numero)).toEqual({ status: "accepted", accepted: 1, rejected: 0 });
    await ctx.close();
  });
});
