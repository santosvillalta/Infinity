import path from "node:path";
import { defineConfig } from "@playwright/test";
import { config as loadEnv } from "dotenv";

/**
 * E2E contra o BUILD DE PRODUÇÃO (`next start`) com banco recriado do zero por `scripts/e2e/reset.sh` (fixture runner
 * único: guarda `_test` → prisma migrate deploy → seed → todas as fixtures). Herméticos: só adapters de TESTE
 * (logística/pagamento/endereço fictícios, e-mail em arquivo) e NENHUMA credencial de integração real — a config
 * recusa rodar se houver uma. Detalhes (arquitetura, suítes, artefatos): docs/08-historico/HANDOFF_26C.md §26C.2.
 *
 * Suítes (`E2E_SUITE`): `main` (tudo menos endereço) · `endereco` (checkout-endereco, servidor PRÓPRIO — o limite de
 * busca de CEP é por IP e, sem proxy, todos os navegadores de teste caem na mesma chave "local" (R-33): no mesmo
 * servidor ele esgotava a cota do `conta`) · `smoke` (jornadas críticas) · `all` (sem filtro, para uso manual).
 * `pnpm test:e2e` roda `main` e depois `endereco`, cada uma com banco e servidor novos (scripts/e2e/run.sh).
 * PW_CHROMIUM_PATH permite usar um Chromium local quando o download padrão do Playwright não é possível.
 */
loadEnv({ path: ".env.test" });                                  // não sobrescreve variáveis já definidas (CI)

const SUITE = (process.env.E2E_SUITE ?? "all") as "main" | "endereco" | "checkout-pro" | "smoke" | "all";
const PORT = Number(process.env.E2E_PORT ?? 3200);
const EXTERNAL = process.env.E2E_BASE_URL;                        // servidor já no ar (prévia manual): sem reset/start
const ARTIFACTS = process.env.E2E_ARTIFACTS_DIR ?? `e2e-artifacts/${SUITE}`;
// host CANÔNICO: redirecionamentos da aplicação vão para NEXT_PUBLIC_SITE_URL; se o navegador usar outro host
// (ex.: 127.0.0.1 × localhost) o cookie de sessão não acompanha e os testes falham por motivo falso
const BASE_URL = EXTERNAL ?? `http://localhost:${PORT}`;

// ---- falha cedo, com mensagem útil (nunca imprime a URL: tem senha)
if (!EXTERNAL) {
  const db = /\/([A-Za-z0-9_]+)(\?.*)?$/.exec(process.env.DATABASE_URL ?? "")?.[1] ?? "";
  if (!db.endsWith("_test")) throw new Error("E2E recusado: DATABASE_URL ausente ou não aponta para um banco `_test` (defina em .env.test ou no CI).");
}
const REAL_CREDENTIALS = ["MP_ACCESS_TOKEN", "MP_WEBHOOK_SECRET", "RESEND_API_KEY", "ME_CLIENT_SECRET", "ML_CLIENT_SECRET", "ANTHROPIC_API_KEY", "S3_ACCESS_KEY", "S3_SECRET_KEY"];
const present = REAL_CREDENTIALS.filter((k) => (process.env[k] ?? "").trim() !== "");
if (present.length) throw new Error(`E2E recusado: credencial de integração REAL no ambiente (${present.join(", ")}). O E2E é hermético.`);
// Infinity AI R1: além de `none`, só o provedor de TESTE `fixture` (determinístico, sem rede, recusado em produção).
if (!["none", "fixture"].includes(process.env.AI_PROVIDER ?? "none")) throw new Error("E2E recusado: AI_PROVIDER deve ser `none` ou `fixture` no E2E.");
if (!EXTERNAL && process.env.NEXT_PUBLIC_SITE_URL && new URL(process.env.NEXT_PUBLIC_SITE_URL).host !== new URL(BASE_URL).host)
  throw new Error(`E2E recusado: NEXT_PUBLIC_SITE_URL deve ser ${BASE_URL} (host do navegador de teste) — hosts diferentes perdem o cookie de sessão.`);

// adapters de TESTE — valem para o servidor (webServer) e para os specs que chamam fixtures (execFileSync herda o env)
const E2E_ENV: Record<string, string> = { APP_ENV: "e2e", LOGISTICS_PROVIDER_MODE: "fixture", PAYMENT_GATEWAY_MODE: "fixture", EMAIL_TRANSPORT: "outbox",
  ADDRESS_LOOKUP_PROVIDER: "fixture", UPLOAD_DIR: "./storage/uploads-e2e", AI_PROVIDER: "none",
  // as suítes `main`/`endereco` cobrem a cobrança DIRETA da R-37 (desligada por padrão — decisão do dono): ligada só aqui
  PAYMENT_DIRECT_CHARGE_ENABLED: "true" };
