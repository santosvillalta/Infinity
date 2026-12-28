/**
 * Dados da empresa e políticas (Etapa 23B). Tudo continua em `settings` (fonte única) e passa por
 * `updateSetting` (RBAC `settings.write` + auditoria). Campo vazio = pendente: nada é inventado.
 */
import { z } from "zod";
import { db, type Db, type Prisma } from "@/lib/db";
import { ValidationError } from "@/lib/errors";
import { requirePermission, type SessionUser } from "@/modules/auth/rbac";
import { updateSetting } from "@/modules/settings/settings.service";
import { alertConfig } from "@config/security-alerts";
import { STOCK_DISPLAY_THRESHOLD_DEFAULT } from "@/modules/catalog/offer-availability";
import { getNumberSetting } from "@/modules/settings/settings.service";

const PENDENTE = (key: string) => `[CONFIGURAR_${key.replace(/^.*\./, "").toUpperCase()}]`;
const real = (v: unknown) => (typeof v === "string" && v.trim() !== "" && !v.startsWith("[CONFIGURAR") ? v : "");

export const COMPANY_FIELDS = [
  { key: "store.name", label: "Nome da loja (nome fantasia)", hint: "Como a loja aparece para o cliente." },
  { key: "store.legal_name", label: "Razão social", hint: "Exatamente como no CNPJ. Aparece no rodapé da loja." },
  { key: "store.cnpj", label: "CNPJ", hint: "Somente números ou no formato 00.000.000/0000-00." },
  { key: "store.address", label: "Endereço da empresa", hint: "Endereço fiscal, exibido no rodapé." },
  { key: "store.email", label: "E-mail de atendimento", hint: "Aparece na página de contato." },
  { key: "store.whatsapp_number", label: "WhatsApp de atendimento", hint: "Com DDD, ex.: 11 91234-5678. Ativa o botão de WhatsApp da loja." },
] as const;
export type CompanyKey = (typeof COMPANY_FIELDS)[number]["key"];

export const POLICY_FIELDS = [
  { key: "policies.privacy_html", slug: "privacidade", label: "Política de privacidade (LGPD)" },
  { key: "policies.returns_html", slug: "trocas", label: "Trocas e devoluções" },
  { key: "policies.shipping_html", slug: "envio", label: "Política de envio e entrega" },
  { key: "policies.warranty_html", slug: "garantia", label: "Garantia" },
  { key: "policies.terms_html", slug: "termos", label: "Termos de uso" },
  { key: "policies.about_html", slug: "sobre", label: "Sobre a empresa" },   // não é política legal: usa o mesmo editor (Painel → Políticas) e NÃO entra na prontidão legal
] as const;
export type PolicyKey = (typeof POLICY_FIELDS)[number]["key"];

/** CNPJ com dígitos verificadores válidos (evita erro de digitação; não consulta a Receita). */
export function isValidCnpj(input: string) {
  const d = input.replace(/\D/g, "");
  if (d.length !== 14 || /^(\d)\1{13}$/.test(d)) return false;
  const calc = (len: number) => {
    const w = len === 12 ? [5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2] : [6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2];
    const s = w.reduce((acc, wi, i) => acc + Number(d[i]) * wi, 0) % 11;
    return s < 2 ? 0 : 11 - s;
  };
  return calc(12) === Number(d[12]) && calc(13) === Number(d[13]);
}
export const formatCnpj = (v: string) => v.replace(/\D/g, "").replace(/^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})$/, "$1.$2.$3/$4-$5");

export async function getCompany(user: SessionUser) {
  requirePermission(user, "settings.write");
  const rows = await db.setting.findMany({ where: { key: { in: COMPANY_FIELDS.map((f) => f.key) } } });
  const map = Object.fromEntries(rows.map((r) => [r.key, real(r.value)]));
  return COMPANY_FIELDS.map((f) => ({ ...f, value: map[f.key] ?? "", pending: !map[f.key] }));
}

const companySchema = z.object({
  "store.name": z.string().trim().max(80).optional().default(""),
  "store.legal_name": z.string().trim().max(150).optional().default(""),
  "store.cnpj": z.string().trim().max(20).optional().default(""),
  "store.address": z.string().trim().max(300).optional().default(""),
  "store.email": z.string().trim().max(120).optional().default("").refine((v) => !v || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v), "E-mail inválido."),
  "store.whatsapp_number": z.string().trim().max(30).optional().default("").refine((v) => !v || v.replace(/\D/g, "").length >= 10, "Informe o WhatsApp com DDD."),
});

