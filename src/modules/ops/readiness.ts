/**
 * PRONTIDÃO PARA PRODUÇÃO — Etapa 22.
 * Verifica tudo que o código REALMENTE exige para receber pedidos reais e classifica cada item em
 * READY / WARNING / BLOCKED. Nunca devolve valor de segredo: só "presente/ausente/formato".
 * Uso: `pnpm ops:readiness` (CLI, código de saída 1 se houver BLOCKED).
 */
import { pickupExpressStatus, pickupPendingCount } from "@/modules/pickup-express";
import { unconfirmedRefundCount, refundAttentionCounts } from "@/modules/payments/refunds.service";
import { unconfirmedPaymentCount } from "@/modules/payments/payment-creation.service";
import { openPaymentExceptionCount } from "@/modules/payments/payment-exceptions.service";
import { checkoutSessionAttentionCounts, productionBlockers } from "@/modules/payments/checkout-sessions.service";
import { checkoutChargeAttentionCounts } from "@/modules/payments/checkout-charges.service";
import { listZeroedOffers } from "@/modules/pricing/pricing.service";
import { EXTERNAL_CONTRACTS } from "@config/checkout-pro";
import { requiresMfa } from "@/modules/auth/admin-security-rules";
import { readdirSync } from "node:fs";
import path from "node:path";
import { verify } from "@node-rs/argon2";
import { db } from "@/lib/db";
import { authSecretProblem, clientIpPolicyValid, encryptionKeyProblem, isProductionRuntime } from "@/lib/runtime-env";
import { backupOffsiteCheck, backupRestoreCheck, backupRetentionMaxCheck } from "@/modules/backup/config";
import { customerLoginIpLogOn } from "@/lib/customer-login-ip";
import { privacyRetentionMode } from "@/lib/privacy-retention-mode";
import { declarerProblem } from "@/lib/declarations";
import { productHasShippingData } from "@/modules/shipping/offer-package";
import { FISCAL_DECISION_DATE, FISCAL_DECLARE_HOW, fiscalRecordProblem } from "@/modules/fiscal/manual-invoice-declaration";

export type CheckStatus = "READY" | "WARNING" | "BLOCKED";
export type Check = { id: string; area: string; label: string; status: CheckStatus; detail: string; ref?: string;
  /** "comercial" = o administrador resolve pelo painel; "tecnica" = infraestrutura/provedor/segredo (Etapa 23B). */
  scope?: "comercial" | "tecnica"; action?: { label: string; href: string } };

/** Onde cada item se resolve. Itens técnicos não têm ação no painel — dependem de infraestrutura. */
const RESOLUCAO: Record<string, { scope: "comercial" | "tecnica"; action?: { label: string; href: string } }> = {
  DATABASE_URL: { scope: "tecnica" }, DATABASE_CONNECTION: { scope: "tecnica" }, DATABASE_TIMEZONE: { scope: "tecnica" }, MIGRATIONS: { scope: "tecnica" },
  AUTH_SECRET: { scope: "tecnica" }, AUTH_URL: { scope: "tecnica" }, APP_ENCRYPTION_KEY: { scope: "tecnica" }, SITE_URL: { scope: "tecnica" },
  DOMAIN_MATCH: { scope: "tecnica" }, MP_CREDENTIALS: { scope: "tecnica" }, MP_WEBHOOK_SECRET: { scope: "tecnica" }, MP_WEBHOOK_URL: { scope: "tecnica" },
  EMAIL: { scope: "tecnica" }, IMAGES_STORAGE: { scope: "tecnica" }, MERCADO_LIVRE: { scope: "tecnica", action: { label: "Ver integrações", href: "/admin/integracoes" } },
  SEED_PASSWORD_ENV: { scope: "tecnica" },
  OWNER_SALE_NOTICE: { scope: "comercial", action: { label: "Configurar em Empresa", href: "/admin/empresa" } },
  MELHOR_ENVIO: { scope: "tecnica", action: { label: "Configurar frete", href: "/admin/frete" } },
  ADMIN: { scope: "comercial", action: { label: "Usuários e acessos", href: "/admin/usuarios" } },
  ADMIN_MFA: { scope: "comercial", action: { label: "Usuários e acessos", href: "/admin/usuarios" } },
  CATALOG_READY: { scope: "comercial", action: { label: "Revisar produtos", href: "/admin/produtos?status=draft" } },
  CATALOG_PRICES: { scope: "comercial", action: { label: "Configurar preços", href: "/admin/precos?sem=1" } },
  CATALOG_STOCK: { scope: "comercial", action: { label: "Ajustar estoque", href: "/admin/estoque" } },
  CATALOG_IMAGES: { scope: "comercial", action: { label: "Revisar produtos", href: "/admin/produtos" } },
  CATALOG_DIMENSIONS: { scope: "comercial", action: { label: "Revisar medidas", href: "/admin/produtos" } },
  SHIPPING: { scope: "comercial", action: { label: "Configurar frete", href: "/admin/frete" } },
  UNQUOTED: { scope: "comercial", action: { label: "Configurar frete", href: "/admin/frete" } },
  LEGAL_COMPANY: { scope: "comercial", action: { label: "Preencher dados da empresa", href: "/admin/empresa" } },
  LEGAL_POLICIES: { scope: "comercial", action: { label: "Editar políticas", href: "/admin/politicas" } },
  CONTACT_EMAIL: { scope: "comercial", action: { label: "Preencher dados da empresa", href: "/admin/empresa" } },
  ALERTS_DESTINATION: { scope: "comercial", action: { label: "Definir o e-mail de avisos do dono", href: "/admin/empresa" } },
};
export type Readiness = { status: CheckStatus; checks: Check[]; generatedAt: string };

/** Senhas conhecidas de desenvolvimento/teste: nunca aceitáveis em produção. */
export const KNOWN_WEAK_PASSWORDS = ["dev-only-change-me", "e2e-estoque-123", "admin", "admin123", "123456", "12345678", "password", "senha", "senha123", "infinity", "changeme"];

type Env = Record<string, string | undefined>;
const present = (v?: string) => !!v && v.trim() !== "" && !v.includes("[CONFIGURAR");
const isPlaceholderUrl = (v?: string) => !v || /localhost|127\.0\.0\.1|\[CONFIGURAR|exemplo\.com|example\.com/.test(v);
const isHttps = (v?: string) => !!v && v.startsWith("https://");
const realSetting = (v: unknown) => typeof v === "string" ? v.trim() !== "" && !v.startsWith("[CONFIGURAR") : v !== null && v !== undefined;

async function getSettingRaw(key: string): Promise<unknown> {
  return (await db.setting.findUnique({ where: { key } }))?.value ?? null;
}

/**
 * R-84: identidade do runtime. Go-live só com build de produção (`NODE_ENV=production`) e `APP_ENV` vazio ou `production`:
 * `staging-demo`/`e2e`/`test`/`development` desligam as guardas de produção; `homologation` é o servidor de homologação (guardas
 * ligadas, mas com contas de teste); outro valor é desconhecido. Nenhum deles é go-live.
 */
export function runtimeCheck(env: Env): Check {
  const base = { id: "RUNTIME", area: "infra", label: "Ambiente de produção (NODE_ENV e APP_ENV)", ref: "R-84" };
  const appEnv = env.APP_ENV ?? "";
  if (env.NODE_ENV !== "production") return { ...base, status: "BLOCKED", detail: `NODE_ENV=${env.NODE_ENV || "(vazio)"} — não é o build de produção; as guardas de produção ficam desligadas` };
  if (appEnv === "" || appEnv === "production") return { ...base, status: "READY", detail: "NODE_ENV=production; APP_ENV vazio ou production" };
  const why = appEnv === "homologation" ? "servidor de HOMOLOGAÇÃO (contas de teste do Mercado Pago) — não é go-live"
    : ["staging-demo", "e2e", "test", "development"].includes(appEnv) ? "desliga as guardas de produção (demonstração/teste)"
    : "valor desconhecido — use vazio (ou production) no servidor de produção";
  return { ...base, status: "BLOCKED", detail: `APP_ENV=${JSON.stringify(appEnv.slice(0, 40))}: ${why}` };
}

/**
 * Data declarada no ambiente (AAAA-MM-DD) por quem fez a prova — mesmo modelo do `MP_HOMOLOGATED_AT`. Devolve o problema ou
 * null: ausente, inválida (formato ou dia inexistente) ou no futuro.
 */
function declaredDateProblem(v: string | undefined, now = Date.now()): string | null {
  if (!v || v.trim() === "") return "ausente";
  const t = Date.parse(`${v}T00:00:00Z`);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(v) || Number.isNaN(t) || new Date(t).toISOString().slice(0, 10) !== v) return "inválida (esperado AAAA-MM-DD)";
  if (v < "2026-01-01") return "anterior a 2026 (data implausível)";   // revisão do #67, B-2: 0000-01-01 e 1900-01-01 passavam
  if (t > now) return "no futuro";
  return null;
}

