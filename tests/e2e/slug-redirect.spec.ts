import { execFileSync } from "node:child_process";
import path from "node:path";
import { expect, test } from "@playwright/test";

/**
 * RG-9 / R-184 (revisão do #187, M-4): a prova do STATUS HTTP. O endereço antigo de um produto responde 308 (redirecionamento permanente, que o Google
 * trata como 301) com `Location` no endereço atual e a query preservada; maiúsculas também; produto em rascunho e endereço inexistente seguem 404.
 * Sem seguir o redirecionamento (`maxRedirects: 0`): é o cabeçalho da resposta, não um redirecionamento feito por script.
 */
const fx = <T,>(arg: string) => JSON.parse(execFileSync(process.execPath, [path.resolve("node_modules/tsx/dist/cli.mjs"), "--tsconfig", "tsconfig.json", "scripts/e2e/prepare-slug-redirect.ts", arg],
  { env: process.env, encoding: "utf8" }).trim().split("\n").pop()!) as T;

test.describe.serial("endereço antigo de produto", () => {
  let ids: { oldSlug: string; newSlug: string; draftOldSlug: string };
  test.beforeAll(() => { ids = fx("--rename"); });
  test.afterAll(() => { fx("--restore"); });                                  // os outros specs usam o endereço original do produto

  test("o endereço antigo responde 308 para o atual, com a query preservada", async ({ request }) => {
    const r = await request.get(`/p/${ids.oldSlug}?pagina=2&perguntas=todas`, { maxRedirects: 0 });
    expect(r.status()).toBe(308);
    expect(r.headers()["location"]).toBe(`/p/${ids.newSlug}?pagina=2&perguntas=todas`);
  });
  test("em MAIÚSCULAS também; o endereço atual abre normalmente (200)", async ({ request }) => {
    const up = await request.get(`/p/${ids.oldSlug.toUpperCase()}`, { maxRedirects: 0 });
    expect(up.status()).toBe(308); expect(up.headers()["location"]).toBe(`/p/${ids.newSlug}`);
    expect((await request.get(`/p/${ids.newSlug}`, { maxRedirects: 0 })).status()).toBe(200);
  });
  test("produto em rascunho e endereço inexistente continuam 404 (o redirecionamento não revela nada)", async ({ request }) => {
    expect((await request.get(`/p/${ids.draftOldSlug}`, { maxRedirects: 0 })).status()).toBe(404);
    expect((await request.get(`/p/nao-existe-mesmo-xyz`, { maxRedirects: 0 })).status()).toBe(404);
  });
});