/** Salva só o que mudou. Campo vazio volta a ser "pendente" (placeholder), nunca um valor inventado. */
export async function updateCompany(user: SessionUser, raw: unknown) {
  requirePermission(user, "settings.write");
  const input = companySchema.parse(raw);
  if (input["store.cnpj"] && !isValidCnpj(input["store.cnpj"])) throw new ValidationError("CNPJ inválido: confira os números digitados.", "store.cnpj");
  if (input["store.cnpj"]) input["store.cnpj"] = formatCnpj(input["store.cnpj"]);
  const atual = Object.fromEntries((await getCompany(user)).map((f) => [f.key, f.value]));
  const alterados: string[] = [];
  for (const f of COMPANY_FIELDS) {
    const novo = input[f.key] ?? "";
    if (novo === (atual[f.key] ?? "")) continue;
    if (f.key === "store.name" && !novo) throw new ValidationError("O nome da loja não pode ficar vazio.", f.key);
    await updateSetting(user, f.key, novo || PENDENTE(f.key));
    alterados.push(f.label);
  }
  return { changed: alterados };
}

// ------------------------------------------------------------------ avisos por e-mail para a LOJA (AVISO_DE_VENDA.md)
const OWNER = { email: "notifications.owner_email", quoteRequests: "notifications.owner_quote_requests" } as const;
const OWNER_ROWS = [
  { key: OWNER.email, value: "", type: "string" as const, group: "notifications", label: "E-mail para avisos de venda" },
  { key: OWNER.quoteRequests, value: true, type: "boolean" as const, group: "notifications", label: "Avisar também novos pedidos de orçamento e manutenção" },
];

/** Seção "Avisos por e-mail para a loja" da tela Empresa: vazio = nenhum aviso; pedidos de orçamento ligado por padrão. */
export async function getOwnerNoticeSettings(user: SessionUser) {
  requirePermission(user, "settings.write");
  const rows = await db.setting.findMany({ where: { key: { in: [OWNER.email, OWNER.quoteRequests] } } });
  const v = Object.fromEntries(rows.map((r) => [r.key, r.value]));
  return { email: real(v[OWNER.email]), quoteRequests: v[OWNER.quoteRequests] !== false };
}

const ownerSchema = z.object({
  email: z.string().trim().max(120).default("").refine((v) => !v || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v), "E-mail inválido."),
  quoteRequests: z.union([z.boolean(), z.literal("on")]).optional().transform((v) => v === true || v === "on"),
});

/** O campo próprio dos alertas de segurança tem um e-mail válido? (vazio, marcador `[CONFIGURAR…]` ou inválido = os alertas caem no e-mail de avisos de venda.) */
async function alertsEmailValid(): Promise<boolean> {
  const row = await db.setting.findUnique({ where: { key: alertConfig.settings.alertsEmail } });
  const v = real(row?.value).trim();
  return !!v && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v);
}

/** Salva a seção (auditado por `updateSetting`). Banco existente sem as chaves: cria antes (só o que falta — o seed faz igual). */
export async function updateOwnerNoticeSettings(user: SessionUser, raw: unknown) {
  requirePermission(user, "settings.write");
  const input = ownerSchema.parse(raw);
  for (const r of OWNER_ROWS) await db.setting.upsert({ where: { key: r.key }, update: {}, create: { ...r, value: r.value as never } });
  const atual = await getOwnerNoticeSettings(user);
  const alterados: string[] = [];
  if (input.email.toLowerCase() !== atual.email.toLowerCase()) {
    // M-1 do Revisor (#64): este e-mail é também o destino de RESERVA dos alertas de segurança (#70) enquanto o campo próprio dos alertas estiver
    // vazio, marcador ou inválido — esvaziá-lo desligaria os alertas em silêncio (mesma regra, espelhada, do campo de alertas)
    if (!input.email && atual.email && !(await alertsEmailValid()))
      throw new ValidationError("Este e-mail também recebe os alertas de segurança enquanto o campo “E-mail para alertas de segurança” estiver vazio. Preencha esse campo antes de esvaziar este, ou troque por outro endereço.", "email");
    await updateSetting(user, OWNER.email, input.email.toLowerCase()); alterados.push("e-mail para avisos de venda");
  }
  if (input.quoteRequests !== atual.quoteRequests) { await updateSetting(user, OWNER.quoteRequests, input.quoteRequests); alterados.push("avisos de pedidos de orçamento"); }
  return { changed: alterados };
}

export async function getPolicies(user: SessionUser) {
  requirePermission(user, "settings.write");
  const rows = await db.setting.findMany({ where: { key: { in: POLICY_FIELDS.map((f) => f.key) } } });
  const map = Object.fromEntries(rows.map((r) => [r.key, { value: real(r.value), updatedAt: r.updatedAt }]));
  return POLICY_FIELDS.map((f) => ({ ...f, value: map[f.key]?.value ?? "", pending: !map[f.key]?.value, updatedAt: map[f.key]?.updatedAt ?? null }));
}