/**
 * R-83 (revisão do sistema inteiro, 10/10/2026): o portão de go-live não chega a PRONTO sem fiscal (R-39), backup com restore
 * provado (R-04) e alertas (R-23). FISCAL: declaração da nota emitida à mão (decisão do dono, 15/10 — `fiscalCheck`).
 * NÃO é portão sozinha (revisão do #88, S-10): aqui o FISCAL só olha o ambiente; ele só vale depois da conferência do REGISTRO
 * no `runReadiness` (`requireFiscalRecord`). Quem usar esta função fora dele tem de chamar a conferência também.
 */
export function launchGateChecks(env: Env): Check[] {
  const declared = (id: string, label: string, ref: string, key: string, what: string): Check => {
    const problem = declaredDateProblem(env[key]);
    return { id, area: "operação", label, ref, status: problem ? "BLOCKED" : "READY",
      detail: problem ? `${key} ${problem} — ${what}` : `declarado em ${env[key]} (${key})` };
  };
  return [
    fiscalCheck(env),
    // R-04 (backup fora do PC): destino fora do servidor + chave pública + prova de restauração de no máximo 92 dias — só a data
    // declarada não basta mais (docs/07-lancamento/R-04_BACKUP_FORA_DO_PC.md §2.4)
    backupRestoreCheck(env),
    declared("ALERTS", "Alertas de operação", "R-23", "ALERTS_CONFIGURED_AT",
      "defina a data (AAAA-MM-DD) só depois de configurar alertas de erro 5xx, checkout, webhook, refund.*, email.failed, jobs e um monitor externo do /api/health"),
  ];
}

/**
 * FISCAL (R-39) — decisão do dono (15/10/2026, "NF sim, é uma decisão minha" — decisão DELE, sem confirmação do Sebrae): a loja
 * lança com nota fiscal EMITIDA À MÃO, sob pedido do cliente e sempre que o comprador for CNPJ; a NF-e automática (Etapa 27) é
 * pós-lançamento. A trava aceita a DECLARAÇÃO disso no mesmo formato de BACKUP_RESTORE/ALERTS, com data e responsável
 * (docs/07-lancamento/NF_EMITIDA_A_MAO.md). Sem a declaração completa, continua BLOQUEADA. Endurecida (§7, revisão do #67): o
 * responsável é um nome de verdade (B-1), a data não é anterior à decisão (B-2) e, no `runReadiness`, a declaração só vale com o
 * REGISTRO do comando `pnpm ops:fiscal-declare` na auditoria (`requireFiscalRecord`).
 */
function fiscalCheck(env: Env): Check {
  const base = { id: "FISCAL", area: "fiscal", label: "Nota fiscal no lançamento (emitida à mão, sob pedido)", ref: "R-39" } as const;
  const how = `só com a decisão do dono (nota emitida à mão, sob pedido e sempre para comprador CNPJ): ${FISCAL_DECLARE_HOW} — ele registra a declaração e mostra FISCAL_MANUAL_INVOICE_DECLARED_AT e FISCAL_MANUAL_INVOICE_DECLARED_BY para o ambiente`;
  const at = env.FISCAL_MANUAL_INVOICE_DECLARED_AT;
  const dateProblem = declaredDateProblem(at) ?? (String(at) < FISCAL_DECISION_DATE ? `anterior à decisão do dono (${FISCAL_DECISION_DATE})` : null);
  const by = (env.FISCAL_MANUAL_INVOICE_DECLARED_BY ?? "").trim();
  const byProblem = declarerProblem(by);
  if (dateProblem) return { ...base, status: "BLOCKED", detail: `FISCAL_MANUAL_INVOICE_DECLARED_AT ${dateProblem} — ${how}` };
  if (byProblem) return { ...base, status: "BLOCKED", detail: `FISCAL_MANUAL_INVOICE_DECLARED_BY ${byProblem} — ${how}` };
  return { ...base, status: "READY",
    detail: `nota emitida à mão, sob pedido e sempre para comprador CNPJ — declarado em ${env.FISCAL_MANUAL_INVOICE_DECLARED_AT} por ${by}; NF-e automática (Etapa 27) é pós-lançamento; acompanhe o limite de faturamento do MEI` };
}

/**
 * NF_EMITIDA_A_MAO.md §7 (revisão do #67): a declaração do ambiente só vale se bater com o ÚLTIMO registro do comando
 * `pnpm ops:fiscal-declare` na auditoria (e não revogada; §8: confirmada num terminal). Sem banco, não dá para conferir → BLOQUEADO.
 * Exportada para o teste do "banco fora".
 */
export async function requireFiscalRecord(checks: Check[], env: Env, dbDown = false) {
  const i = checks.findIndex((c) => c.id === "FISCAL");
  if (i < 0 || checks[i]!.status !== "READY") return;
  const problem = dbDown ? "não deu para conferir o registro da declaração (banco fora do ar)" : await fiscalRecordProblem(env);
  if (problem) checks[i] = { ...checks[i]!, status: "BLOCKED", detail: `FISCAL_MANUAL_INVOICE_DECLARED_AT/BY: ${problem}` };
}

