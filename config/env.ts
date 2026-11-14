/**
 * Configuração TÉCNICA validada na inicialização.
 * Regra: segredos e infraestrutura vivem aqui (via process.env);
 * configuração comercial/operacional vive na tabela `settings` (ver config/README.md).
 * Variáveis de integração são opcionais em dev: cada adapter verifica `isConfigured()`
 * e cai no provisório documentado (sandbox, console, tabela interna).
 */
import "dotenv/config"; // scripts (seed, importadores) rodam fora do Next → carregam .env aqui
import { z } from "zod";

const optional = z.string().trim().optional().transform((v) => (v === "" ? undefined : v));

export const envSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  DATABASE_URL: z.string().url().optional(),
  NEXT_PUBLIC_SITE_URL: z.string().url().default("http://localhost:3000"),
  AUTH_SECRET: optional,
  APP_ENCRYPTION_KEY: optional,
  MP_PUBLIC_KEY: optional,
  MP_ACCESS_TOKEN: optional,
  MP_WEBHOOK_SECRET: optional,
  ME_CLIENT_ID: optional,
  ME_CLIENT_SECRET: optional,
  /** Retirada expressa (RETIRADA_EXPRESSA_PLANO.md §3): segredo do código de 6 dígitos; ≥ 32 caracteres. Sem ele a função fica desligada. */
  PICKUP_CODE_SECRET: optional,
  ME_SANDBOX: z.enum(["true", "false"]).default("true").transform((v) => v === "true"),
  RESEND_API_KEY: optional,
  EMAIL_FROM: z.string().default("Infinity LED <no-reply@localhost>"),
  S3_ENDPOINT: optional,
  S3_BUCKET: optional,
  S3_ACCESS_KEY: optional,
  S3_SECRET_KEY: optional,
  S3_PUBLIC_URL: optional,
  ML_CLIENT_ID: optional,
  ML_CLIENT_SECRET: optional,
  /**
   * Mercado Livre, Etapa 1 (docs/03-funcionalidades/MERCADO_LIVRE_INTEGRACAO.md §5.1, R-159): número da conta da LOJA no ML. Com ele,
   * "Conectar" só aceita essa conta; sem ele (só na 1ª conexão) aceita e avisa "conta esperada não definida". Não é segredo, mas vem
   * pelo `infinity-segredo`. Só dígitos; valor malformado = ausente (não derruba a loja; a prontidão avisa).
   */
  ML_EXPECTED_USER_ID: z.preprocess((v) => { const x = String(v ?? "").trim(); return /^\d{1,20}$/.test(x) ? x : undefined; }, z.string().optional()),
  /** "real" (Mercado Livre) ou "fixture" (conta e anúncios FICTÍCIOS de TESTE para E2E e capturas — recusado em produção; prontidão acusa). */
  ML_CHANNEL_MODE: z.preprocess((v) => (String(v ?? "").trim().toLowerCase() === "fixture" ? "fixture" : "real"), z.enum(["real", "fixture"])),
  /** IA para interpretar insights (23D.2): "none" (padrão) ou "anthropic". Chave só no servidor. */
  AI_PROVIDER: z.enum(["none", "anthropic"]).default("none"),
  AI_MODEL: optional,
  ANTHROPIC_API_KEY: optional,
  /** Diretório persistente das imagens quando não há S3/R2 (Etapa 22). Em container, monte um volume aqui. */
  UPLOAD_DIR: optional,
  /** 24A.4: anexos PRIVADOS de clientes (fora da rota pública /uploads). Padrão ./storage/private */
  PRIVATE_UPLOAD_DIR: optional,
  /** Busca de endereço no checkout: viacep (padrão) | none (desligada) | fixture (dados de teste; recusado em produção). */
  ADDRESS_LOOKUP_PROVIDER: z.enum(["viacep", "none", "fixture"]).default("viacep"),
  /** E-mail: auto (Resend se configurado, senão log) | outbox (arquivos em storage/dev-outbox; recusado em produção). */
  EMAIL_TRANSPORT: z.enum(["auto", "outbox"]).default("auto"),
  /**
   * Lembrete de pagamento (docs/04-pagamentos/LEMBRETE_PAGAMENTO.md): LIGADO por padrão (decisão do dono, 12/10/2026). A chave
   * só existe para desligar sem deploy (rollback): off/false/0 (qualquer caixa) desligam; qualquer outro valor mantém ligado.
   */
  PAYMENT_REMINDER_EMAIL: z.preprocess((v) => (["off", "false", "0"].includes(String(v ?? "").trim().toLowerCase()) ? "off" : "on"), z.enum(["on", "off"])),
  /**
   * Etapa 25 — adapters de TESTE (nunca integração real): "fixture" liga o provider logístico de teste (rastreio e
   * etiqueta reversa fictícios) / o gateway de pagamento de teste (estorno fictício). Ignorados e recusados em produção
   * (`isProductionRuntime`); o readiness acusa se estiverem ligados.
   */
  LOGISTICS_PROVIDER_MODE: z.enum(["real", "fixture"]).default("real"),
  PAYMENT_GATEWAY_MODE: z.enum(["real", "fixture"]).default("real"),
  /**
   * 26C.3 (R-12) — tempo máximo de cada chamada HTTP ao gateway de pagamento (ms). Estourou = chamada abortada e resultado
   * DESCONHECIDO (nunca "falhou"): o estorno fica reservado até a conciliação. Padrão 20 s; 3–60 s.
   */
  /**
   * Checkout Pro (hospedado pelo Mercado Pago) — DESLIGADO por padrão. Ligar exige também o ambiente e a conta ESPERADOS
   * abaixo, definidos pelo dono a partir do painel ANTES da operação; o que o gateway devolve (live_mode, collector_id,
   * /users/me) só CONFERE essa configuração, nunca a define. Ver docs/04-pagamentos/CHECKOUT_PRO.md.
   */
  CHECKOUT_PRO_ENABLED: z.enum(["true", "false"]).default("false").transform((v) => v === "true"),
  /**
   * Cobrança DIRETA pela API (Pix/boleto/cartão gerados no próprio site — R-37). DESLIGADA por padrão: decisão do dono
   * (10/10/2026) — todo pagamento é feito na página do Mercado Pago (Checkout Pro). Desligada, `payOrder` recusa NO SERVIDOR
   * e as telas não a oferecem; se o Checkout Pro também não estiver pronto, o pedido fica com pagamento indisponível — nunca
   * com um caminho alternativo de cobrança. Ligar só por decisão explícita (as suítes antigas da R-37 a ligam nos testes).
   */
  PAYMENT_DIRECT_CHARGE_ENABLED: z.enum(["true", "false"]).default("false").transform((v) => v === "true"),
  /** Ambiente em que esta instalação opera: homologation (contas de teste) ou production. Não é o `live_mode` do gateway. */
  MP_EXPECTED_ENVIRONMENT: z.preprocess((v) => (v === "" ? undefined : v), z.enum(["homologation", "production"]).optional()),
  /** Gateway do Checkout Pro: "real" (Mercado Pago) ou "fixture" (TESTE de E2E/prévia — recusado em produção; readiness acusa). */
  CHECKOUT_PRO_GATEWAY_MODE: z.enum(["real", "fixture"]).default("real"),
  /** Id numérico da conta vendedora esperada (o `id` de /users/me e o `collector_id` da preferência). Não é segredo. */
  MP_EXPECTED_ACCOUNT_ID: z.preprocess((v) => (v === "" ? undefined : v), z.string().trim().regex(/^\d{1,20}$/).optional()),
  PAYMENT_GATEWAY_TIMEOUT_MS: z.preprocess((v) => (v === "" ? undefined : v), z.coerce.number().int().min(3_000).max(60_000).default(20_000)),
  /**
   * 26C.1 (R-01) — de onde vem o IP do cliente. Header de encaminhamento só vale se a INFRAESTRUTURA garante quem o
   * escreveu. `none` (padrão seguro): nenhum header é confiável → IP indisponível (a proteção por conta continua).
   * `x-real-ip`: o proxy confiável SOBRESCREVE X-Real-IP com o endereço do par. `x-forwarded-for`: o proxy confiável
   * ACRESCENTA ao X-Forwarded-For e o IP é o valor a `TRUSTED_PROXY_HOPS` posições da DIREITA (nunca o primeiro).
   * Só é seguro se o processo Next não for acessível sem passar pelo proxy. Ver docs/08-historico/HANDOFF_26C.md.
   */
  CLIENT_IP_SOURCE: z.preprocess((v) => (v === "" ? undefined : v), z.enum(["none", "x-real-ip", "x-forwarded-for"]).default("none")),
  TRUSTED_PROXY_HOPS: z.preprocess((v) => (v === "" ? undefined : v), z.coerce.number().int().min(1).max(5).default(1)),
  /**
   * SEC-01 — interruptor da consulta PÚBLICA de orçamento (código por e-mail, ver/aceitar/recusar). `closed` fecha tudo
   * (inclusive pela conta) sem mexer no banco nem no painel: é o ROLLBACK seguro — nunca voltar para uma imagem anterior
   * ao SEC-01, que reabriria a consulta por número + e-mail. Ver docs/05-seguranca/SEC-01_ORCAMENTO_PUBLICO.md.
   */
  QUOTE_PUBLIC_ACCESS: z.preprocess((v) => (v === "" ? undefined : v), z.enum(["open", "closed"]).default("open")),
  /**
   * Abertura da loja aos buscadores (docs/03-funcionalidades/SEO.md). `off` (padrão) = a loja inteira sai com `noindex` e o
   * `robots.txt` bloqueia tudo, MESMO com domínio real: é a porta de segurança enquanto a loja está fechada. A abertura
   * (fase 3, IMPLANTACAO_SERVIDOR §10) liga com `on`; páginas privadas continuam `noindex` e fora do sitemap.
   */
  // qualquer valor que não seja exatamente "on" ou "off" (erro de digitação, "ON", "true") vale `off`: nunca derruba o app, nunca abre a loja
  SEARCH_INDEXING: z.enum(["on", "off"]).catch("off").default("off"),
  /**
   * "Entrar com o Google" na conta do cliente (docs/05-seguranca/LOGIN_GOOGLE.md). DESLIGADO por padrão: com `off`, ou sem
   * as credenciais, o botão não aparece e as rotas respondem 404 (é o rollback). Credenciais do dono, só no .env do servidor.
   */
  // revisão do PR #58 (BAIXA-4): on/true/1 (qualquer caixa) ligam; qualquer outro valor DESLIGA — um erro de digitação não derruba a loja
  CUSTOMER_GOOGLE_SIGNIN: z.preprocess((v) => (["on", "true", "1"].includes(String(v ?? "").trim().toLowerCase()) ? "on" : "off"), z.enum(["on", "off"])),
  GOOGLE_OAUTH_CLIENT_ID: optional,
  /** LGPD PR-L4 (M-3 da revisão do #102): limpeza por prazo — `off` | `ensaio` (PADRÃO: só conta) | `on` (apaga). Leitura em src/lib/privacy-retention-mode.ts */
  PRIVACY_RETENTION: z.preprocess((v) => { const x = String(v ?? "").trim().toLowerCase(); return x === "on" || x === "off" ? x : "ensaio"; }, z.enum(["off", "ensaio", "on"])),
  /**
   * LGPD D-12 (docs/05-seguranca/R-08_L4_GUARDA_E_REGISTRO.md §5): guardar IP + hora do login de cliente por 6 meses. DESLIGADO por
   * padrão — a política publicada promete avisar ANTES de começar: publique o parágrafo novo e só depois ligue. Mesma leitura do Google.
   */
  CUSTOMER_LOGIN_IP_LOG: z.preprocess((v) => (["on", "true", "1"].includes(String(v ?? "").trim().toLowerCase()) ? "on" : "off"), z.enum(["on", "off"])),
  GOOGLE_OAUTH_CLIENT_SECRET: optional,
  /** "real" (Google) ou "fixture" (identidade fictícia de TESTE para E2E e capturas — recusado em produção; readiness acusa). */
  GOOGLE_OAUTH_MODE: z.preprocess((v) => (String(v ?? "").trim().toLowerCase() === "fixture" ? "fixture" : "real"), z.enum(["real", "fixture"])),
  /** URL pública usada pelo Auth.js em produção (A6). */
  AUTH_URL: optional,
  /** Distingue produção real de execuções de teste/E2E que também usam NODE_ENV=production. */
  APP_ENV: optional,
  SEED_ADMIN_EMAIL: z.string().email().default("admin@infinity.local"),
  SEED_ADMIN_PASSWORD: optional,
});

export type Env = z.infer<typeof envSchema>;

/** Em produção, o que é obrigatório para o site funcionar com segurança. */
const productionRequired: (keyof Env)[] = ["DATABASE_URL", "AUTH_SECRET", "APP_ENCRYPTION_KEY"];

export function parseEnv(raw: NodeJS.ProcessEnv = process.env): Env {
  const env = envSchema.parse(raw);
  // Durante `next build` (NEXT_PHASE=phase-production-build) não há segredos: só exige em runtime.
  if (env.NODE_ENV === "production" && raw.NEXT_PHASE !== "phase-production-build") {
    const missing = productionRequired.filter((k) => !env[k]);
    if (missing.length) throw new Error(`Variáveis obrigatórias em produção ausentes: ${missing.join(", ")}`);
  }
  return env;
}

export const env: Env = parseEnv();
