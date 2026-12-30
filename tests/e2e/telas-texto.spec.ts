import { expect, test, type Page } from "@playwright/test";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { E2E_ACCOUNTS } from "../../scripts/e2e/accounts";

/**
 * FERRAMENTA de comparação de telas (Etapa 1 da marca; serve a todo passo que troca texto sem mudar a tela). NÃO roda sozinha:
 * só com `TELAS_SALVAR=<arquivo.json>` (tira a foto) ou `TELAS_COMPARAR=<arquivo.json>` (tira de novo e compara com a foto guardada).
 * Fluxo: no código de ANTES → `TELAS_SALVAR=antes.json`; troque o código; `TELAS_COMPARAR=antes.json` falha mostrando as linhas que diferem.
 * Hoje fotografa a conta do cliente de teste e o atendimento (computador e celular), com `/entrar` sem sessão. O painel do admin NÃO está aqui: duas fotos seguidas
 * do mesmo código diferem (contagens e horários mudam sozinhos), então não serve de prova; outro grupo só entra quando ficar estável.
 * Vale para servidor já no ar (`E2E_BASE_URL`) com o banco do E2E (dados inventados). A foto tem texto + soma do HTML; não guarda dado pessoal.
 * Texto = `body.innerText` por linha (a conta faz um aquecimento antes: abrir a lista e a conversa marca as respostas como lidas). HTML = sem scripts,
 * comentários do React, ids gerados, o `<next-route-announcer>` que o Next acrescenta depois de uma navegação e o conteúdo de `<svg>`/`<img>` (a foto do produto às vezes cai no desenho de reserva por corrida de carregamento).
 */
const SALVAR = process.env.TELAS_SALVAR, COMPARAR = process.env.TELAS_COMPARAR;
type Foto = Record<string, { text: string[]; html: string }>;

const limpaHtml = (h: string) => h.replace(/<!-- -->/g, "").replace(/<script[\s\S]*?<\/script>/g, "").replace(/<next-route-announcer[\s\S]*?<\/next-route-announcer>/g, "").replace(/<svg[\s\S]*?<\/svg>/g, "<svg/>").replace(/<img[^>]*>/g, "<img/>")
  .replace(/ nonce="[^"]*"/g, "").replace(/(id|for|aria-[a-z]+)="[:«»a-zA-Z0-9_-]*"/g, '$1="#"');
async function tira(page: Page, chave: string, foto: Foto) {
  await page.waitForLoadState("networkidle").catch(() => undefined);
  const text = (await page.evaluate(() => document.body.innerText)).split("\n").map((l) => l.trim()).filter(Boolean);
  const html = limpaHtml(await page.evaluate(() => document.body.innerHTML));
  if (process.env.TELAS_HTML_DIR) { mkdirSync(process.env.TELAS_HTML_DIR, { recursive: true }); writeFileSync(`${process.env.TELAS_HTML_DIR}/${chave.replace(/[^a-z0-9]+/gi, "_")}.html`, html.replace(/></g, ">\n<")); }
  foto[chave] = { text, html: createHash("sha256").update(html).digest("hex").slice(0, 16) };
}
async function primeiroLink(page: Page, base: string) {
  return page.evaluate((b) => Array.from(document.querySelectorAll("a")).map((a) => a.getAttribute("href") ?? "").find((h) => h.startsWith(b) && h.length > b.length && !h.includes("novo")) ?? null, base);
}

test.describe("fotografia das telas (ferramenta)", () => {
  test.skip(!SALVAR && !COMPARAR, "só roda com TELAS_SALVAR ou TELAS_COMPARAR");
  const foto: Foto = {};

  test.afterAll(() => {
    if (SALVAR) { writeFileSync(SALVAR, JSON.stringify(foto, null, 1)); return; }
    if (!COMPARAR || !existsSync(COMPARAR)) return;
    const antes = JSON.parse(readFileSync(COMPARAR, "utf8")) as Foto;
    const dif: string[] = [];
    for (const k of Object.keys(antes)) {
      const d = foto[k];
      if (!d) { if (!process.env.TELAS_PARCIAL) dif.push(`${k}: tela não fotografada agora`); continue; }
      const a = new Set(antes[k].text), b = new Set(d.text);
      for (const l of antes[k].text) if (!b.has(l)) dif.push(`${k}: sumiu «${l.slice(0, 100)}»`);
      for (const l of d.text) if (!a.has(l)) dif.push(`${k}: novo «${l.slice(0, 100)}»`);
      if (antes[k].text.join("\n") === d.text.join("\n") && antes[k].html !== d.html) dif.push(`${k}: texto igual, HTML diferente`);
    }
    console.info(`telas comparadas: ${Object.keys(antes).length}; diferenças: ${dif.length}`);
    if (dif.length) throw new Error(`as telas mudaram:\n${dif.join("\n")}`);
  });

  for (const [nome, viewport, mobile] of [["computador", { width: 1280, height: 900 }, false], ["celular", { width: 390, height: 844 }, true]] as const) {
  test(`conta do cliente e atendimento — ${nome}`, async ({ browser }) => {
    test.setTimeout(600_000);
    const ctx = await browser.newContext({ viewport, locale: "pt-BR", isMobile: mobile, hasTouch: mobile });
    const page = await ctx.newPage();
    await page.goto("/entrar", { timeout: 200_000 });
    await tira(page, `${nome}:/entrar (sem sessão)`, foto);
    await page.getByLabel("E-mail").fill("fabio.teste@exemplo.com");
    await page.getByLabel("Senha", { exact: true }).fill(E2E_ACCOUNTS["fabio.teste@exemplo.com"]);
    await page.getByRole("button", { name: "Entrar", exact: true }).click();
    await page.waitForURL(/\/minha-conta/, { timeout: 200_000 });
    // aquecimento: abrir a lista e a conversa marca as respostas como lidas — sem isso o indicador "(2 respostas novas)" some entre uma foto e outra
    await page.goto("/minha-conta/suporte", { timeout: 200_000 });
    const conversa = await primeiroLink(page, "/minha-conta/suporte/");
    if (conversa) await page.goto(conversa, { timeout: 200_000 });
    for (const p of ["/minha-conta", "/minha-conta/avaliacoes", "/minha-conta/perguntas", "/minha-conta/privacidade", "/minha-conta/suporte", "/minha-conta/suporte/novo"]) {
      await page.goto(p, { timeout: 200_000 }); await tira(page, `${nome}:${p}`, foto);
    }
    const href = conversa;
    expect(href, "o cliente de teste precisa ter uma conversa de atendimento (fixture prepare-stage26)").toBeTruthy();
    await page.goto(href!, { timeout: 200_000 }); await tira(page, `${nome}:/minha-conta/suporte/<primeira conversa>`, foto);
    await ctx.close();
  });
  }
});