function envChecks(env: Env): Check[] {
  const c: Check[] = [];
  const add = (x: Check) => c.push(x);
  add(runtimeCheck(env));
  add({ id: "DATABASE_URL", area: "infra", label: "Banco de dados configurado", status: present(env.DATABASE_URL) ? "READY" : "BLOCKED", detail: present(env.DATABASE_URL) ? "definido" : "ausente" });
  // R-85: mesma regra da subida do servidor (`src/lib/runtime-env.ts`) — curto ou valor público (exemplo/desenvolvimento) bloqueia
  const secretProblem = authSecretProblem(env.AUTH_SECRET);
  add({ id: "AUTH_SECRET", area: "segurança", label: "Segredo de sessão (AUTH_SECRET)", status: secretProblem ? "BLOCKED" : "READY", detail: secretProblem ?? "definido (tamanho adequado)" });
  add({ id: "AUTH_URL", area: "segurança", label: "URL pública do login (AUTH_URL)", status: isPlaceholderUrl(env.AUTH_URL) ? "BLOCKED" : isHttps(env.AUTH_URL) ? "READY" : "BLOCKED", detail: isPlaceholderUrl(env.AUTH_URL) ? "ausente ou provisória" : isHttps(env.AUTH_URL) ? "HTTPS" : "não usa HTTPS", ref: "A6" });
  const keyProblem = encryptionKeyProblem(env.APP_ENCRYPTION_KEY);
  add({ id: "APP_ENCRYPTION_KEY", area: "segurança", label: "Chave de criptografia de tokens", status: keyProblem ? "BLOCKED" : "READY", detail: keyProblem ?? "definida (32 bytes)" });
  add({ id: "SITE_URL", area: "domínio", label: "Domínio público (NEXT_PUBLIC_SITE_URL)", status: isPlaceholderUrl(env.NEXT_PUBLIC_SITE_URL) ? "BLOCKED" : isHttps(env.NEXT_PUBLIC_SITE_URL) ? "READY" : "BLOCKED", detail: isPlaceholderUrl(env.NEXT_PUBLIC_SITE_URL) ? "provisório — site fica noindex e sem URL de webhook" : isHttps(env.NEXT_PUBLIC_SITE_URL) ? "HTTPS" : "não usa HTTPS", ref: "A6" });
  if (!isPlaceholderUrl(env.NEXT_PUBLIC_SITE_URL) && !isPlaceholderUrl(env.AUTH_URL) && new URL(env.NEXT_PUBLIC_SITE_URL!).host !== new URL(env.AUTH_URL!).host)
    add({ id: "DOMAIN_MATCH", area: "domínio", label: "AUTH_URL e domínio público coincidem", status: "WARNING", detail: "hosts diferentes — confirme se é intencional" });
  add(mpCredentialsCheck(env));
  add({ id: "MP_WEBHOOK_SECRET", area: "pagamento", label: "Segredo do webhook do Mercado Pago", status: present(env.MP_WEBHOOK_SECRET) ? "READY" : "BLOCKED", detail: present(env.MP_WEBHOOK_SECRET) ? "definido" : "ausente — nenhum webhook é aceito", ref: "A3/D1" });
  add({ id: "MP_WEBHOOK_URL", area: "pagamento", label: "URL pública do webhook", status: !isPlaceholderUrl(env.NEXT_PUBLIC_SITE_URL) && isHttps(env.NEXT_PUBLIC_SITE_URL) ? "READY" : "BLOCKED", detail: !isPlaceholderUrl(env.NEXT_PUBLIC_SITE_URL) && isHttps(env.NEXT_PUBLIC_SITE_URL) ? `${new URL(env.NEXT_PUBLIC_SITE_URL!).origin}/api/webhooks/mercadopago` : "depende do domínio (A6)", ref: "A6" });
  // 26C.3 (R-06): código de estorno/conciliação pronto NÃO é homologação. Só vira READY quando alguém registra, depois do
  // roteiro real (Pix, cartão, webhook, estorno parcial/total e conciliação com o Mercado Pago de produção), a data em MP_HOMOLOGATED_AT.
  const homolog = /^\d{4}-\d{2}-\d{2}$/.test(env.MP_HOMOLOGATED_AT ?? "") && !Number.isNaN(Date.parse(env.MP_HOMOLOGATED_AT!));
  add({ id: "PAYMENT_HOMOLOGATION", area: "pagamento", label: "Homologação real do Mercado Pago", status: homolog ? "READY" : "BLOCKED",
    detail: homolog ? `registrada em ${env.MP_HOMOLOGATED_AT}` : "não registrada — Pix, cartão, webhook, estorno e conciliação ainda não foram provados com o Mercado Pago real (R-06). Defina MP_HOMOLOGATED_AT (AAAA-MM-DD) só depois do roteiro", ref: "R-06" });
  const fromOk = present(env.EMAIL_FROM) && !/localhost|\[CONFIGURAR/.test(env.EMAIL_FROM ?? "");
  add({ id: "EMAIL", area: "e-mail", label: "E-mail transacional (Resend)", status: present(env.RESEND_API_KEY) && fromOk ? "READY" : "BLOCKED", detail: !present(env.RESEND_API_KEY) ? "RESEND_API_KEY ausente — clientes não recebem confirmação" : !fromOk ? "EMAIL_FROM ausente ou provisório" : "definido", ref: "A7" });
  const s3 = ["S3_ENDPOINT", "S3_BUCKET", "S3_ACCESS_KEY", "S3_SECRET_KEY", "S3_PUBLIC_URL"].every((k) => present(env[k]));
  add({ id: "IMAGES_STORAGE", area: "imagens", label: "Armazenamento de imagens", status: s3 || present(env.UPLOAD_DIR) ? "READY" : "WARNING", detail: s3 ? "S3/R2" : present(env.UPLOAD_DIR) ? "disco persistente (UPLOAD_DIR) — exige volume montado e instância única" : "UPLOAD_DIR não definido: usando ./storage/uploads — confirme que é um volume persistente" });
  add(melhorEnvioCheck(env));
  // Mercado Livre E1-a (MERCADO_LIVRE_INTEGRACAO.md §5.1): só LEITURA ⇒ READY sempre; o detalhe diz se a conta da loja está travada
  // (ML_EXPECTED_USER_ID). Com escrita ligada (Etapas 2/3, ainda não existem), conta esperada ausente/diferente passará a BLOCKED
  const mlCreds = present(env.ML_CLIENT_ID) && present(env.ML_CLIENT_SECRET); const mlExpected = /^\d{1,20}$/.test(String(env.ML_EXPECTED_USER_ID ?? "").trim());
  add({ id: "MERCADO_LIVRE", area: "integrações", label: "Integração Mercado Livre (leitura)", status: "READY", detail: !mlCreds ? "não configurada — importação por arquivo cobre (opcional)"
    : mlExpected ? "chave do app definida; conta da loja travada (ML_EXPECTED_USER_ID)" : "chave do app definida; conta da loja ainda NÃO travada — depois de conectar, defina ML_EXPECTED_USER_ID (guia §13.4)" });
  // Etapa 25: adapters de TESTE nunca podem estar ligados em produção (evento/etiqueta/estorno fictícios)
  const fixtures = [["LOGISTICS_PROVIDER_MODE", "fixture"], ["PAYMENT_GATEWAY_MODE", "fixture"], ["CHECKOUT_PRO_GATEWAY_MODE", "fixture"], ["ADDRESS_LOOKUP_PROVIDER", "fixture"], ["EMAIL_TRANSPORT", "outbox"], ["GOOGLE_OAUTH_MODE", "fixture"], ["ML_CHANNEL_MODE", "fixture"]]
    // r227 B-5: os modos que o app normaliza (trim + minúsculas — config/env.ts) são comparados do mesmo jeito aqui
    .filter(([k, v]) => (k === "ML_CHANNEL_MODE" || k === "GOOGLE_OAUTH_MODE" ? String(env[k] ?? "").trim().toLowerCase() : env[k]) === v).map(([k]) => k);
  add({ id: "TEST_ADAPTERS", area: "segurança", label: "Adapters de teste desligados", status: fixtures.length ? "BLOCKED" : "READY", detail: fixtures.length ? `ligados: ${fixtures.join(", ")} — só para prévia/E2E` : "nenhum adapter de teste" });
  // 26C.1 (R-01) + R-33: IP do cliente só de origem confiável; sem política, TODOS os limites por IP (painel e loja) ficam desligados
  const ipSource = env.CLIENT_IP_SOURCE || "none"; const hops = Number(env.TRUSTED_PROXY_HOPS || "1");
  const ipPolicyOk = clientIpPolicyValid(env);   // a mesma regra da subida do servidor (R-52)
  add({ id: "CLIENT_IP_SOURCE", area: "segurança", label: "Origem confiável do IP do cliente (proxy)", ref: "R-01",
    status: ipPolicyOk ? "WARNING" : "BLOCKED",
    detail: ipPolicyOk
      ? `${ipSource}${ipSource === "x-forwarded-for" ? ` (${hops} salto(s) confiável(is))` : ""} — confirme que o app só recebe conexões do proxy (origin sem acesso direto) e que o proxy sobrescreve/acrescenta o header`
      : ipSource === "none" ? "não configurada — o IP é tratado como desconhecido e os limites por IP do painel e da loja ficam desligados; defina CLIENT_IP_SOURCE conforme o proxy do deploy (docs/08-historico/HANDOFF_26C.md)" : "valor inválido em CLIENT_IP_SOURCE/TRUSTED_PROXY_HOPS" });
  add({ id: "TRACKING", area: "frete", label: "Rastreio automático e etiqueta reversa", status: "WARNING", detail: "integração real pendente: nenhum provider real rastreia/emite etiqueta (Melhor Envio exige etiqueta comprada pela plataforma) — rastreio segue como código informado" });
  if (present(env.SEED_ADMIN_PASSWORD)) add({ id: "SEED_PASSWORD_ENV", area: "segurança", label: "SEED_ADMIN_PASSWORD fora do ambiente de produção", status: "WARNING", detail: "remova a senha do ambiente depois do bootstrap do administrador" });
  return c;
}

/** Migrations: todas as pastas de prisma/migrations aplicadas (tabela do Prisma ou, em sandbox, a local). */
/** 26C.3: estorno com resultado não confirmado pelo gateway (dinheiro possivelmente devolvido; valor reservado). */
async function refundsCheck(): Promise<Check> {
  const n = await unconfirmedRefundCount();
  const { review, effectsPending, paymentEffectsPending, convergePending, refundedUnconfirmed, paymentEffectsHeld } = await refundAttentionCounts();
  const heldTotal = Object.values(paymentEffectsHeld).reduce((a, n) => a + n, 0);
  const HELD: Record<string, string> = { unproven_refund: "sem prova de devolução total", ambiguous_identity: "identidade do pagamento ambígua", status_changed: "status alterado durante os efeitos", order_blocked: "pedido em estado incompatível" };
  // R-38: revisão operacional (legado ambíguo, associação antiga por valor, conflito de id) e efeitos de estorno pendentes
  const extra = [review ? `${review} em revisão operacional (conferir no painel do Mercado Pago)` : "", effectsPending ? `${effectsPending} concluído(s) com efeitos pendentes (o job reconcile-refunds completa)` : "",
    // R-38 (4ª revisão): obrigação durável do pagamento estornado, estado atrás da saída confirmada e estornado sem saída que o cubra
    paymentEffectsPending ? `${paymentEffectsPending} pagamento(s) estornado(s)/contestado(s) com pedido/estoque por convergir (o job reconcile-refunds completa)` : "",
    convergePending ? `${convergePending} pagamento(s) com estorno confirmado ainda não refletido no status (o job reconcile-refunds converge)` : "",
    refundedUnconfirmed ? `${refundedUnconfirmed} pagamento(s) marcado(s) como estornado(s) pela regra anterior sem saída confirmada que cubra o total (revisão humana)` : "",
    // R-38 (5ª revisão): efeitos RETIDOS — pedido/estoque/cancelamento não aplicados até a causa ser resolvida
    heldTotal ? `${heldTotal} pagamento(s) estornado(s) com efeitos RETIDOS (${Object.entries(paymentEffectsHeld).map(([k, v]) => `${v} ${HELD[k] ?? k}`).join(", ")}) — nada é aplicado sem prova (revisão humana)` : ""].filter(Boolean).join("; ");
  const any = n + review + effectsPending + paymentEffectsPending + convergePending + refundedUnconfirmed + heldTotal;
  return { id: "REFUNDS_UNCONFIRMED", area: "pagamento", label: "Estornos com resultado confirmado", status: any ? "WARNING" : "READY",
    detail: any ? [n ? `${n} estorno(s) sem resultado confirmado pelo Mercado Pago — verifique em Pedidos (valor reservado; não repita o estorno)` : "", extra].filter(Boolean).join("; ") : "nenhum estorno pendente de confirmação" };
}
/** A-6: fuso EFETIVO da sessão da aplicação. Colunas `timestamp` sem fuso exigem UTC (`now()` do banco usa o fuso da sessão). */
async function databaseTimezoneCheck(): Promise<Check> {
  const [r] = await db.$queryRaw<{ tz: string }[]>`SELECT current_setting('TimeZone') AS tz`;
  const utc = ["UTC", "Etc/UTC", "UCT", "Etc/UCT", "Zulu", "Etc/Zulu", "GMT", "Etc/GMT"].includes(r.tz);
  return { id: "DATABASE_TIMEZONE", area: "infra", label: "Fuso da sessão do banco em UTC", status: utc ? "READY" : "BLOCKED",
    detail: utc ? r.tz : `${r.tz} — horários gravados pelo banco ficariam deslocados; remova o "options" de fuso da DATABASE_URL (a aplicação fixa UTC)` };
}
/**
 * Credenciais do Mercado Pago. A-7 (homologação local): o prefixo NÃO identifica conta de teste — contas de TESTE também usam
 * `APP_USR-`. `TEST-` continua bloqueando; instalação declarada de homologação (`MP_EXPECTED_ENVIRONMENT=homologation`) nunca
 * fica READY (aviso fora de produção, bloqueio em runtime de produção). Fora disso o detalhe lembra que a conta é conferida
 * pelo id (`MP_EXPECTED_ACCOUNT_ID`), nunca pelo prefixo. Só configuração: nada consulta o gateway.
 */
export function mpCredentialsCheck(env: Env): Check {
  const base = { id: "MP_CREDENTIALS", area: "pagamento", label: "Credenciais do Mercado Pago", ref: "A3/D1" };
  // a chave PÚBLICA só serve para o cartão digitado no próprio site (cobrança direta); no Checkout Pro só o Access Token
  const needsPublicKey = env.PAYMENT_DIRECT_CHARGE_ENABLED === "true";
  if (!present(env.MP_ACCESS_TOKEN) || (needsPublicKey && !present(env.MP_PUBLIC_KEY))) return { ...base, status: "BLOCKED", detail: "ausentes — sem pagamento online" };
  if ((env.MP_ACCESS_TOKEN ?? "").startsWith("TEST-")) return { ...base, status: "BLOCKED", detail: "credencial de TESTE em produção" };
  if (env.MP_EXPECTED_ENVIRONMENT === "homologation")
    return { ...base, status: isProductionRuntime(env) ? "BLOCKED" : "WARNING", detail: "credencial de conta de TESTE (MP_EXPECTED_ENVIRONMENT=homologation) — não serve para produção; o prefixo APP_USR- não distingue teste de produção" };
  return { ...base, status: "READY", detail: "definidas — o prefixo (APP_USR-) não distingue conta de teste: a conta é conferida pelo id (MP_EXPECTED_ACCOUNT_ID)" };
}
/**
 * Forma de pagamento (decisão do dono, 10/10/2026): só Checkout Pro. Cobrança direta ligada → BLOQUEADO em runtime de produção
 * (R-86), aviso fora dele; nenhuma forma online ligada → bloqueado (o site não vende). Só configuração: nada consulta o gateway.
 */
export function paymentPathCheck(env: Env): Check {
  const base = { id: "PAYMENT_PATH", area: "pagamento", label: "Forma de pagamento (só Checkout Pro)", ref: "R-06" };
  const direct = env.PAYMENT_DIRECT_CHARGE_ENABLED === "true";
  const checkoutPro = env.CHECKOUT_PRO_ENABLED === "true";
  if (direct) return { ...base, status: isProductionRuntime(env) ? "BLOCKED" : "WARNING", detail: "cobrança DIRETA ligada (PAYMENT_DIRECT_CHARGE_ENABLED=true) — decisão do dono (10/10/2026): pagamento só pela página do Mercado Pago" };
  if (!checkoutPro) return { ...base, status: "BLOCKED", detail: "nenhuma forma de pagamento online ligada — ligue o Checkout Pro (CHECKOUT_PRO_ENABLED + ambiente e conta esperados)" };
  return { ...base, status: "READY", detail: "só Checkout Pro (Pix e cartão na página do Mercado Pago); cobrança direta desligada" };
}
/**
 * Checkout Pro — configuração (sem consultar o gateway). Desligado = READY (padrão). Ligado exige ambiente/conta ESPERADOS;
 * `homologation` em runtime de produção é BLOQUEADO (credencial de teste com cliente real); `production` exige K1/K6
 * comprovados e valores observados homologados. Contratos pendentes aparecem no detalhe.
 */
export function checkoutProConfigCheck(env: Env): Check {
  const base = { id: "CHECKOUT_PRO", area: "pagamento", label: "Checkout Pro (Mercado Pago)", ref: "R-06" };
  const pending = Object.entries(EXTERNAL_CONTRACTS).filter(([, c]) => !c.proven).map(([k]) => k).join(", ");
  if (env.CHECKOUT_PRO_ENABLED !== "true") return { ...base, status: "READY", detail: `desligado (padrão) — contratos pendentes: ${pending}` };
  const expected = env.MP_EXPECTED_ENVIRONMENT; const account = env.MP_EXPECTED_ACCOUNT_ID;
  if (expected !== "homologation" && expected !== "production") return { ...base, status: "BLOCKED", detail: "ligado sem MP_EXPECTED_ENVIRONMENT (homologation|production) — nenhuma sessão é aberta" };
  if (!account || !/^\d{1,20}$/.test(account)) return { ...base, status: "BLOCKED", detail: "ligado sem MP_EXPECTED_ACCOUNT_ID (id numérico da conta vendedora) — nenhuma sessão é aberta" };
  if (expected === "homologation" && isProductionRuntime(env)) return { ...base, status: "BLOCKED", detail: "ambiente esperado = homologation em runtime de PRODUÇÃO (contas de teste com clientes reais)" };
  const blockers = productionBlockers(expected, undefined, undefined, env);
  if (blockers.length) return { ...base, status: "BLOCKED", detail: `produção bloqueada até comprovar: ${blockers.join(", ")} (docs/04-pagamentos/CHECKOUT_PRO.md §5)` };
  return { ...base, status: expected === "homologation" ? "WARNING" : "READY", detail: `ligado em ${expected} (conta ${account}) — contratos pendentes: ${pending}` };
}
/** Checkout Pro — sessões e cobranças que exigem atenção humana (sem efeito automático). */
async function checkoutProPendingCheck(): Promise<Check> {
  const s = await checkoutSessionAttentionCounts();
  const c = await checkoutChargeAttentionCounts();
  const parts = [s.unknown ? `${s.unknown} sessão(ões) com criação não confirmada (pode existir link pagável — não ofereça outro)` : "",
    s.envMismatch ? `${s.envMismatch} sessão(ões) com conta/ambiente divergente (link não entregue)` : "",
    s.termElapsed ? `${s.termElapsed} sessão(ões) com prazo vencido em pedido aguardando/cancelado (ainda podem receber pagamento — K2)` : "",
    c.held ? `${c.held} cobrança(s) RETIDA(S) sem efeito (identidade, conta, ambiente, moeda, valor ou meio divergente)${c.orphans ? `, ${c.orphans} sem sessão local` : ""}` : "",
    c.disputes ? `${c.disputes} cobrança(s) em disputa no Mercado Pago (expedição bloqueada)` : ""].filter(Boolean);
  return { id: "CHECKOUT_PRO_PENDING", area: "pagamento", label: "Checkout Pro sem pendências", status: parts.length ? "WARNING" : "READY",
    detail: parts.length ? `${parts.join("; ")} — confira em Pedidos (painel do pedido) e no painel do Mercado Pago` : "nenhuma sessão ou cobrança pendente" };
}
/** R-37: cobrança com resultado não confirmado (pode existir no gateway sem a resposta ter chegado). */
async function paymentsCheck(): Promise<Check> {
  const n = await unconfirmedPaymentCount();
  return { id: "PAYMENTS_UNCONFIRMED", area: "pagamento", label: "Cobranças com resultado confirmado", status: n ? "WARNING" : "READY",
    detail: n ? `${n} cobrança(s) sem resultado confirmado pelo Mercado Pago — verifique em Pedidos (não gere outra cobrança)` : "nenhuma cobrança pendente de confirmação" };
}
/** R-37: dinheiro recebido fora do fluxo normal (sem estoque, pedido cancelado, cobrança sem vínculo) ainda sem resolução. */
async function paymentExceptionsCheck(): Promise<Check> {
  const n = await openPaymentExceptionCount();
  return { id: "PAYMENT_EXCEPTIONS_OPEN", area: "pagamento", label: "Pagamentos recebidos que exigem ação", status: n ? "WARNING" : "READY",
    detail: n ? `${n} pagamento(s) recebido(s) sem estoque, em pedido cancelado ou sem vínculo — resolva em Pedidos (filtro “exigem ação”)` : "nenhuma exceção de pagamento aberta" };
}

async function migrationsCheck(): Promise<Check> {
  const dir = path.join(process.cwd(), "prisma", "migrations");
  const expected = readdirSync(dir, { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name).sort();
  const applied = new Set<string>();
  // `prisma migrate deploy` registra em _prisma_migrations; o script psql de sandbox, em _local_migrations
  const [t] = await db.$queryRaw<{ prisma: string | null; local: string | null }[]>`SELECT to_regclass('public._prisma_migrations')::text AS prisma, to_regclass('public._local_migrations')::text AS local`;
  if (t?.prisma) for (const r of await db.$queryRawUnsafe<{ name: string }[]>(`SELECT migration_name AS name FROM "_prisma_migrations" WHERE finished_at IS NOT NULL AND rolled_back_at IS NULL`)) applied.add(r.name);
  if (t?.local) for (const r of await db.$queryRawUnsafe<{ name: string }[]>(`SELECT name FROM "_local_migrations"`)) applied.add(r.name);
  const pending = expected.filter((m) => !applied.has(m));
  return { id: "MIGRATIONS", area: "banco", label: "Migrations aplicadas", status: pending.length ? "BLOCKED" : "READY", detail: pending.length ? `${pending.length} pendente(s): ${pending.join(", ")} — rode \`pnpm db:migrate\`` : `${expected.length} aplicada(s)` };
}

/** B1 (R-02): produção não sobe com administrador ativo sem a verificação em duas etapas (docs/05-seguranca/R-02_2FA_PAINEL.md §4.7). */
/**
 * Retirada expressa (RETIRADA_EXPRESSA_PLANO.md §3): chave ligada sem `PICKUP_CODE_SECRET` utilizável → BLOCKED (a função fica desligada sozinha —
 * `pickupExpressStatus` —, mas o dono precisa saber por que a opção não aparece). Desligada → READY.
 */
async function pickupExpressCheck(): Promise<Check> {
  const base = { id: "PICKUP_EXPRESS", area: "entrega", label: "Retirada expressa por app" };
  const [s, pending] = await Promise.all([pickupExpressStatus(), pickupPendingCount()]);
  // M-1 da revisão do #214: o código vem do segredo; trocá-lo com retirada paga em aberto muda esses códigos em silêncio
  const open = pending > 0 ? ` ${pending} ${pending === 1 ? "retirada paga pendente" : "retiradas pagas pendentes"}: não troque o PICKUP_CODE_SECRET agora.` : "";
  if (pending > 0 && !s.secretOk) return { ...base, status: "BLOCKED", detail: `sem PICKUP_CODE_SECRET (≥ 32 caracteres) no servidor e com${open.replace(": não troque o PICKUP_CODE_SECRET agora.", "")}: o cliente não vê o código e a peça não sai até o segredo original voltar` };
  if (!s.switchOn) return { ...base, status: "READY", detail: `desligada (padrão).${open}` };
  if (!s.secretOk) return { ...base, status: "BLOCKED", detail: "chave ligada sem PICKUP_CODE_SECRET (≥ 32 caracteres) no servidor — a opção fica desligada até o segredo existir" };
  return { ...base, status: "READY", detail: `ligada, com segredo do código.${open}` };
}

async function adminMfaCheck(): Promise<Check> {
  // revisão do #69 (P-1): toda pessoa ativa com permissão de ação crítica (a mesma regra da sessão), não só o Administrador
  const base = { id: "ADMIN_MFA", area: "segurança", label: "Verificação em duas etapas da equipe com ação crítica", ref: "R-02" } as const;
  const sem = await db.user.findMany({ where: { isActive: true, totpEnabledAt: null },
    select: { roles: { select: { role: { select: { permissions: { select: { permission: { select: { code: true } } } } } } } } } });
  const missing = sem.filter((u) => requiresMfa(u.roles.flatMap((r) => r.role.permissions.map((p) => p.permission.code)))).length;
  if (missing > 0) return { ...base, status: "BLOCKED", detail: `${missing} pessoa(s) da equipe com ação crítica sem verificação em duas etapas — cada uma ativa no primeiro acesso ao painel (QR code no celular)` };
  return { ...base, status: "READY", detail: "toda a equipe com ação crítica tem a verificação em duas etapas ativa" };
}

async function adminCheck(): Promise<Check> {
  const admins = await db.user.findMany({ where: { isActive: true, roles: { some: { role: { code: "admin" } } } }, select: { email: true, passwordHash: true } });
  if (admins.length === 0) return { id: "ADMIN", area: "segurança", label: "Administrador com senha forte", status: "BLOCKED", detail: "nenhum administrador ativo — rode o bootstrap (`pnpm db:seed` com SEED_ADMIN_PASSWORD forte)" };
  let weak = 0; let local = 0;
  for (const a of admins) {
    if (/\.local$|@exemplo\.|@example\./.test(a.email)) local += 1;
    for (const p of KNOWN_WEAK_PASSWORDS) { if (await verify(a.passwordHash, p).catch(() => false)) { weak += 1; break; } }
  }
  if (weak) return { id: "ADMIN", area: "segurança", label: "Administrador com senha forte", status: "BLOCKED", detail: `${weak} administrador(es) com senha conhecida/de desenvolvimento — troque antes de publicar` };
  if (local) return { id: "ADMIN", area: "segurança", label: "Administrador com senha forte", status: "WARNING", detail: `${local} administrador(es) com e-mail provisório (.local/exemplo)` };
  return { id: "ADMIN", area: "segurança", label: "Administrador com senha forte", status: "READY", detail: `${admins.length} administrador(es) sem senha conhecida` };
}

/** Catálogo comercialmente pronto: produto ativo com preço no site, estoque, foto, descrição e medidas. */
async function catalogChecks(): Promise<Check[]> {
  const site = await db.salesChannel.findUnique({ where: { code: "site" } });
  // Avalia ativos E rascunhos: são os rascunhos que precisam de preço/foto/medidas/estoque para poder ser ativados.
  const candidatos = await db.product.findMany({ where: { status: { in: ["active", "draft"] }, deletedAt: null },
    select: { sku: true, status: true, shortDescription: true, descriptionHtml: true, weightGrams: true, heightMm: true, widthMm: true, lengthMm: true, stockOnHandCached: true, allowBackorder: true, saleMode: true,
      images: { select: { id: true }, take: 1 }, channelPrices: { where: { channelId: site?.id, isActive: true }, select: { id: true }, take: 1 },
      offers: { where: { isActive: true }, select: { packageWeightGrams: true, packageHeightMm: true, packageWidthMm: true, packageLengthMm: true } } } });
  const ativos = candidatos.filter((p) => p.status === "active");
  const vendaveis = candidatos.filter((p) => p.saleMode !== "quote");
  const semPreco = vendaveis.filter((p) => p.channelPrices.length === 0).map((p) => p.sku);
  const semFoto = candidatos.filter((p) => p.images.length === 0).map((p) => p.sku);
  const semDescricao = candidatos.filter((p) => !p.shortDescription && !p.descriptionHtml).map((p) => p.sku);
  const temMedidas = (p: (typeof candidatos)[number]) => productHasShippingData(p, p.offers);   // R-216: unidade OU pacote em toda opção à venda
  const semMedidas = vendaveis.filter((p) => !temMedidas(p)).map((p) => p.sku);
  const semEstoque = vendaveis.filter((p) => p.stockOnHandCached <= 0 && !p.allowBackorder).map((p) => p.sku);
  const prontos = vendaveis.filter((p) => p.status === "active" && p.channelPrices.length && p.images.length && (p.shortDescription || p.descriptionHtml) && temMedidas(p) && (p.stockOnHandCached > 0 || p.allowBackorder));
  const zerados = await listZeroedOffers();   // M-3 (revisão do #184): o que o piso de preço tirou da venda
  const lista = (xs: string[]) => (xs.length ? xs.slice(0, 8).join(", ") + (xs.length > 8 ? "…" : "") : "");
  return [
    { id: "CATALOG_READY", area: "catálogo", label: "Produtos prontos para vender", status: prontos.length > 0 ? "READY" : "BLOCKED", detail: prontos.length > 0 ? `${prontos.length} produto(s) com preço, estoque, foto, descrição e medidas` : `nenhum produto ativo comercialmente completo (ativos: ${ativos.length}, rascunhos: ${candidatos.length - ativos.length})`, ref: "B16/B12/A2/A8" },
    { id: "CATALOG_PRICES", area: "catálogo", label: "Preços do site", status: semPreco.length ? "WARNING" : "READY", detail: semPreco.length ? `${semPreco.length} produto(s) sem preço: ${lista(semPreco)}` : "todos os produtos têm preço", ref: "B16" },
    { id: "CATALOG_ZERO_PRICES", area: "catálogo", label: "Preços zerados (fora da venda)", status: zerados.length ? "WARNING" : "READY",
      detail: zerados.length ? `${zerados.length} opção(ões) com preço final R$ 0,00, fora da venda (sob consulta): ${lista([...new Set(zerados.map((z) => z.sku))])} — ${zerados.some((z) => z.reason === "promotion") ? "promoção maior que o preço (ajuste o preço ou a promoção)" : "preço gravado em zero (defina o preço)"}` : "nenhuma", ref: "R-179" },
    { id: "CATALOG_STOCK", area: "catálogo", label: "Estoque físico", status: semEstoque.length ? "WARNING" : "READY", detail: semEstoque.length ? `${semEstoque.length} sem estoque físico: ${lista(semEstoque)}` : "ok", ref: "A8" },
    { id: "CATALOG_IMAGES", area: "catálogo", label: "Fotos e descrições", status: semFoto.length || semDescricao.length ? "WARNING" : "READY", detail: [semFoto.length ? `${semFoto.length} sem foto: ${lista(semFoto)}` : "", semDescricao.length ? `${semDescricao.length} sem descrição: ${lista(semDescricao)}` : ""].filter(Boolean).join(" · ") || "ok", ref: "B12" },
    { id: "CATALOG_DIMENSIONS", area: "frete", label: "Peso e medidas para frete", status: semMedidas.length ? "WARNING" : "READY", detail: semMedidas.length ? `${semMedidas.length} sem medidas: ${lista(semMedidas)}` : "ok", ref: "A2" },
  ];
}

/**
 * Melhor Envio só cota de verdade com o token do ambiente CERTO. O app usa o sandbox a menos que `ME_SANDBOX` seja EXATAMENTE
 * `false` (config/env.ts); um token de produção apontado para o sandbox falha calado e a cotação cai na tabela/retirada.
 * Em runtime de produção isso trava (GUIA_MELHOR_ENVIO.md: `infinity-segredo ME_SANDBOX` → false); fora dela, só aviso.
 */
const melhorEnvioProduction = (env: Env) => env.ME_SANDBOX === "false";
function melhorEnvioCheck(env: Env): Check {
  const base = { id: "MELHOR_ENVIO", area: "frete", label: "Melhor Envio" } as const;
  if (!present(env.ME_CLIENT_SECRET)) return { ...base, status: "WARNING", detail: "não configurado — depende da tabela própria" };
  if (melhorEnvioProduction(env)) return { ...base, status: "READY", detail: "produção" };
  return { ...base, status: isProductionRuntime(env) ? "BLOCKED" : "WARNING",
    detail: "configurado em SANDBOX (ME_SANDBOX diferente de false) — o token do painel de produção não cota no sandbox; em produção: infinity-segredo ME_SANDBOX → false" };
}

async function shippingCheck(env: Env): Promise<Check[]> {
  const origin = String((await getSettingRaw("store.origin_zip")) ?? "").replace(/\D/g, "");
  const table = await db.shippingMethod.findFirst({ where: { provider: "internal_table", isActive: true } });
  const rules = ((table?.config as { rules?: unknown[] } | null)?.rules ?? []).length;
  const pickup = realSetting(await getSettingRaw("store.pickup_address"));
  // em produção, Melhor Envio no sandbox NÃO cota de verdade: não conta como frete cotável
  const meToken = present(env.ME_CLIENT_SECRET);
  const meSandboxEmProducao = meToken && !melhorEnvioProduction(env) && isProductionRuntime(env);
  const me = meToken && !meSandboxEmProducao;
  const allowUnquoted = (await getSettingRaw("checkout.allow_unquoted_shipping")) === true;
  const cotavel = origin.length === 8 && (me || rules > 0);
  const semCotacao = meSandboxEmProducao ? "Melhor Envio em sandbox (ME_SANDBOX diferente de false) e sem tabela própria" : "sem Melhor Envio e sem tabela própria";
  return [
    { id: "SHIPPING", area: "frete", label: "Frete cotável", status: cotavel || pickup ? "READY" : "BLOCKED",
      detail: origin.length !== 8 ? "CEP de origem ausente (A1)" : cotavel ? (me ? "Melhor Envio" : `tabela própria (${rules} faixa(s))`) + (pickup ? " + retirada" : "") : pickup ? "apenas retirada na loja" : semCotacao, ref: "A1" },
    { id: "UNQUOTED", area: "frete", label: "Pedido sem frete calculado", status: allowUnquoted ? "WARNING" : "READY", detail: allowUnquoted ? "allow_unquoted_shipping = true — pedidos podem sair \"a combinar\"" : "bloqueado (padrão seguro)" },
  ];
}

/** Aviso de venda por e-mail para a loja (AVISO_DE_VENDA.md): sem e-mail, vendas pagas não geram aviso — só um aviso, não bloqueia. */
async function ownerSaleNoticeCheck(): Promise<Check> {
  // import tardio: o aviso de venda chega ao layout dos e-mails e ao `runtime-guard`, que importa este arquivo (evita ciclo de módulos — o #68 trouxe o layout)
  const { ownerNoticeEmail } = await import("@/modules/notifications/owner-notices");
  const on = await ownerNoticeEmail();
  return { id: "OWNER_SALE_NOTICE", area: "operação", label: "Aviso de venda por e-mail para a loja", status: on ? "READY" : "WARNING",
    detail: on ? "e-mail configurado" : "sem e-mail em Empresa → “Avisos por e-mail para a loja”: vendas pagas não geram aviso" };
}

/** A frase do parágrafo do login com o Google (não basta a palavra "Google": a política também cita o Google Drive do backup). */
const GOOGLE_SIGNIN_PHRASE = /\b(?:entrar|entra|login|logar|acessar)\s+com\s+(?:o\s+|a\s+conta\s+(?:do\s+)?)?google\b/i;

/**
 * B-4 da auditoria do Google (23/10/2026, LOGIN_GOOGLE.md §10): "política antes de ligar". Com a chave ligada (a mesma leitura do
 * `config/env`: on/true/1), BLOQUEIA se a política publicada não cita o Google (o botão fica público assim que liga) ou se o site
 * não é https. Desligada, não conta. É uma conferência de texto, não de redação: o texto é do dono. Desde 31/10/2026 procura a FRASE
 * do login ("entrar com o Google" / "login com o Google", como no parágrafo de PRIVACIDADE_TEXTO_PARA_PUBLICAR.md), não só a palavra
 * "Google": a política passou a citar o Google DRIVE (cópias de segurança), o que não prova que o parágrafo do login foi publicado.
 */
async function googleSignInPolicyCheck(env: Env): Promise<Check | null> {
  if (!["on", "true", "1"].includes(String(env.CUSTOMER_GOOGLE_SIGNIN ?? "").trim().toLowerCase())) return null;
  const base = { id: "GOOGLE_SIGNIN_POLICY", area: "legal", label: "Entrar com o Google: política publicada antes de ligar", ref: "R-116" } as const;
  const privacy = await getSettingRaw("policies.privacy_html");
  // a política é HTML: a frase pode vir partida por marcação ("entrar com o <strong>Google</strong>")
  const cites = realSetting(privacy) && GOOGLE_SIGNIN_PHRASE.test(String(privacy).replace(/<[^>]*>/g, " ").replace(/&nbsp;/gi, " "));
  const https = isHttps(env.NEXT_PUBLIC_SITE_URL);
  if (cites && https) return { ...base, status: "READY", detail: "chave ligada; a política cita o login com o Google e o site usa https" };
  return { ...base, status: "BLOCKED", detail: [!cites && "a política de privacidade publicada não cita o login com o Google (publique o parágrafo do Google antes de ligar)", !https && "o site não usa https"].filter(Boolean).join("; ") };
}

async function legalChecks(): Promise<Check[]> {
  const [legal, cnpj, address, privacy, returns, shippingPolicy, email, terms] = await Promise.all(
    ["store.legal_name", "store.cnpj", "store.address", "policies.privacy_html", "policies.returns_html", "policies.shipping_html", "store.email", "policies.terms_html"].map(getSettingRaw));
  const faltando = [!realSetting(legal) && "razão social", !realSetting(cnpj) && "CNPJ", !realSetting(address) && "endereço"].filter(Boolean);
  // termos de uso: ligados no rodapé e no checkout (a página fica "em elaboração" sem texto)
  const politicas = [!realSetting(privacy) && "privacidade", !realSetting(returns) && "trocas e devoluções", !realSetting(shippingPolicy) && "envio", !realSetting(terms) && "termos de uso"].filter(Boolean);
  return [
    { id: "LEGAL_COMPANY", area: "legal", label: "Dados da empresa no site", status: faltando.length ? "BLOCKED" : "READY", detail: faltando.length ? `faltam: ${faltando.join(", ")}` : "ok", ref: "C1" },
    { id: "LEGAL_POLICIES", area: "legal", label: "Políticas publicadas (CDC/LGPD)", status: politicas.length ? "BLOCKED" : "READY", detail: politicas.length ? `faltam: ${politicas.join(", ")}` : "ok", ref: "C2/C3" },
    { id: "CONTACT_EMAIL", area: "legal", label: "E-mail de contato da loja", status: realSetting(email) ? "READY" : "WARNING", detail: realSetting(email) ? "definido" : "ausente" },
  ];
}

/**
 * RG-10 (R-185; ALERTAS_SEGURANCA_EMAIL.md §10): o worker está vivo? Batimento velho = reservas que não expiram, pagamentos que não são
 * buscados e alertas que não saem. Velho → BLOQUEADO em produção (AVISO fora); nenhum batimento → AVISO só em produção (dev e testes não
 * têm worker).
 */
async function workerHeartbeatCheck(env: Env): Promise<Check> {
  const base = { id: "WORKER_HEARTBEAT", area: "operação", label: "Worker (tarefas automáticas) vivo", ref: "R-185" } as const;
  const { heartbeatMaxMinutes, heartbeatState, lastHeartbeat } = await import("./worker-heartbeat");
  const last = await lastHeartbeat();
  const state = heartbeatState(last, new Date(), env);
  const max = heartbeatMaxMinutes(env);
  if (state === "ok") return { ...base, status: "READY", detail: `último batimento há ${Math.max(0, Math.round((Date.now() - last!.getTime()) / 60_000))} min (prazo ${max} min)` };
  if (state === "unknown") return { ...base, status: isProductionRuntime(env) ? "WARNING" : "READY", detail: "nenhum batimento registrado ainda — o worker nunca rodou com esta versão? (infinity-compose ps worker)" };
  return { ...base, status: isProductionRuntime(env) ? "BLOCKED" : "WARNING",
    detail: `o último batimento foi há ${Math.round((Date.now() - last!.getTime()) / 60_000)} min (prazo ${max} min): o worker está parado ou travado — reservas não expiram e pagamentos não são buscados (infinity-compose logs --tail 50 worker)` };
}

/** R-23: sem o e-mail de avisos do dono, os alertas de segurança (login errado, estorno, papéis, dados da Empresa) não saem. */
async function alertsDestinationCheck(env: Env): Promise<Check> {
  // import tardio: o módulo de alertas chega ao `runtime-guard`, que importa este arquivo (evita ciclo de módulos)
  const { alertsDestination } = await import("@/modules/security-alerts/alerts.service");
  const ok = !!(await alertsDestination());
  // A-2 da revisão do #70: sem destino o alarme está desligado e ninguém sabe — em produção BLOQUEIA (fora dela, só avisa)
  return { id: "ALERTS_DESTINATION", area: "segurança", label: "Alertas de segurança por e-mail ao dono", status: ok ? "READY" : isProductionRuntime(env) ? "BLOCKED" : "WARNING",
    detail: ok ? "e-mail definido (alertas ou avisos de venda)" : "sem e-mail em Empresa → “Alertas de segurança por e-mail” (nem o de avisos de venda) — nenhum alerta de segurança é enviado (R-23)", ref: "R-23" };
}

/**
 * LGPD, PR-L2 (R-08 §14.6): a lápide sobrevive ao backup. BLOQUEIA quando o banco foi RESTAURADO e as lápides ainda não foram reaplicadas
 * (marca aberta: quem anonimizou voltaria) e, em produção, quando há lápide fora da lista de fora (um restore futuro a perderia). Avisa
 * quando há arquivo de titular removido ainda no armazenamento.
 */
export async function privacyTombstonesCheck(env: Env): Promise<Check> {
  const base = { id: "PRIVACY_TOMBSTONES", area: "legal", label: "LGPD: lápides fora do servidor e reaplicadas no restore", ref: "R-08" } as const;
  const [r] = await db.$queryRaw<{ open: number; unexported: number; pending: number; total: number }[]>`SELECT
    (SELECT count(*)::int FROM privacy_restore_marks WHERE applied_at IS NULL) AS open,
    (SELECT count(*)::int FROM privacy_tombstones WHERE exported_at IS NULL) AS unexported,
    (SELECT coalesce(sum(cardinality(files_pending)), 0)::int FROM privacy_tombstones) AS pending,
    (SELECT count(*)::int FROM privacy_tombstones) AS total`;
  if (r!.open) return { ...base, status: "BLOCKED", detail: `banco restaurado sem reaplicar as lápides — rode \`TARGET_DATABASE_URL=<este banco> pnpm ops:privacy-reapply --lista <lista de fora mais nova> --pasta <pasta que contém private/>\` (ou \`--sem-pasta\`) antes de apontar o app` };
  if (r!.unexported) return { ...base, status: isProductionRuntime(env) ? "BLOCKED" : "WARNING",
    detail: `${r!.unexported} exclusão(ões) fora da lista de fora (destino do backup) — rode \`pnpm ops:privacy-tombstones --exportar\`` };
  if (r!.pending) return { ...base, status: "WARNING", detail: `${r!.pending} arquivo(s) de titular removido ainda no armazenamento — rode \`pnpm ops:privacy-tombstones --exportar\` (tenta de novo)` };
  return { ...base, status: "READY", detail: r!.total ? `${r!.total} lápide(s), todas na lista de fora` : "nenhuma exclusão até agora" };
}

/**
 * LGPD D-12 (R-08_L4 §5): o dono decidiu guardar IP + hora do login de cliente, mas a política publicada promete avisar ANTES de começar —
 * a chave fica desligada até o parágrafo novo ser publicado. Em produção, desligada = AVISO (lembrete), nunca bloqueio.
 */
export function customerLoginIpCheck(env: Env): Check {
  const base = { id: "CUSTOMER_LOGIN_IP", area: "legal", label: "LGPD: IP do login de cliente (Marco Civil, D-12)", ref: "R-08 D-12" } as const;
  if (customerLoginIpLogOn(env.CUSTOMER_LOGIN_IP_LOG ?? "")) return { ...base, status: "READY", detail: "ligado: IP + hora do login guardados por 6 meses (a limpeza automática apaga)" };
  return { ...base, status: isProductionRuntime(env) ? "WARNING" : "READY",
    detail: "desligado — publique na política o parágrafo \"Registro de acesso: guardamos o IP…\" e só DEPOIS ligue CUSTOMER_LOGIN_IP_LOG=on" };
}

/**
 * LGPD, PR-L4 (M-3 da revisão do #102): a limpeza automática por prazo só apaga com `PRIVACY_RETENTION=on`. Padrão: ensaio (conta e audita). Em
 * produção, enquanto não for `on`, AVISO: a política promete os prazos (o primeiro vence ~6 meses depois da publicação).
 */
export function privacyRetentionCheck(env: Env): Check {
  const base = { id: "PRIVACY_RETENTION", area: "legal", label: "LGPD: limpeza automática por prazo", ref: "R-08 §4.7" } as const;
  const mode = privacyRetentionMode(env.PRIVACY_RETENTION ?? "");   // `?? ""`: o ambiente PASSADO decide (nunca o do processo)
  if (mode === "on") return { ...base, status: "READY", detail: "ligada: o job apaga ou anonimiza o que passou do prazo (lote a cada 6 h; só contagens na auditoria)" };
  return { ...base, status: isProductionRuntime(env) ? "WARNING" : "READY",
    detail: `${mode === "off" ? "desligada" : "em ENSAIO (só conta)"} — confira as contagens (pnpm ops:privacy-retention --ensaio) e ligue PRIVACY_RETENTION=on antes de o primeiro prazo da política vencer` };
}

/** o que a última recusa/rodada parcial quer dizer, para quem lê a Prontidão (o código vem da auditoria `privacy.retention.*`) */
const RETENTION_PROBLEM: Record<string, string> = {
  pasta: "a última rodada NÃO alcançou os arquivos privados (pasta do worker sem o volume, volume perdido ou banco restaurado sem a pasta) — orçamentos, conversas, pós-venda, comprador sem conta e documentos fiscais vencidos NÃO estão sendo limpos (o IP e o e-mail na auditoria seguem). Monte a pasta e rode `pnpm ops:privacy-retention --ensaio`",
  /** baixa da aprovação do #102: o ensaio não limpa nada — o texto diz o que ficaria de fora na limpeza de verdade */
  pastaEnsaio: "o último ensaio NÃO alcançou os arquivos privados (pasta do worker sem o volume, volume perdido ou banco restaurado sem a pasta) — na limpeza de verdade, orçamentos, conversas, pós-venda, comprador sem conta e documentos fiscais vencidos ficariam de fora (o IP e o e-mail na auditoria seguiriam). Monte a pasta antes de ligar PRIVACY_RETENTION=on",
  relogio: "a última rodada foi RECUSADA: relógio do app e do banco desencontrados — nada foi limpo; acerte o relógio (NTP)",
  restauracao: "a última rodada foi RECUSADA: banco restaurado sem reaplicar as lápides — rode `pnpm ops:privacy-reapply`",
};
/**
 * Item 2 da conferência de cd142b2 (#102): a recusa da limpeza não pode ficar calada — a política promete os prazos. Lê a última rodada na
 * auditoria (a do worker ou a do comando; ensaio também confere a pasta): recusada ou sem alcançar os arquivos privados → ATENÇÃO; em produção
 * com a chave `on`, BLOQUEADO. A recusa por "chave desligada" é do comando pedido sem `on` (a linha `PRIVACY_RETENTION` já avisa) e não conta.
 */
/** 4 rodadas do job (a cada 6 h) sem registro = worker parado */
const RETENTION_STALE_HOURS = 24;
export async function privacyRetentionRunCheck(env: Env): Promise<Check> {
  const base = { id: "PRIVACY_RETENTION_RUN", area: "legal", label: "LGPD: última rodada da limpeza automática", ref: "R-08 §4.7" } as const;
  const mode = privacyRetentionMode(env.PRIVACY_RETENTION ?? "");
  if (mode === "off") return { ...base, status: "READY", detail: "a limpeza está desligada (ver a linha da chave)" };
  // baixa da revisão da junção: as recusas "chave" (comando pedido sem `on`) saem já na consulta — 20 delas seguidas não escondem mais nada
  const last = await db.auditLog.findFirst({ where: { action: { in: ["privacy.retention.run", "privacy.retention.refused"] },
    NOT: { action: "privacy.retention.refused", after: { path: ["reason"], equals: "chave" } } }, orderBy: { createdAt: "desc" },
    select: { action: true, after: true, createdAt: true } });
  if (!last) return { ...base, status: "READY", detail: "nenhuma rodada registrada ainda (o worker roda a cada 6 h)" };
  const after = (last.after ?? {}) as { reason?: string; pasta?: boolean; dryRun?: boolean };
  const code = last.action === "privacy.retention.refused" ? after.reason ?? "?" : after.pasta ? "pasta" : null;
  const when = last.createdAt.toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo" });
  const severe = isProductionRuntime(env) && mode === "on" ? "BLOCKED" : "WARNING";
  // baixa da aprovação do #102: rodada velha = worker parado (o job roda a cada 6 h) — "ok" antigo não prova que a limpeza continua; em
  // produção com `on`, BLOQUEADO (revisão da junção: a política promete os prazos)
  const hours = Math.floor((Date.now() - last.createdAt.getTime()) / 3_600_000);
  if (!code && hours > RETENTION_STALE_HOURS)
    return { ...base, status: severe, detail: `a última rodada${after.dryRun ? " (ensaio)" : ""} foi há ${hours} h (${when}) — o job roda a cada 6 h: o worker está parado?` };
  // revisão da junção: logo depois de trocar ensaio → `on`, o "ok" do ensaio não prova que a limpeza de VERDADE já rodou
  if (!code && mode === "on" && after.dryRun)
    return { ...base, status: "WARNING", detail: `a chave está ligada, mas a última rodada foi um ENSAIO (${when}) — a limpeza de verdade ainda não rodou (o job roda a cada 6 h)` };
  if (!code) return { ...base, status: "READY", detail: `última rodada${after.dryRun ? " (ensaio)" : ""} em ${when}: ok` };
  const text = code === "pasta" && after.dryRun ? RETENTION_PROBLEM.pastaEnsaio : RETENTION_PROBLEM[code];
  return { ...base, status: severe,
    detail: `${text ?? `a última rodada foi RECUSADA (${code})`} — ${after.dryRun ? "ensaio" : "rodada"} de ${when}` };
}

/** Executa todas as verificações. `env` é injetável para teste; o padrão é o ambiente do processo. */
export async function runReadiness(env: Env = process.env): Promise<Readiness> {
  const checks: Check[] = [...envChecks(env), paymentPathCheck(env), checkoutProConfigCheck(env), ...launchGateChecks(env), customerLoginIpCheck(env), privacyRetentionCheck(env)];
  try {
    await db.$queryRaw`SELECT 1`;
    checks.push({ id: "DATABASE_CONNECTION", area: "infra", label: "Conexão com o banco", status: "READY", detail: "ok" });
    await requireFiscalRecord(checks, env);   // NF_EMITIDA_A_MAO.md §7: a declaração fiscal só vale com o registro do comando
    checks.push(await backupOffsiteCheck(env));   // R-04: backup do dia com arquivos + restauração verificada, tudo com a chave atual (auditoria)
    checks.push(await databaseTimezoneCheck());
    checks.push(await migrationsCheck(), await adminCheck(), await adminMfaCheck(), ...(await catalogChecks()), ...(await shippingCheck(env)), ...(await legalChecks()), await alertsDestinationCheck(env), await refundsCheck(), await paymentsCheck(), await paymentExceptionsCheck(), await checkoutProPendingCheck(), await ownerSaleNoticeCheck(), await privacyTombstonesCheck(env), await privacyRetentionRunCheck(env), await backupRetentionMaxCheck(env), await workerHeartbeatCheck(env), await pickupExpressCheck());
    const google = await googleSignInPolicyCheck(env);
    if (google) checks.push(google);
  } catch {
    checks.push({ id: "DATABASE_CONNECTION", area: "infra", label: "Conexão com o banco", status: "BLOCKED", detail: "não foi possível conectar" });
    await requireFiscalRecord(checks, env, true);   // sem banco não dá para conferir o registro: do lado seguro
  }
  for (const c of checks) Object.assign(c, RESOLUCAO[c.id] ?? { scope: "tecnica" });
  const status: CheckStatus = checks.some((c) => c.status === "BLOCKED") ? "BLOCKED" : checks.some((c) => c.status === "WARNING") ? "WARNING" : "READY";
  return { status, checks, generatedAt: new Date().toISOString() };
}

export function formatReadiness(r: Readiness): string {
  const icon = { READY: "✔", WARNING: "!", BLOCKED: "✖" } as const;
  const lines = r.checks.map((c) => `${icon[c.status]} ${c.status.padEnd(7)} ${c.label}${c.ref ? ` [${c.ref}]` : ""} — ${c.detail}`);
  const verdict = r.status === "BLOCKED" ? "BLOCKED FOR PRODUCTION" : r.status === "WARNING" ? "READY FOR PRODUCTION (com avisos)" : "READY FOR PRODUCTION";
  return [...lines, "", `Resultado: ${verdict}`, `Bloqueantes: ${r.checks.filter((c) => c.status === "BLOCKED").length} · Avisos: ${r.checks.filter((c) => c.status === "WARNING").length}`].join("\n");
}
