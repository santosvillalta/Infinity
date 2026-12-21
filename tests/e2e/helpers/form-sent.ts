import type { Page } from "@playwright/test";

/**
 * O que o navegador ENVIA numa server action (os campos do FormData), sem o prefixo do React, sem os campos internos (`$…`) e sem o código do
 * aplicativo. O Playwright não devolve o corpo multipart; por isso o registro é feito no `fetch` da página. Chame antes de abrir a página.
 */
export async function recordFormSent(page: Page) {
  await page.addInitScript(() => {
    const w = window as unknown as { __sent: [string, string][][] }; w.__sent = []; const real = window.fetch;
    window.fetch = (u, o) => { if (o?.body instanceof FormData) w.__sent.push([...o.body].map(([k, v]) => [k, typeof v === "string" ? v : v.name])); return real(u, o); };
  });
  const all = async () => (await page.evaluate(() => (window as unknown as { __sent?: [string, string][][] }).__sent ?? [])).map((list) => {
    const out: Record<string, string[]> = {};
    for (const [raw, v] of list) { const k = raw.replace(/^_?\d+_/, ""); if (/^[A-Za-z]/.test(k) && !/^ACTION|^stepUp/.test(k)) (out[k] ??= []).push(v); }
    return out;
  });
  return { all, count: async () => (await all()).length };
}