// suíte `checkout-pro`: servidor PRÓPRIO com o Checkout Pro LIGADO em homologação e o gateway de TESTE (arquivos por execução).
// As demais suítes rodam com ele DESLIGADO (padrão) — o checkout atual continua coberto como está.
// Configuração de PRODUÇÃO decidida pelo dono: só Checkout Pro — a cobrança direta fica DESLIGADA nesta suíte.
if (SUITE === "checkout-pro") Object.assign(E2E_ENV, { CHECKOUT_PRO_ENABLED: "true", MP_EXPECTED_ENVIRONMENT: "homologation", MP_EXPECTED_ACCOUNT_ID: "100200300",
  PAYMENT_DIRECT_CHARGE_ENABLED: "false",
  // o MESMO diretório no processo principal, nos workers (herdam o env) e no servidor: o 1º a carregar a config decide
  CHECKOUT_PRO_GATEWAY_MODE: "fixture", FIXTURE_CHECKOUT_PRO_DIR: process.env.FIXTURE_CHECKOUT_PRO_DIR ?? path.resolve(`${ARTIFACTS}/cp-fixture-${Date.now()}`) });
// Infinity AI: só nas suítes que têm os specs da IA (`main` e `all`) — simulador `fixture` (sem rede) e a execução
// confirmada ligada para provar o fluxo real no banco descartável. `endereco`, `checkout-pro` e `smoke` ficam como estão
// (IA desligada, o padrão de qualquer ambiente).
if (SUITE === "main" || SUITE === "all") Object.assign(E2E_ENV, { AI_PROVIDER: "fixture", AI_CHAT_ENABLED: "true", AI_PROPOSALS_ENABLED: "true", AI_ACTIONS_ENABLED: "true" });
Object.assign(process.env, E2E_ENV);

const ENDERECO = /checkout-endereco\.spec\.ts$/;
const CHECKOUT_PRO = /checkout-pro\.spec\.ts$/;
const SMOKE = [/fluxos-criticos\.spec\.ts$/, /conta\.spec\.ts$/, /produto\.spec\.ts$/, /catalogo\.spec\.ts$/];

export default defineConfig({
  testDir: "tests/e2e",
  ...(SUITE === "main" ? { testIgnore: [ENDERECO, CHECKOUT_PRO] } : SUITE === "endereco" ? { testMatch: ENDERECO } : SUITE === "checkout-pro" ? { testMatch: CHECKOUT_PRO }
    : SUITE === "smoke" ? { testMatch: SMOKE } : { testIgnore: CHECKOUT_PRO }),
  timeout: 60_000,
  fullyParallel: false,
  workers: 1,                                                    // banco mutável compartilhado: sem paralelismo (determinismo antes de velocidade)
  // SEM retries (inclusive no CI): numa jornada `describe.serial` a nova tentativa reexecuta passos que mudam o estado
  // (reimportar, republicar) e gera falhas secundárias enganosas; a evidência vem do trace da PRIMEIRA falha.
  retries: 0,
  forbidOnly: !!process.env.CI,
  outputDir: `${ARTIFACTS}/results`,
  reporter: [["list"], ["html", { outputFolder: `${ARTIFACTS}/report`, open: "never" }]],
  use: {
    baseURL: BASE_URL,
    locale: "pt-BR",
    timezoneId: "America/Sao_Paulo",
    trace: "retain-on-failure",                                  // trace = DOM, rede, console; guardado fora de test-results/
    screenshot: "only-on-failure",
    launchOptions: process.env.PW_CHROMIUM_PATH
      ? { executablePath: process.env.PW_CHROMIUM_PATH, args: (process.env.PW_CHROMIUM_ARGS ?? "").split(" ").filter(Boolean) }
      : {},
  },
  webServer: EXTERNAL ? undefined : {
    // banco novo + fixtures → build de produção; log do servidor vai para o artefato (sem credenciais de banco).
    // --keepAliveTimeout 600000 (> duração de uma suíte, ~4 min): o agente HTTP do Playwright (`page.request`) é keep-alive,
    // GLOBAL entre testes e sem timeout de ociosidade; com o padrão do Node (5 s + 1 s de folga) um socket reaproveitado
    // com ~6 s de ociosidade leva ECONNRESET (reproduzido: até 29/400 na janela; com 600 s, 0/1600) — HANDOFF_26C §26C.2.
    command: `mkdir -p ${ARTIFACTS} && bash scripts/e2e/reset.sh && pnpm start -p ${PORT} -H 127.0.0.1 --keepAliveTimeout 600000 2>&1 | sed -u -E 's#(postgres(ql)?://)[^@ ]+@#\\1***@#g' | tee ${ARTIFACTS}/server.log`,
    url: `http://127.0.0.1:${PORT}/api/health`,
    // reset + migrations + 9 fixtures + start (medido: ~1–2 min); 300 s de teto para runner lento
    timeout: 300_000,
    reuseExistingServer: false,
    env: E2E_ENV,
    stdout: "pipe",
    stderr: "pipe",
  },
});
