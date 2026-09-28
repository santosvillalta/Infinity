import { defineConfig } from "@playwright/test";

/**
 * E2E contra o BUILD DE PRODUÇÃO (`next start`), com banco recriado por `scripts/e2e/reset.sh`.
 * Nenhum serviço externo real: sem credenciais de Mercado Pago/Melhor Envio/ML/Resend, o sistema
 * usa os caminhos "não configurado" — é exatamente o comportamento que queremos validar.
 * PW_CHROMIUM_PATH permite usar um Chromium local quando o download padrão do Playwright não é possível.
 */
export default defineConfig({
  testDir: "tests/e2e",
  timeout: 60_000,
  fullyParallel: false,
  workers: 1,
  retries: 0,
  reporter: [["list"]],
  use: {
    baseURL: process.env.E2E_BASE_URL ?? "http://localhost:3200",
    locale: "pt-BR",
    timezoneId: "America/Sao_Paulo",
    trace: "off",
    launchOptions: process.env.PW_CHROMIUM_PATH
      ? { executablePath: process.env.PW_CHROMIUM_PATH, args: (process.env.PW_CHROMIUM_ARGS ?? "").split(" ").filter(Boolean) }
      : {},
  },
  webServer: process.env.E2E_BASE_URL ? undefined : {
    command: "APP_ENV=e2e bash scripts/e2e/reset.sh && APP_ENV=e2e UPLOAD_DIR=./storage/uploads-e2e pnpm start -p 3200",
    url: "http://localhost:3200/api/health",
    timeout: 180_000,
    reuseExistingServer: false,
  },
});