/** Política em TEXTO SIMPLES (sem HTML): a página pública escapa e quebra em parágrafos. */
export async function updatePolicy(user: SessionUser, key: string, raw: unknown) {
  requirePermission(user, "settings.write");
  const field = POLICY_FIELDS.find((f) => f.key === key);
  if (!field) throw new ValidationError("Política desconhecida.", "key");
  const text = z.string().max(40_000, "Texto longo demais (máx. 40 mil caracteres).").parse(String(raw ?? "")).replace(/\r\n/g, "\n").trim();
  // LGPD parte 1 (R-08 §12): o texto pronto da política traz campos `[PREENCHER: …]` (dados que só o dono sabe e frases que o sistema
  // ainda não cumpre). Publicar com um deles sobrando mostraria ao cliente um campo em branco ou uma promessa falsa: recusa, sem gravar nada.
  // Vale `[PREENCHER` em qualquer lugar, `preencher:` só no começo de uma linha e `PREENCHER:` EM MAIÚSCULAS em qualquer lugar (o campo com os
  // colchetes apagados no meio da frase; os campos da política são sempre em maiúsculas). Uma frase comum como "basta preencher: nome e e-mail" passa.
  if (/\[\s*preencher|^[ \t]*preencher\s*:/im.test(text) || /PREENCHER\s*:/.test(text)) throw new ValidationError("O texto ainda tem campos [PREENCHER…] sem resolver. Troque cada um pelo dado real. Se o campo disser para apagar o parágrafo seguinte, apague o campo E o parágrafo (a menos que a condição já seja verdade). O texto colado não fica na caixa: resolva os campos num bloco de notas e cole de novo.", "text");
  // Termos de uso e Sobre não existiam no seed antigo: o banco de produção não tem a linha — a 1ª publicação cria (pendente) e grava
  if (!(await db.setting.findUnique({ where: { key: field.key } }))) await db.setting.create({ data: { key: field.key, value: PENDENTE(field.key), type: "string", group: "policies", label: field.label } });
  await updateSetting(user, field.key, text || PENDENTE(field.key));
  return { pending: !text };
}

/** Texto público de política: escapa HTML e devolve parágrafos (seguro contra injeção). */
export function policyParagraphs(value: unknown): string[] {
  const t = real(value);
  if (!t) return [];
  return t.split(/\n{2,}/).map((p) => p.trim()).filter(Boolean);
}

// ------------------------------------------------------------------ estoque na loja: teto do "mostrar o número"
export const STOCK_DISPLAY_KEY = "store.stock_display_threshold";
/** Até quantas unidades (ou pacotes) da oferta a loja mostra o número; acima disso, só "em estoque". Padrão 20. */
export async function getStockDisplayThreshold(client: Db | Prisma.TransactionClient = db): Promise<number> {
  const v = await getNumberSetting(STOCK_DISPLAY_KEY, STOCK_DISPLAY_THRESHOLD_DEFAULT, client);
  return Number.isInteger(v) && v >= 0 ? v : STOCK_DISPLAY_THRESHOLD_DEFAULT;
}
const stockDisplaySchema = z.coerce.number({ message: "Informe um número inteiro." }).int("Informe um número inteiro.").min(0, "Use 0 ou mais (0 = nunca mostrar o número).").max(100_000, "No máximo 100.000.");
/** Painel → Estoque: o teto do número exibido na loja. O banco de produção não tem a linha (o seed não roda lá): a 1ª gravação cria. */
export async function setStockDisplayThreshold(user: SessionUser, raw: unknown) {
  requirePermission(user, "settings.write");
  if (raw === null || raw === undefined || (typeof raw === "string" && raw.trim() === "")) throw new ValidationError("Informe um número inteiro.", "threshold");
  const parsed = stockDisplaySchema.safeParse(raw);
  if (!parsed.success) throw new ValidationError(parsed.error.issues[0]?.message ?? "Valor inválido.", "threshold");
  // upsert: duas primeiras gravações ao mesmo tempo não colidem (L-1 da revisão do #196)
  await db.setting.upsert({ where: { key: STOCK_DISPLAY_KEY }, update: {}, create: { key: STOCK_DISPLAY_KEY, value: STOCK_DISPLAY_THRESHOLD_DEFAULT, type: "number", group: "store", label: "Estoque na loja: mostrar o número até" } });
  await updateSetting(user, STOCK_DISPLAY_KEY, parsed.data);
  return { threshold: parsed.data };
}
