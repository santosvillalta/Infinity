import { expect, type Cookie, type Page } from "@playwright/test";
import { E2E_TOTP } from "../../../scripts/e2e/accounts";
import { totpCode, totpStep } from "../../../src/modules/auth/totp";

/**
 * Login da EQUIPE no E2E (B1 — R-02): um ajudante só para todos os specs. Senha e, se a conta tem 2FA (o admin de teste tem —
 * `E2E_TOTP` em scripts/e2e/accounts.ts), o código do aplicativo calculado com o segredo de TESTE.
 *  - O servidor não aceita o mesmo código duas vezes (anti-repetição): o ajudante guarda o último passo usado por segredo e espera
 *    o próximo quando preciso.
 *  - Para não pagar essa espera a cada spec, a sessão da pessoa é REAPROVEITADA entre contextos (cookies do Auth.js e do aparelho);
 *    se ela tiver vencido ou sido encerrada no servidor (30 min parada, "Sair", troca de senha), o ajudante entra de novo.
 * Specs que testam o próprio login (senha provisória, desativação, R-125, 2FA) fazem os passos à mão.
 */
const lastStep = new Map<string, number>();
const sessions = new Map<string, Cookie[]>();
const KEEP = /authjs\.session-token|adm_device/;

/** Código novo (passo ainda não usado por este processo) do segredo de TESTE; espera o próximo passo se for preciso. */
export async function freshTotp(secret: string): Promise<string> {
  for (;;) {
    const now = Date.now(); const step = totpStep(now);
    if ((lastStep.get(secret) ?? -1) < step) { lastStep.set(secret, step); return totpCode(secret, now); }
    await new Promise((r) => setTimeout(r, (step + 1) * 30_000 - now + 250));
  }
}

export async function staffLogin(page: Page, who: { email: string; password: string }, opts: { timeout?: number; fresh?: boolean } = {}) {
  const timeout = opts.timeout ?? 120_000;
  const saved = sessions.get(who.email);
  if (saved && !opts.fresh) {
    await page.context().addCookies(saved);
    await page.goto("/admin", { timeout });
    if (!/\/admin\/login/.test(new URL(page.url()).pathname)) return;               // sessão ainda vale no servidor
    sessions.delete(who.email);
  }
  await page.goto("/admin/login", { timeout });
  await page.getByLabel(/e-mail/i).fill(who.email);
  await page.getByLabel(/senha/i).fill(who.password);
  await page.getByRole("button", { name: /entrar/i }).click();
  const secret = E2E_TOTP[who.email];
  if (secret) {
    await page.waitForURL(/\/admin\/login\/codigo/, { timeout });
    for (let tentativa = 0; tentativa < 3; tentativa++) {
      await page.getByLabel(/código de 6 dígitos/i).fill(await freshTotp(secret));
      await page.getByRole("button", { name: /confirmar e entrar/i }).click();
      const ok = await page.waitForURL(/\/admin(\?.*)?$/, { timeout: 15_000 }).then(() => true, () => false);
      if (ok) break;
      // o mesmo passo já tinha sido usado (ex.: o processo de teste reiniciou): espera o próximo e tenta de novo
      await expect(page.getByRole("alert").filter({ hasText: /já foi usado|incorreto/ })).toBeVisible({ timeout: 5_000 });   // (o Next também tem um role=alert: o anúncio de rota)
    }
  }
  await page.waitForURL(/\/admin(\?.*)?$/, { timeout });
  sessions.set(who.email, (await page.context().cookies()).filter((c) => KEEP.test(c.name)));
}

/**
 * Ação crítica (estorno, Empresa, usuários…): preenche o código do aplicativo em todo campo de reautenticação VISÍVEL. Sem campo
 * (confirmação recente na sessão), não faz nada — e não gasta um passo.
 */
export async function fillStepUp(page: Page, secret = E2E_TOTP["admin@infinity.local"]) {
  const fields = page.locator('input[name="stepUpCode"]:visible');
  const n = await fields.count();
  if (n === 0) return;
  const code = await freshTotp(secret);
  for (let i = 0; i < n; i++) await fields.nth(i).fill(code);
}
