/**
 * CATÁLOGO EXCLUSIVO DE PREPARAÇÃO DE PROPOSTAS — Infinity AI, Bloco 1. Regras (verificadas por teste):
 *  - SÓ PREPARA. Cada ferramenta lê o estado atual com serviços de LEITURA (auditados contra efeito colateral) e devolve
 *    uma prévia determinística. Este arquivo NÃO importa nenhuma função que grave dado comercial (criação/edição de
 *    produto, movimento de estoque, gravação/publicação de promoção, pedido, pagamento, mensagem) nem `../tools`
 *    (ferramentas legadas de aliases da busca). Teste estático: `__tests__/proposal-tools.static.test.ts`.
 *  - O modelo só NOMEIA a ferramenta e propõe argumentos; o servidor procura o nome num Map, valida com Zod `.strict()`,
 *    checa as permissões (cumulativas) e resolve os alvos SEM ambiguidade. Faltou dado ⇒ pergunta de esclarecimento,
 *    nunca valor inventado. Texto vindo do banco ou do usuário é DADO, nunca instrução.
 *  - Toda informação exibida (números, datas, condições) é montada AQUI, no servidor.
 */
import { z } from "zod";
import type { Permission } from "@config/roles";
import { AI_ACTIONS, AI_PROPOSALS } from "@config/ai";
import { promotionLimits } from "@config/promotions";
import { ACTIVE_AFTER_SALES } from "@config/after-sales";
import { canTransition } from "@config/order-status";
import { canQuoteTransition } from "@config/quote-status";
import { BLOCKING_SESSION_STATES } from "@config/checkout-pro";
import { paymentMethodLabels } from "@config/labels";
import { db } from "@/lib/db";
import { slugify } from "@/lib/slug";
import { hasPermission, type SessionUser } from "@/modules/auth/rbac";
import { skuExists, slugExists } from "@/modules/products/products.repo";
import { getStock } from "@/modules/inventory/inventory.service";
import { previewPromotion } from "@/modules/promotions/promotions.service";
import { estimateMargin } from "@/modules/pricing/pricing.service";
import { getTaxRatePercent } from "@/modules/settings/settings.service";
import { safeData } from "./read-tools";
import { resolveSku, type Resolved } from "./targets";
import { refersToScreen, type ScreenContext } from "./screen-context";
import { PRIVACY_LABEL, screenQuestion } from "./privacy";
import { fmtInt, fmtMoney } from "./periods";
import { bindDiscount, bindMargin, bindMoney, bindPeriod, bindQuantity, bindSku, bindSkuList, bindText, fmtDuration, fmtLocal, fmtStore, hasRelativePeriod, isValidLocal, localToDate, STORE_TZ, toCents, type Binding, type Evidence } from "./proposal-model";

// ------------------------------------------------------------------ tipos
export type Issue = { code: string; message: string };
/** Prévia GENÉRICA, já formatada pelo servidor: a tela só mostra texto. */
export type ProposalPreview = {
  action: string;
  summary: string;
  facts: { label: string; value: string }[];
  table: { caption: string; columns: string[]; rows: string[][] } | null;
  missing: string[];
  conditions: string[];
  /** AI-07: onde a pessoa conclui/confere no painel (montado pelo servidor; sempre /admin/...) */
  link?: { label: string; href: string } | null;
};
export type Target = { type: "product" | "new_product" | "order" | "quote"; id?: string; sku: string; label: string };
export type PrepareOutcome =
  | { kind: "clarify"; message: string; missing: string[] }
  | { kind: "refuse"; message: string }
  | { kind: "ready"; targets: Target[]; params: Record<string, unknown>; observed: Record<string, unknown>; preview: ProposalPreview; blockers: Issue[]; warnings: Issue[] };
/** Seleção de produtos identificável na conversa (calculada pelo SERVIDOR a partir de resultados já exibidos). */
export type ConversationSelection = { skus: string[]; total: number; source: string } | null;
export type PrepareCtx = {
  user: SessionUser; now: Date;
  /**
   * O que o PRÓPRIO usuário escreveu para ESTA operação: a pergunta atual e, só como complemento, a continuação da mesma
   * operação pendente (esclarecimentos imediatamente anteriores da mesma ferramenta, visíveis para ele) — ver Evidence.
   */
  evidence: Evidence;
  selection: ConversationSelection;
  /** preparar de novo: os parâmetros já foram normalizados e validados pelo servidor no preparo original */
  reprepare?: boolean;
  /** AI-03: item aberto na tela, JÁ resolvido pelo servidor (com permissão); null = sem contexto */
  screen?: ScreenContext | null;
};

/**
 * AI-03 — "deste produto" com a página do produto aberta. Só vale se: há PRODUTO na tela, a pergunta APONTA para ele
 * ("deste", "esse", "aqui"…) e nenhum SKU foi escrito. O alvo vira aviso no cartão para o usuário conferir.
 */
function screenProduct(ctx: PrepareCtx, wanted: boolean | undefined): { sku: string; label: string } | PrepareOutcome | null {
  if (!wanted || ctx.reprepare) return null;
  if (ctx.screen?.tipo !== "produto") return { kind: "clarify", missing: ["o SKU do produto"], message: "Não há produto aberto na tela para usar como alvo. Informe o SKU do produto." };
  if (!refersToScreen([ctx.evidence.current, ...ctx.evidence.chain]))
    return { kind: "clarify", missing: ["o SKU do produto"], message: "Não ficou claro qual produto. Informe o SKU ou diga \"deste produto\" com a página dele aberta." };
  return { sku: ctx.screen.sku, label: ctx.screen.label };
}
const isOutcome = (x: unknown): x is PrepareOutcome => !!x && typeof x === "object" && "kind" in x;
const viaScreen = (label: string): Issue => ({ code: "via_screen", message: `Produto identificado pelo contexto da tela: ${label}. Confira se é o produto certo antes de qualquer execução.` });
type PermRule = { all: Permission[] };
export type ProposalTool<S extends z.ZodTypeAny = z.ZodTypeAny> = {
  name: "rascunho_produto" | "entrada_estoque" | "promocao" | "editar_texto_produto" | "preco_canal" | "status_pedido" | "cancelar_pedido" | "etapa_orcamento";
  version: number;
  label: string;
  purpose: string;
  argsHelp: string;
  permission: PermRule;
  input: S;
  prepare: (ctx: PrepareCtx, args: z.infer<S>) => Promise<PrepareOutcome>;
};

const clarify = (missing: string[], lead = "Para preparar a proposta, preciso de:"): PrepareOutcome =>
  ({ kind: "clarify", missing, message: `${lead} ${missing.join("; ")}.` });
/**
 * Valor do modelo NÃO vinculado ao pedido atual ⇒ pergunta; nunca uma proposta divergente apresentada como validada.
 * Cada item: [o que é, resultado da vinculação]. Itens `ok` são ignorados; nenhum problema ⇒ null.
 */
function unbound(items: [string, Binding][]): PrepareOutcome | null {
  const bad = items.filter(([, b]) => b !== "ok");
  if (!bad.length) return null;
  const say = ([what, b]: [string, Binding]) => (b === "ambiguous" ? `seu pedido traz mais de um valor possível para ${what}` : b === "conflict" ? `${what} não corresponde ao que você pediu agora` : `não encontrei ${what} no seu pedido`);
  return { kind: "clarify", missing: bad.map(([w]) => w),
    message: `${bad.map(say).join("; ")}. Para não preparar nada diferente do que você pediu, escreva de novo dizendo isso exatamente.`.replace(/^./, (c) => c.toUpperCase()) };
}
const STATUS_LABEL: Record<string, string> = { active: "à venda", draft: "rascunho (não publicado)", inactive: "inativo", archived: "arquivado" };
const intLike = z.union([z.number(), z.string().max(20)]).optional();
/** número inteiro escrito pelo usuário ("100", "1.000", 100) → inteiro; qualquer outra coisa → null */
function toInt(v: unknown): number | null {
  if (typeof v === "number") return Number.isInteger(v) ? v : null;
  if (typeof v === "string") { const t = v.trim().replace(/\.(?=\d{3}\b)/g, ""); return /^[+-]?\d+$/.test(t) ? Number(t) : null; }
  return null;
}
const cleanText = (s: string | undefined, max: number) => (s ? safeData(s, max) : "");

// ------------------------------------------------------------------ resolução de SKU (sem ambiguidade) — `targets.ts`
export { resolveSku };

// ================================================================== 1. ENTRADA DE ESTOQUE
const entradaInput = z.object({ sku: z.string().max(60).optional(), quantidade: intLike, motivo: z.string().max(400).optional(), usar_produto_da_tela: z.boolean().optional() }).strict();
const entradaEstoque: ProposalTool<typeof entradaInput> = {
  name: "entrada_estoque", version: 1, label: "Entrada de estoque",
  purpose: "PREPARAR (sem executar) uma ENTRADA de unidades no estoque de UM produto, com motivo. Não faz saída, correção, contagem nem reversão.",
  argsHelp: "sku: código do produto como o usuário escreveu; OU usar_produto_da_tela: true quando ele diz \"deste/desse produto\" com o produto aberto na tela; quantidade: inteiro positivo; motivo: motivo curto da entrada (ex.: compra do fornecedor). Deixe vazio o que o usuário não informou.",
  permission: { all: ["ai.query", "ai.propose.inventory", "products.read"] },
  input: entradaInput,
  async prepare(ctx, a) {
    const { now, evidence, reprepare } = ctx;
    const sp = a.sku?.trim() ? null : screenProduct(ctx, a.usar_produto_da_tela);
    if (isOutcome(sp)) return sp;
    if (sp) a = { ...a, sku: sp.sku };
    const missing: string[] = [];
    if (!a.sku?.trim()) missing.push("o SKU do produto");
    const qty = a.quantidade === undefined ? undefined : toInt(a.quantidade);
    if (a.quantidade === undefined) missing.push("a quantidade de unidades");
    const motivo = cleanText(a.motivo, AI_PROPOSALS.reasonMax + 1);
    if (!motivo) missing.push("o motivo da entrada (ex.: compra do fornecedor, devolução ao estoque)");
    if (missing.length) return clarify(missing);
    if (qty == null || qty < 1 || qty > AI_PROPOSALS.maxStockEntry) return { kind: "clarify", missing: ["a quantidade"], message: `A quantidade precisa ser um número inteiro de 1 a ${fmtInt(AI_PROPOSALS.maxStockEntry)}. Informe de novo quantas unidades entram.` };
    if (motivo.length < AI_PROPOSALS.reasonMin || motivo.length > AI_PROPOSALS.reasonMax) return { kind: "clarify", missing: ["o motivo"], message: `O motivo precisa ter de ${AI_PROPOSALS.reasonMin} a ${AI_PROPOSALS.reasonMax} caracteres.` };
    const pii = screenQuestion(motivo);
    if (pii.length) return { kind: "clarify", missing: ["o motivo"], message: `O motivo parece conter dado pessoal (${pii.map((f) => PRIVACY_LABEL[f]).join(", ")}). Escreva o motivo sem identificar pessoas.` };

    if (!reprepare) {
      // cada valor do modelo VINCULADO ao pedido atual (ou à continuação da mesma operação pendente)
      // SKU vindo da TELA não está no texto: a vinculação dele é o próprio contexto (exibido como aviso no cartão)
      const issue = unbound([...(sp ? [] : [[`o SKU "${safeData(a.sku!, 40)}"`, bindSku(evidence, a.sku!)] as [string, Binding]]), [`a quantidade ${fmtInt(qty)}`, bindQuantity(evidence, qty)],
        ["o motivo da entrada", bindText(evidence, motivo, /\bmotivo\b/i)]]);
      if (issue) return issue;
    }
    const r = await resolveSku(a.sku!);
    if (r.kind === "none") return { kind: "clarify", missing: ["o SKU"], message: `Não encontrei produto com o código "${safeData(a.sku!, 40)}". Confira o SKU exato.` };
    if (r.kind === "ambiguous") return { kind: "clarify", missing: ["o SKU exato"], message: `O código "${safeData(a.sku!, 40)}" corresponde a mais de um produto (${r.candidates.map((s) => safeData(s, 40)).join(", ") || "candidatos sem cadastro ativo"}). Informe o SKU exato.` };
    const p = r.product;
    if (p.kind === "bundle" && p.bundleStockMode === "from_components")
      return { kind: "refuse", message: `${safeData(p.sku, 40)} é um kit com estoque calculado pelos componentes: não recebe entrada própria. Dê entrada nas peças que compõem o kit.` };
    const s = await getStock(p.id);
    const name = safeData(p.name);
    const warnings: Issue[] = [];
    if (sp) warnings.push(viaScreen(sp.label));
    if (r.via === "alias") warnings.push({ code: "via_alias", message: `Produto identificado pelo código alternativo "${safeData(a.sku!, 40)}" → SKU ${safeData(p.sku, 40)}.` });
    if (p.status !== "active") warnings.push({ code: "not_active", message: `${name}: produto ${STATUS_LABEL[p.status] ?? p.status} — a entrada não o coloca à venda.` });
    if (p.needsReview) warnings.push({ code: "needs_review", message: `${name}: cadastro marcado para revisão.` });
    return {
      kind: "ready",
      targets: [{ type: "product", id: p.id, sku: p.sku, label: name }],
      params: { sku: p.sku, quantidade: qty, motivo },
      observed: { productId: p.id, sku: p.sku, kind: p.kind, bundleStockMode: p.bundleStockMode, status: p.status, onHand: s.onHand, reserved: s.reserved, available: s.available },
      preview: {
        action: "Entrada de estoque",
        summary: `Adicionar ${fmtInt(qty)} unidade(s) ao estoque de ${name} (SKU ${safeData(p.sku, 40)}).`,
        facts: [{ label: "Produto", value: name }, { label: "SKU", value: safeData(p.sku, 40) }, { label: "Situação do produto", value: STATUS_LABEL[p.status] ?? p.status },
          { label: "Entrada proposta", value: `+${fmtInt(qty)} unidade(s)` }, { label: "Motivo", value: motivo }],
        table: { caption: "Estoque agora e projeção após a entrada", columns: ["", "Agora", "Depois da entrada (projeção)"],
          rows: [["Em estoque (físico)", fmtInt(s.onHand), fmtInt(s.onHand + qty)], ["Reservado (pedidos aguardando pagamento)", fmtInt(s.reserved), fmtInt(s.reserved)],
            ["Disponível para venda", fmtInt(s.available), fmtInt(s.available + qty)]] },
        missing: [],
        conditions: [`Saldo lido em ${fmtStore(now)} (horário de Brasília). A prévia não reserva nada: vendas e outros ajustes podem mudar o saldo.`,
          "Disponível = em estoque − reservado. A entrada não altera reservas."],
      },
      blockers: [], warnings,
    };
  },
};

// ================================================================== 2. RASCUNHO DE PRODUTO
const rascunhoInput = z.object({
  nome: z.string().max(400).optional(), sku: z.string().max(60).optional(), categoria: z.string().max(120).optional(),
  marca: z.string().max(120).optional(), descricao_curta: z.string().max(1200).optional(),
}).strict();
async function byName(model: "category" | "brand", name: string) {
  const where = { name: { equals: name, mode: "insensitive" as const }, isActive: true };
  const rows = model === "category" ? await db.category.findMany({ where, select: { id: true, name: true }, take: 3 }) : await db.brand.findMany({ where, select: { id: true, name: true }, take: 3 });
  return rows;
}
const rascunhoProduto: ProposalTool<typeof rascunhoInput> = {
  name: "rascunho_produto", version: 1, label: "Rascunho de produto",
  purpose: "PREPARAR (sem criar) o RASCUNHO do cadastro de um produto novo, só com o que o usuário informou, listando o que falta. Nunca publica.",
  argsHelp: "nome; sku (código); categoria; marca; descricao_curta — SÓ o que o usuário escreveu. NÃO preencha preço, custo, peso, medidas, especificações ou classificação fiscal.",
  permission: { all: ["ai.query", "ai.propose.products", "products.read"] },
  input: rascunhoInput,
  async prepare({ now, evidence, reprepare }, a) {
    const nome = cleanText(a.nome, 201);
    if (!nome) return clarify(["o nome do produto"]);
    if (nome.length < 3 || nome.length > 200) return { kind: "clarify", missing: ["o nome"], message: "O nome do produto precisa ter de 3 a 200 caracteres." };
    if (!reprepare) {
      const items: [string, Binding][] = [[`o nome "${nome}"`, bindText(evidence, nome)]];
      if (a.sku?.trim()) items.push([`o SKU "${safeData(a.sku, 40)}"`, bindSku(evidence, a.sku)]);
      if (a.categoria?.trim()) items.push(["a categoria", bindText(evidence, a.categoria, /\bcategoria\b/i)]);
      if (a.marca?.trim()) items.push(["a marca", bindText(evidence, a.marca, /\bmarca\b/i)]);
      if (a.descricao_curta?.trim()) items.push(["a descrição", bindText(evidence, a.descricao_curta, /\bdescri[cç][aã]o\b/i)]);
      const issue = unbound(items);
      if (issue) return issue;
    }
    const blockers: Issue[] = []; const warnings: Issue[] = []; const missing: string[] = [];
    let sku: string | null = null;
    if (a.sku?.trim()) {
      sku = a.sku.trim().toUpperCase();
      if (!/^[A-Z0-9][A-Z0-9-]{1,39}$/.test(sku)) return { kind: "clarify", missing: ["o SKU"], message: "SKU inválido: use de 2 a 40 letras maiúsculas, números e hífen (ex.: PIX-P25-OUT)." };
    } else { missing.push("SKU (obrigatório para criar o produto)"); blockers.push({ code: "sku_missing", message: "Sem SKU o produto não pode ser criado. Informe o código." }); }
    const slug = slugify(nome);
    const [skuTaken, slugTaken] = await Promise.all([sku ? skuExists(sku) : Promise.resolve(false), slug.length >= 3 ? slugExists(slug) : Promise.resolve(false)]);
    if (sku && skuTaken) blockers.push({ code: "sku_taken", message: `Já existe produto com o SKU ${sku}.` });
    if (slug.length < 3) blockers.push({ code: "slug_invalid", message: "O nome não gera um endereço (slug) válido." });
    else if (slugTaken) blockers.push({ code: "slug_taken", message: `Já existe produto com o endereço "${slug}". Use um nome diferente.` });
    let category: { id: string; name: string } | null = null; let brand: { id: string; name: string } | null = null;
    const catIn = cleanText(a.categoria, 120); const brandIn = cleanText(a.marca, 120);
    if (catIn) { const c = await byName("category", catIn); if (c.length === 1) category = c[0]; else { missing.push(`categoria (${c.length ? "mais de uma" : "nenhuma"} com o nome "${catIn}")`); warnings.push({ code: "category_unresolved", message: `Categoria "${catIn}" não identificada com segurança — escolha na tela de produtos.` }); } }
    else missing.push("categoria");
    if (brandIn) { const b = await byName("brand", brandIn); if (b.length === 1) brand = b[0]; else { missing.push(`marca (${b.length ? "mais de uma" : "nenhuma"} com o nome "${brandIn}")`); warnings.push({ code: "brand_unresolved", message: `Marca "${brandIn}" não identificada com segurança — escolha na tela de produtos.` }); } }
    else missing.push("marca");
    const desc = cleanText(a.descricao_curta, 300);
    if (!desc) missing.push("descrição curta");
    missing.push("especificações técnicas (pitch, tensão, dimensões…)", "preço de venda", "custo", "peso e medidas da embalagem",
      "classificação fiscal (NCM/CFOP/origem) — não existe no cadastro atual e não será inventada", "imagens");
    const v = (x: string | null) => x ?? "— (falta)";
    return {
      kind: "ready",
      targets: [{ type: "new_product", sku: sku ?? "", label: nome }],
      // params = argumentos NORMALIZADOS (preparar de novo relê tudo a partir deles); ids resolvidos ficam no observed
      params: { nome, sku, categoria: catIn || null, marca: brandIn || null, descricao_curta: desc || null },
      observed: { slug, skuTaken, slugTaken, categoryId: category?.id ?? null, brandId: brand?.id ?? null },
      preview: {
        action: "Rascunho de produto",
        summary: `Preparar o rascunho de "${nome}" — continuaria NÃO publicado até alguém completar e publicar na tela de produtos.`,
        facts: [{ label: "Situação ao criar", value: "rascunho (não publicado, invisível na loja)" }, { label: "Tipo", value: "peça simples, com a opção de venda \"Unidade\"" }],
        table: { caption: "Campos do rascunho", columns: ["Campo", "Valor proposto"],
          rows: [["Nome", nome], ["SKU", v(sku)], ["Endereço (slug)", slug || "— (inválido)"], ["Categoria", v(category ? safeData(category.name) : null)], ["Marca", v(brand ? safeData(brand.name) : null)], ["Descrição curta", v(desc || null)]] },
        missing,
        conditions: [`SKU e endereço verificados em ${fmtStore(now)} (horário de Brasília): estar livre agora não garante que continue livre.`,
          "Campos sem fonte confiável ficam vazios. Texto de catálogo de fornecedor é dado e não é copiado sem você conferir."],
      },
      blockers, warnings,
    };
  },
};

// ================================================================== 3. PROMOÇÃO
const promocaoInput = z.object({
  percentual: intLike, skus: z.array(z.string().max(60)).max(60).optional(), usar_produtos_da_conversa: z.boolean().optional(),
  inicio: z.string().max(30).optional(), fim: z.string().max(30).optional(), margem_minima: intLike, nome: z.string().max(200).optional(),
  usar_produto_da_tela: z.boolean().optional(),
}).strict();
const promocao: ProposalTool<typeof promocaoInput> = {
  name: "promocao", version: 1, label: "Promoção",
  purpose: "PREPARAR (sem salvar nem publicar) uma promoção PERCENTUAL em produtos escolhidos, com início e fim explícitos e margem mínima opcional, usando as regras da central de promoções.",
  argsHelp: "percentual: inteiro 1–90; skus: lista de SKUs escritos pelo usuário OU usar_produtos_da_conversa: true quando ele disser \"estes produtos\" (lista exibida na conversa) OU usar_produto_da_tela: true quando disser \"neste/deste produto\" com o produto aberto na tela; inicio e fim: \"AAAA-MM-DDTHH:mm\" SOMENTE se o usuário escreveu data com ano e hora (nunca calcule a partir de \"por N dias\", \"até o fim de semana\" ou \"amanhã\" — deixe vazio); margem_minima: percentual inteiro, se pedido.",
  permission: { all: ["ai.query", "ai.propose.promotions", "products.write"] },
  input: promocaoInput,
  async prepare(ctx, a) {
    const { user, now, evidence, selection, reprepare } = ctx;
    const missing: string[] = [];
    const pct = a.percentual === undefined ? undefined : toInt(a.percentual);
    if (a.percentual === undefined) missing.push("o percentual de desconto");
    // ---- produtos: lista explícita, ou seleção IDENTIFICÁVEL da conversa (nunca adivinhada), ou o produto da TELA (AI-03)
    let skus: string[] = (a.skus ?? []).map((s) => s.trim()).filter(Boolean);
    const sp = skus.length || a.usar_produtos_da_conversa ? null : screenProduct(ctx, a.usar_produto_da_tela);
    if (isOutcome(sp)) return sp;
    if (sp) skus = [sp.sku];
    if (!skus.length && a.usar_produtos_da_conversa) {
      if (!selection) return { kind: "clarify", missing: ["os produtos"], message: "Não identifiquei nesta conversa uma lista de produtos já exibida. Informe os SKUs dos produtos da promoção." };
      if (selection.total > selection.skus.length) return { kind: "clarify", missing: ["os produtos"], message: `A lista exibida (${selection.source}) tinha ${fmtInt(selection.total)} produtos, mas só ${fmtInt(selection.skus.length)} apareceram. Informe os SKUs exatos.` };
      skus = selection.skus;
    }
    if (!skus.length) missing.push("quais produtos (SKUs)");
    // ---- período: SÓ datas/horas escritas por extenso pelo usuário
    const period = "o início e o término com data, ano e hora (ex.: de 12/10/2026 00:00 até 16/10/2026 23:59, horário de Brasília)";
    if (!a.inicio || !a.fim) missing.push(period);
    if (missing.length) {
      const relative = [evidence.current, ...evidence.chain].some(hasRelativePeriod);
      return clarify(missing, relative ? "Prazos como \"por N dias\" ou \"até o fim de semana\" não são interpretados automaticamente. Para preparar a proposta, preciso de:" : undefined);
    }
    if (pct == null || pct < promotionLimits.percentMin || pct > promotionLimits.percentMax) return { kind: "clarify", missing: ["o percentual"], message: `O desconto precisa ser um percentual inteiro de ${promotionLimits.percentMin} a ${promotionLimits.percentMax}.` };
    if (!isValidLocal(a.inicio!) || !isValidLocal(a.fim!)) return clarify([period], "Não consegui ler as datas.");
    if (!reprepare) {
      // período do PEDIDO ATUAL (ou da continuação pendente) — nunca o de uma operação anterior
      const per = bindPeriod(evidence, a.inicio!, a.fim!);
      if (per === "absent") return clarify([period], "As datas da promoção precisam estar escritas por você, com dia, mês, ano e hora — não calculo prazos a partir de expressões como \"por cinco dias\".");
      const issue = unbound([["o período (início e término)", per]]);
      if (issue) return issue;
    }
    let minMargin: number | null = null;
    if (a.margem_minima !== undefined) {
      minMargin = toInt(a.margem_minima);
      if (minMargin == null || minMargin < 0 || minMargin > 90) return { kind: "clarify", missing: ["a margem mínima"], message: "A margem mínima precisa ser um percentual inteiro de 0 a 90." };
    }
    if (!reprepare) {
      // margem mínima pedida AGORA nunca se perde, diminui ou é trocada pela de outra operação; não pedida não é inventada
      const margin = bindMargin(evidence, minMargin);
      if (margin === "conflict" || margin === "ambiguous")
        return { kind: "clarify", missing: ["a margem mínima"], message: "A margem mínima que você pediu não foi mantida na interpretação do pedido. Repita o pedido com a margem mínima desejada." };
      const items: [string, Binding][] = [[`a margem mínima de ${minMargin}%`, margin], [`o desconto de ${pct}%`, bindDiscount(evidence, pct)]];
      if (a.skus?.length) items.push([`os SKUs ${skus.map((s) => safeData(s, 40)).join(", ")}`, bindSkuList(evidence, skus)]);
      const issue = unbound(items);
      if (issue) return issue;
    }
    if (new Set(skus.map((s) => s.toUpperCase())).size > AI_PROPOSALS.maxPromotionSkus) return { kind: "clarify", missing: ["menos produtos"], message: `Uma proposta de promoção aceita até ${AI_PROPOSALS.maxPromotionSkus} produtos. Divida em mais de uma.` };
    // ---- alvos: cada SKU resolvido sem ambiguidade; nenhum descartado em silêncio
    const resolved = new Map<string, Extract<Resolved, { kind: "ok" }>["product"]>(); const unknown: string[] = []; const ambiguous: string[] = [];
    for (const s of [...new Set(skus)]) {
      const r = await resolveSku(s);
      if (r.kind === "ok") resolved.set(r.product.id, r.product);
      else (r.kind === "none" ? unknown : ambiguous).push(safeData(s, 40));
    }
    if (unknown.length || ambiguous.length)
      return { kind: "clarify", missing: ["SKUs válidos"], message: [unknown.length ? `Não encontrei: ${unknown.join(", ")}.` : "", ambiguous.length ? `Mais de um produto para: ${ambiguous.join(", ")}.` : "", "Confira os SKUs exatos — nenhum produto foi retirado da lista por conta própria."].filter(Boolean).join(" ") };
    const products = [...resolved.values()].sort((x, y) => x.sku.localeCompare(y.sku));
    const startsAt = localToDate(a.inicio!); const endsAt = localToDate(a.fim!);
    const name = cleanText(a.nome, 120) || `Proposta IA: ${pct}% (${fmtLocal(a.inicio!).slice(0, 5)} a ${fmtLocal(a.fim!).slice(0, 5)})`;
    const draft = { name: name.slice(0, promotionLimits.nameMax), type: "percent" as const, value: pct, startsAt, endsAt, scope: "products" as const, productIds: products.map((p) => p.id), origin: "manual" as const };
    // MESMA prévia da central de promoções (somente leitura): preço regular, promocional, margem, conflitos, ciências
    const pv = await previewPromotion(user, draft, { now });
    const blockers: Issue[] = pv.blockers.map((b) => ({ code: `domain:${b.code}`, message: b.message }));
    // decisão do dono: o assistente prepara descontos de no máximo 30% (a central de promoções aceita até 90%)
    if (pct > AI_ACTIONS.maxDiscountPercent) blockers.unshift({ code: "ai_discount_cap", message: `O assistente prepara descontos de até ${AI_ACTIONS.maxDiscountPercent}% (decisão do dono). Para ${pct}%, use a central de promoções.` });
    const warnings: Issue[] = [...pv.acks.map((b) => ({ code: `ack:${b.code}`, message: `Exigiria ciência na execução: ${b.message}` })), ...pv.warnings.map((b) => ({ code: `domain:${b.code}`, message: b.message }))];
    const withRow = new Set(pv.rows.map((r) => r.productId));
    for (const p of products) if (!withRow.has(p.id)) blockers.push({ code: `no_price:${p.sku}`, message: `${safeData(p.name)} (${safeData(p.sku, 40)}): sem preço ativo no site — a promoção não teria efeito nele. Retire-o do pedido ou defina o preço antes.` });
    // margem mínima PEDIDA: bloqueia item abaixo dela OU sem margem calculável; a exigência nunca é reduzida
    const marginOf = new Map<string, string>();
    for (const r of pv.rows) {
      const label = `${safeData(r.productName)} (${safeData(r.offerLabel, 40)})`;
      if (minMargin == null) { marginOf.set(r.offerId, r.marginRatio == null ? (pv.showCost ? "desconhecida (sem custo)" : "—") : pct2(r.marginRatio)); continue; }
      if (!pv.showCost) { blockers.push({ code: `margin_unknown:${r.offerId}`, message: `${label}: margem não calculável com os dados que você pode ver (exige a permissão de custos) — não dá para garantir a margem mínima de ${minMargin}%.` }); marginOf.set(r.offerId, "não calculável"); }
      else if (r.marginRatio == null) { blockers.push({ code: `margin_unknown:${r.offerId}`, message: `${label}: sem custo cadastrado — margem desconhecida, não dá para garantir a margem mínima de ${minMargin}%.` }); marginOf.set(r.offerId, "desconhecida (sem custo)"); }
      else { marginOf.set(r.offerId, pct2(r.marginRatio)); if (r.marginRatio * 100 < minMargin) blockers.push({ code: `margin_below:${r.offerId}`, message: `${label}: margem estimada ${pct2(r.marginRatio)} — abaixo da margem mínima pedida (${minMargin}%).` }); }
    }
    if (sp) warnings.unshift(viaScreen(sp.label));
    if (startsAt < now) warnings.push({ code: "start_past", message: `O início (${fmtLocal(a.inicio!)}) já passou: publicada, a promoção valeria imediatamente.` });
    const blockedOffer = (offerId: string) => blockers.some((b) => b.code.endsWith(`:${offerId}`));
    const taxRate = await getTaxRatePercent();
    const cols = ["Produto (SKU)", "Opção de venda", "Preço de referência", "Preço proposto", "Desconto", ...(pv.showCost ? ["Margem estimada"] : []), "Disponível", "Situação"];
    const rows = pv.rows.map((r) => [`${safeData(r.productName)} (${safeData(r.sku, 40)})`, safeData(r.offerLabel, 40), fmtMoney(r.regularCents), fmtMoney(r.promoCents), pct2(r.discountRatio),
      ...(pv.showCost ? [marginOf.get(r.offerId) ?? "—"] : []), fmtInt(r.available),
      blockedOffer(r.offerId) || r.flags.some((f) => f.level === "block") ? "BLOQUEADO" : r.willApply ? "aplicaria" : "não aplicaria (outra promoção dá desconto maior)"]);
    const overlap = pv.overlapping.map((o) => `${safeData(o.name)} (${o.type === "percent" ? `${o.value}%` : fmtMoney(o.value)}; ${o.status})`);
    return {
      kind: "ready",
      targets: products.map((p) => ({ type: "product" as const, id: p.id, sku: p.sku, label: safeData(p.name) })),
      params: { percentual: pct, skus: products.map((p) => p.sku), inicio: a.inicio, fim: a.fim, margem_minima: minMargin, nome: draft.name },
      observed: { domainFingerprint: pv.fingerprint, at: pv.at.toISOString(), showCost: pv.showCost, taxRate, minMarginSetting: pv.summary.minMarginPercentSetting,
        rows: pv.rows.map((r) => [r.offerId, r.regularCents, r.promoCents, r.willApply, r.marginRatio == null ? null : Math.round(r.marginRatio * 1000), r.available]),
        overlapping: pv.overlapping.map((o) => o.id).sort() },
      preview: {
        action: "Promoção",
        summary: `Promoção de ${pct}% em ${fmtInt(products.length)} produto(s), de ${fmtLocal(a.inicio!)} até ${fmtLocal(a.fim!)} (horário de Brasília).`,
        facts: [{ label: "Desconto", value: `${pct}% sobre o preço regular do site` },
          { label: "Início", value: `${fmtLocal(a.inicio!)} (${STORE_TZ}, horário de Brasília)` }, { label: "Término", value: `${fmtLocal(a.fim!)} (${STORE_TZ}, horário de Brasília)` },
          { label: "Duração", value: fmtDuration(startsAt, endsAt) },
          { label: "Margem mínima pedida", value: minMargin == null ? "não informada" : `${minMargin}%` },
          { label: "Produtos / opções de venda", value: `${fmtInt(products.length)} / ${fmtInt(pv.offersAffected)}` },
          { label: "Promoções sobrepostas", value: overlap.length ? overlap.join("; ") : "nenhuma" }],
        table: { caption: "Por opção de venda: preço de referência → preço proposto", columns: cols, rows },
        missing: [],
        conditions: [`Preços e custos lidos em ${fmtStore(now)} (horário de Brasília), para ${fmtStore(pv.at)}; nada foi salvo nem publicado.`,
          "Preço de referência = preço regular do site. O preço proposto usa a mesma conta do checkout (desconto sobre o regular, centavos inteiros).",
          ...(pv.showCost ? [`Margem estimada = (preço proposto − custo vigente − imposto ${taxRate}% − taxa do canal) ÷ preço proposto. Não é lucro líquido.`] : ["Margem não exibida: exige a permissão de custos."]),
          "Promoções não acumulam: em cada produto vale só o maior desconto."],
      },
      blockers, warnings,
    };
  },
};
const pct2 = (ratio: number) => `${(ratio * 100).toLocaleString("pt-BR", { minimumFractionDigits: 1, maximumFractionDigits: 1 })}%`;

// ================================================================== 4. TEXTO DO PRODUTO (AI-05, baixo risco)
/** texto escrito pelo usuário para um campo: sem controle/marcação, espaços colapsados; nunca reescrito */
const plainText = (s: string | undefined, max: number) => (s ? s.replace(/[\u0000-\u001f\u007f​-‏‪-‮⁠-⁤⁦-⁩﻿]/g, "").replace(/<[^>]*>/g, "").replace(/\s+/g, " ").trim().slice(0, max + 1) : "");
const editarInput = z.object({ sku: z.string().max(60).optional(), usar_produto_da_tela: z.boolean().optional(), nome: z.string().max(400).optional(), descricao_curta: z.string().max(1200).optional() }).strict();
const editarTextoProduto: ProposalTool<typeof editarInput> = {
  name: "editar_texto_produto", version: 1, label: "Texto do produto",
  purpose: "PREPARAR (sem executar) a troca do NOME e/ou da DESCRIÇÃO CURTA de UM produto, exatamente com o texto que o usuário escreveu (antes → depois). Não muda preço, estoque, endereço (slug), fotos nem situação.",
  argsHelp: "sku: código escrito pelo usuário OU usar_produto_da_tela: true (\"deste produto\" com o produto aberto na tela); nome: o NOVO nome exatamente como o usuário escreveu (normalmente entre aspas); descricao_curta: a NOVA descrição curta exatamente como escrita. Nunca reescreva, resuma, traduza ou invente texto.",
  permission: { all: ["ai.query", "ai.propose.products", "products.read"] },
  input: editarInput,
  async prepare(ctx, a) {
    const { now, evidence, reprepare } = ctx;
    const sp = a.sku?.trim() ? null : screenProduct(ctx, a.usar_produto_da_tela);
    if (isOutcome(sp)) return sp;
    const sku = a.sku?.trim() || sp?.sku;
    if (!sku) return clarify(["o produto (SKU)"]);
    const nome = plainText(a.nome, 200); const desc = plainText(a.descricao_curta, 300);
    if (!nome && !desc) return clarify(["o novo nome ou a nova descrição curta, escritos exatamente (entre aspas)"]);
    if (nome && (nome.length < 3 || nome.length > 200)) return { kind: "clarify", missing: ["o nome"], message: "O nome precisa ter de 3 a 200 caracteres." };
    if (desc && desc.length > 300) return { kind: "clarify", missing: ["a descrição curta"], message: "A descrição curta pode ter até 300 caracteres." };
    const pii = screenQuestion(`${nome} ${desc}`);
    if (pii.length) return { kind: "clarify", missing: ["o texto"], message: `O texto parece conter dado pessoal (${pii.map((f) => PRIVACY_LABEL[f]).join(", ")}). Texto de produto não deve identificar pessoas.` };
    if (!reprepare) {
      const items: [string, Binding][] = [];
      if (!sp) items.push([`o SKU "${safeData(sku, 40)}"`, bindSku(evidence, sku)]);
      if (nome) items.push(["o novo nome", bindText(evidence, nome, /\bnome\b/i)]);
      if (desc) items.push(["a nova descrição curta", bindText(evidence, desc, /\bdescri[cç][aã]o\b/i)]);
      const issue = unbound(items);
      if (issue) return issue;
    }
    const r = await resolveSku(sku);
    if (r.kind === "none") return { kind: "clarify", missing: ["o SKU"], message: `Não encontrei produto com o código "${safeData(sku, 40)}". Confira o SKU exato.` };
    if (r.kind === "ambiguous") return { kind: "clarify", missing: ["o SKU exato"], message: `O código "${safeData(sku, 40)}" corresponde a mais de um produto. Informe o SKU exato.` };
    const cur = await db.product.findUnique({ where: { id: r.product.id }, select: { id: true, sku: true, name: true, shortDescription: true, status: true, updatedAt: true } });
    if (!cur) return { kind: "clarify", missing: ["o SKU"], message: "O produto não existe mais." };
    const changesName = !!nome && nome !== cur.name; const changesDesc = !!desc && desc !== (cur.shortDescription ?? "");
    if (!changesName && !changesDesc) return { kind: "refuse", message: `O texto pedido é igual ao atual de ${safeData(cur.name)}: nada mudaria.` };
    const warnings: Issue[] = [];
    if (sp) warnings.push(viaScreen(sp.label));
    if (r.via === "alias") warnings.push({ code: "via_alias", message: `Produto identificado pelo código alternativo "${safeData(sku, 40)}" → SKU ${safeData(cur.sku, 40)}.` });
    if (cur.status === "active") warnings.push({ code: "live_text", message: "Produto publicado: o novo texto aparece na loja assim que a ação for executada." });
    const rows: string[][] = [];
    if (changesName) rows.push(["Nome", safeData(cur.name, 200), nome]);
    if (changesDesc) rows.push(["Descrição curta", cur.shortDescription ? safeData(cur.shortDescription, 300) : "— (vazia)", desc]);
    return {
      kind: "ready",
      targets: [{ type: "product", id: cur.id, sku: cur.sku, label: safeData(cur.name) }],
      params: { sku: cur.sku, nome: changesName ? nome : null, descricao_curta: changesDesc ? desc : null },
      observed: { productId: cur.id, name: cur.name, shortDescription: cur.shortDescription ?? null, status: cur.status, updatedAt: cur.updatedAt.toISOString() },
      preview: {
        action: "Texto do produto",
        summary: `Trocar ${[changesName ? "o nome" : "", changesDesc ? "a descrição curta" : ""].filter(Boolean).join(" e ")} de ${safeData(cur.name)} (SKU ${safeData(cur.sku, 40)}).`,
        facts: [{ label: "Produto", value: `${safeData(cur.name)} (SKU ${safeData(cur.sku, 40)})` }, { label: "Situação", value: STATUS_LABEL[cur.status] ?? cur.status },
          { label: "Não muda", value: "endereço (slug), preço, estoque, fotos e situação" }],
        table: { caption: "Antes → depois", columns: ["Campo", "Agora", "Depois"], rows },
        missing: [],
        conditions: [`Texto lido em ${fmtStore(now)} (horário de Brasília). Se o produto for editado por outra pessoa antes da execução, a proposta é cancelada (nada é sobrescrito).`,
          "O texto novo é exatamente o que você escreveu — o assistente não reescreve. Desfazer = uma nova edição (o histórico fica na auditoria)."],
      },
      blockers: [], warnings,
    };
  },
};

// ------------------------------------------------------------------ allowlist (Map: nome → definição)
type AnyTool = ProposalTool<z.ZodTypeAny>;
// ================================================================== 5. PREÇO POR CANAL (AI-06, risco médio)
const precoInput = z.object({ sku: z.string().max(60).optional(), usar_produto_da_tela: z.boolean().optional(), oferta: z.string().max(80).optional(), preco: z.union([z.number(), z.string().max(30)]).optional() }).strict();
const precoCanal: ProposalTool<typeof precoInput> = {
  name: "preco_canal", version: 1, label: "Preço no site",
  purpose: "PREPARAR (sem executar) a troca do PREÇO REGULAR de UMA opção de venda de UM produto no SITE, com o valor exato escrito pelo usuário: antes → depois, margem estimada (com acesso a custo), promoções ativas e limites.",
  argsHelp: "sku: código escrito OU usar_produto_da_tela: true (\"deste produto\" com o produto aberto); oferta: nome da opção de venda (ex.: \"Unidade\", \"Pacote com 100\") se o produto tiver mais de uma; preco: o NOVO preço exatamente como escrito (ex.: \"R$ 49,90\"). Nunca calcule preço a partir de percentuais ou margens.",
  permission: { all: ["ai.query", "ai.propose.prices", "products.read"] },
  input: precoInput,
  async prepare(ctx, a) {
    const { user, now, evidence, reprepare } = ctx;
    const sp = a.sku?.trim() ? null : screenProduct(ctx, a.usar_produto_da_tela);
    if (isOutcome(sp)) return sp;
    const sku = a.sku?.trim() || sp?.sku;
    const missing: string[] = [];
    if (!sku) missing.push("o produto (SKU)");
    if (a.preco === undefined) missing.push("o novo preço (ex.: R$ 49,90)");
    if (missing.length) return clarify(missing);
    const cents = toCents(a.preco);
    if (cents == null) return { kind: "clarify", missing: ["o preço"], message: "Não consegui ler o preço. Escreva o valor em reais, por exemplo: R$ 49,90." };
    if (!reprepare) {
      const items: [string, Binding][] = [[`o preço ${fmtMoney(cents)}`, bindMoney(evidence, cents)]];
      if (!sp) items.unshift([`o SKU "${safeData(sku!, 40)}"`, bindSku(evidence, sku!)]);
      const issue = unbound(items);
      if (issue) return issue;
    }
    const r = await resolveSku(sku!);
    if (r.kind === "none") return { kind: "clarify", missing: ["o SKU"], message: `Não encontrei produto com o código "${safeData(sku!, 40)}". Confira o SKU exato.` };
    if (r.kind === "ambiguous") return { kind: "clarify", missing: ["o SKU exato"], message: `O código "${safeData(sku!, 40)}" corresponde a mais de um produto. Informe o SKU exato.` };
    const p = r.product;
    const offers = await db.productOffer.findMany({ where: { productId: p.id, isActive: true }, orderBy: [{ isDefault: "desc" }, { packQty: "asc" }], select: { id: true, label: true, packQty: true, minQty: true, qtyStep: true } });
    if (!offers.length) return { kind: "refuse", message: `${safeData(p.name)} não tem opção de venda ativa para receber preço. Ative uma na tela de produtos.` };
    const wanted = a.oferta?.trim().toLowerCase();
    const offer = wanted ? offers.find((o) => o.label.toLowerCase() === wanted) : offers.length === 1 ? offers[0] : null;
    if (!offer) return { kind: "clarify", missing: ["a opção de venda"], message: `Para qual opção de venda de ${safeData(p.name)}? ${offers.map((o) => `"${safeData(o.label, 40)}"`).join(", ")}.` };
    const cp = await db.channelPrice.findFirst({ where: { offerId: offer.id, channel: { code: "site" } }, select: { id: true, regularPriceCents: true, promoPriceCents: true, wholesalePriceCents: true, isActive: true, updatedAt: true } });
    if (cp && cp.regularPriceCents === cents) return { kind: "refuse", message: `O preço de ${safeData(p.name)} (${safeData(offer.label, 40)}) já é ${fmtMoney(cents)}: nada mudaria.` };
    const blockers: Issue[] = []; const warnings: Issue[] = [];
    if (cp?.promoPriceCents != null && cents <= cp.promoPriceCents) blockers.push({ code: "below_promo_price", message: `O preço regular precisa ficar acima do preço promocional manual (${fmtMoney(cp.promoPriceCents)}). Ajuste-o na tela de preços antes.` });
    if (cp?.wholesalePriceCents != null && cents <= cp.wholesalePriceCents) blockers.push({ code: "below_wholesale", message: `O preço regular precisa ficar acima do preço de atacado (${fmtMoney(cp.wholesalePriceCents)}). Ajuste-o na tela de preços antes.` });
    const change = cp ? (cents - cp.regularPriceCents) / cp.regularPriceCents : null;
    if (change != null && change < -AI_ACTIONS.maxDiscountPercent / 100) blockers.push({ code: "ai_price_cut_cap", message: `Redução de ${fmtPctSigned(change)}: o assistente só prepara reduções de até ${AI_ACTIONS.maxDiscountPercent}% (decisão do dono). Para mais, use a tela de preços.` });
    if (change != null && change > AI_ACTIONS.maxDiscountPercent / 100) warnings.push({ code: "big_increase", message: `Aumento de ${fmtPctSigned(change)} sobre o preço atual — confira se o valor está certo.` });
    let marginLabel = "não calculada"; let unitCost: number | null = null;
    if (hasPermission(user, "costs.read")) {
      const m = await estimateMargin(user, { offerId: offer.id, channelCode: "site", priceCents: cents, at: now });
      unitCost = m.unitCostCents;
      if (m.profitCents == null) { marginLabel = "desconhecida (sem custo)"; warnings.push({ code: "no_cost", message: `${safeData(p.name)}: sem custo cadastrado — margem desconhecida (não é zero).` }); }
      else {
        marginLabel = m.marginRatio == null ? "—" : pct2(m.marginRatio);
        if (m.profitCents < 0) blockers.push({ code: "loss", message: `Com ${fmtMoney(cents)} o preço fica ABAIXO do custo + encargos (prejuízo de ${fmtMoney(-m.profitCents)} por venda).` });
        else if (m.belowMinimum) warnings.push({ code: "ack:low_margin", message: `margem estimada ${marginLabel} — abaixo do mínimo configurado da loja.` });
      }
    } else warnings.push({ code: "no_cost_access", message: "Margem não calculada: exige a permissão de custos." });
    const promos = await db.promotion.findMany({ where: { publishedAt: { not: null }, isActive: true, startsAt: { lte: now }, OR: [{ endsAt: null }, { endsAt: { gt: now } }], AND: [{ OR: [{ scope: "all" }, { scope: "products", items: { some: { productId: p.id } } }, { scope: "category", categoryId: { not: null } }] }] }, select: { name: true, scope: true, categoryId: true, type: true, value: true } });
    const prodCat = (await db.product.findUnique({ where: { id: p.id }, select: { categoryId: true } }))?.categoryId ?? null;
    const active = promos.filter((x) => x.scope !== "category" || x.categoryId === prodCat);
    if (active.length) warnings.push({ code: "active_promotion", message: `Há promoção ativa neste produto (${active.map((x) => safeData(x.name, 60)).join("; ")}): o desconto passa a valer sobre o NOVO preço regular.` });
    if (sp) warnings.unshift(viaScreen(sp.label));
    if (p.status !== "active") warnings.push({ code: "not_active", message: `${safeData(p.name)}: produto ${STATUS_LABEL[p.status] ?? p.status} — o preço só aparece para o cliente quando ele estiver publicado.` });
    return {
      kind: "ready",
      targets: [{ type: "product", id: p.id, sku: p.sku, label: safeData(p.name) }],
      params: { sku: p.sku, oferta: offer.label, preco: (cents / 100).toFixed(2) },
      observed: { productId: p.id, offerId: offer.id, channelPriceId: cp?.id ?? null, regularPriceCents: cp?.regularPriceCents ?? null, promoPriceCents: cp?.promoPriceCents ?? null,
        wholesalePriceCents: cp?.wholesalePriceCents ?? null, isActive: cp?.isActive ?? null, updatedAt: cp?.updatedAt.toISOString() ?? null, unitCostCents: unitCost },
      preview: {
        action: "Preço no site",
        summary: `Trocar o preço regular de ${safeData(p.name)} (${safeData(offer.label, 40)}) no site para ${fmtMoney(cents)}.`,
        facts: [{ label: "Produto", value: `${safeData(p.name)} (SKU ${safeData(p.sku, 40)})` }, { label: "Opção de venda", value: safeData(offer.label, 40) }, { label: "Canal", value: "site (o Mercado Livre não muda)" }],
        table: { caption: "Antes → depois", columns: ["", "Agora", "Depois"], rows: [["Preço regular", cp ? fmtMoney(cp.regularPriceCents) : "sem preço", fmtMoney(cents)],
          ["Variação", "—", change == null ? "primeiro preço" : fmtPctSigned(change)], ["Margem estimada", "—", marginLabel]] },
        missing: [],
        conditions: [`Preço e custo lidos em ${fmtStore(now)} (horário de Brasília). Se o preço ou o custo mudarem antes da execução, a proposta é cancelada (nada é sobrescrito).`,
          "Preço promocional manual, atacado e faixas por quantidade NÃO mudam. Promoções da central continuam valendo sobre o novo regular.",
          "Margem estimada = (preço − custo − imposto configurado − taxa do canal) ÷ preço; não é lucro líquido."],
      },
      blockers, warnings,
    };
  },
};
const fmtPctSigned = (ratio: number) => `${ratio > 0 ? "+" : ratio < 0 ? "−" : ""}${pct2(Math.abs(ratio))}`;

// ================================================================== 6–8. PEDIDO E ORÇAMENTO (AI-07)
const numberArgP = z.union([z.number().int().positive().max(1e12), z.string().regex(/^#?\d{1,12}$/)]).optional();
const asNumber = (v: number | string) => Number(String(v).replace("#", ""));
/** números de pedido/orçamento ESCRITOS ("pedido 123", "#123", "orçamento 45"), sem negados */
export function docNumberCandidates(text: string, kind: "pedido" | "orcamento"): Set<number> {
  const re = kind === "pedido" ? /(?:pedido|#)\s*(?:n[ºo°.]?\s*)?#?\s*(\d{1,12})\b/gi : /(?:or[cç]amento|#)\s*(?:n[ºo°.]?\s*)?#?\s*(\d{1,12})\b/gi;
  const out = new Set<number>();
  for (const m of text.matchAll(re)) out.add(Number(m[1]));
  return out;
}
const bindDocNumber = (ev: Evidence, n: number, kind: "pedido" | "orcamento"): Binding => {
  for (const t of [ev.current, ...ev.chain]) { const c = docNumberCandidates(t, kind); if (c.size) return c.has(n) ? (c.size === 1 ? "ok" : "ambiguous") : "conflict"; }
  return "absent";
};
const foldTxt = (s: string) => s.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");
const saidWord = (ev: Evidence, re: RegExp) => [ev.current, ...ev.chain].some((t) => re.test(foldTxt(t)));
/** pedido/orçamento ALVO: número escrito, ou o item da TELA quando a pergunta aponta para ele */
async function docTarget<T>(ctx: PrepareCtx, numero: number | string | undefined, fromScreen: boolean | undefined, kind: "pedido" | "orcamento",
  byNumber: (n: number) => Promise<T | null>, byId: (id: string) => Promise<T | null>): Promise<{ doc: T; viaScreen: string | null } | PrepareOutcome> {
  const noun = kind === "pedido" ? "pedido" : "orçamento";
  if (numero !== undefined) {
    const n = asNumber(numero);
    if (!ctx.reprepare) { const b = bindDocNumber(ctx.evidence, n, kind); if (b !== "ok") return unbound([[`o número do ${noun} (#${n})`, b]])!; }
    const doc = await byNumber(n);
    return doc ? { doc, viaScreen: null } : { kind: "clarify", missing: [`o número do ${noun}`], message: `Não encontrei o ${noun} #${n}. Confira o número.` };
  }
  if (fromScreen && !ctx.reprepare) {
    const want = kind === "pedido" ? "pedido" : "orcamento";
    if (ctx.screen?.tipo !== want) return { kind: "clarify", missing: [`o número do ${noun}`], message: `Não há ${noun} aberto na tela. Informe o número.` };
    if (!refersToScreen([ctx.evidence.current, ...ctx.evidence.chain])) return { kind: "clarify", missing: [`o número do ${noun}`], message: `Não ficou claro qual ${noun}. Informe o número ou diga "este ${noun}" com a página dele aberta.` };
    const doc = await byId(ctx.screen.id);
    return doc ? { doc, viaScreen: ctx.screen.label } : { kind: "clarify", missing: [`o número do ${noun}`], message: `O ${noun} da tela não existe mais. Informe o número.` };
  }
  return clarify([`o número do ${noun}`]);
}
const orderSelect = { id: true, number: true, status: true, paidAt: true, totalCents: true, createdAt: true } as const;
const orderByNumber = (n: number) => db.order.findUnique({ where: { number: BigInt(n) }, select: orderSelect });
const orderById = (id: string) => db.order.findUnique({ where: { id }, select: orderSelect });
const ORDER_LABEL = (s: string) => ({ awaiting_payment: "Aguardando pagamento", paid: "Pago", preparing: "Em preparação", shipped: "Enviado", delivered: "Entregue", cancelled: "Cancelado", refunded: "Estornado" } as Record<string, string>)[s] ?? s;
const viaScreenDoc = (label: string): Issue => ({ code: "via_screen", message: `Alvo identificado pelo contexto da tela: ${label}. Confira se é o certo antes de qualquer execução.` });

const STATUS_NEXT = { em_preparacao: "preparing", enviado: "shipped" } as const;
const statusInput = z.object({ numero: numberArgP, usar_pedido_da_tela: z.boolean().optional(), situacao: z.enum(["em_preparacao", "enviado"]).optional() }).strict();
const statusPedido: ProposalTool<typeof statusInput> = {
  name: "status_pedido", version: 1, label: "Situação do pedido",
  purpose: "PREPARAR (sem executar) a mudança OPERACIONAL de UM pedido: marcar \"em preparação\" (pago → em preparação) ou \"enviado\" (com a expedição já registrada). Não cancela, não estorna, não registra transportadora.",
  argsHelp: "numero: número do pedido escrito OU usar_pedido_da_tela: true (\"este pedido\" com o pedido aberto); situacao: em_preparacao | enviado — só a que o usuário pediu.",
  permission: { all: ["ai.query", "ai.propose.orders", "orders.read"] },
  input: statusInput,
  async prepare(ctx, a) {
    const t = await docTarget(ctx, a.numero, a.usar_pedido_da_tela, "pedido", orderByNumber, orderById);
    if (isOutcome(t)) return t;
    if (!a.situacao) return clarify(["a nova situação (em preparação ou enviado)"]);
    if (!ctx.reprepare && !saidWord(ctx.evidence, a.situacao === "enviado" ? /\b(envi|expedi|despach|postad)/ : /\bprepar/))
      return unbound([[`a situação "${a.situacao === "enviado" ? "enviado" : "em preparação"}"`, "absent"]])!;
    const o = t.doc; const next = STATUS_NEXT[a.situacao];
    if (o.status === next) return { kind: "refuse", message: `O pedido #${o.number} já está "${ORDER_LABEL(next)}".` };
    const [shipments, exceptions, hold, [rb]] = await Promise.all([
      db.shipment.count({ where: { orderId: o.id } }), db.paymentException.count({ where: { orderId: o.id, status: "open" } }),
      db.afterSalesRequest.count({ where: { orderId: o.id, type: "cancel", status: { in: [...ACTIVE_AFTER_SALES] } } }),
      db.$queryRaw<{ v: string | null }[]>`SELECT order_refund_fulfillment_block(${o.id}::uuid) AS v`,
    ]);
    const blockers: Issue[] = []; const warnings: Issue[] = [];
    if (!canTransition(o.status, next)) blockers.push({ code: "transition", message: `Não é possível ir de "${ORDER_LABEL(o.status)}" para "${ORDER_LABEL(next)}" (máquina de estados do pedido).` });
    if (exceptions) blockers.push({ code: "payment_exception", message: "Há exceção de pagamento aberta neste pedido: resolva na tela do pedido antes de preparar ou enviar." });
    if (rb?.v) blockers.push({ code: "refund_block", message: "Há estorno deste pedido ainda não concluído: preparação e envio ficam bloqueados até a conciliação." });
    if (next === "shipped" && !shipments) blockers.push({ code: "no_shipment", message: "Registre a expedição (transportadora e rastreio) na tela do pedido antes de marcar como enviado." });
    if (next === "shipped" && hold) blockers.push({ code: "cancel_request", message: "O cliente pediu cancelamento e a solicitação está em andamento: a mercadoria não pode sair." });
    if (next === "shipped") warnings.push({ code: "ack:customer_email", message: "o cliente recebe o e-mail de \"pedido enviado\" logo após a execução (o e-mail não pode ser desfeito)." });
    warnings.push({ code: "no_way_back", message: "A máquina de estados do pedido não permite voltar para a etapa anterior." });
    if (t.viaScreen) warnings.unshift(viaScreenDoc(t.viaScreen));
    return {
      kind: "ready",
      targets: [{ type: "order", id: o.id, sku: "", label: `Pedido #${o.number}` }],
      params: { numero: Number(o.number), situacao: a.situacao },
      observed: { orderId: o.id, number: Number(o.number), status: o.status, shipments, exceptions, refundBlock: !!rb?.v, cancelHold: hold > 0 },
      preview: {
        action: "Situação do pedido",
        summary: `Mudar o pedido #${o.number} de "${ORDER_LABEL(o.status)}" para "${ORDER_LABEL(next)}".`,
        facts: [{ label: "Pedido", value: `#${o.number}` }, { label: "Total", value: fmtMoney(o.totalCents) }, { label: "Feito em", value: fmtStore(o.createdAt) }],
        table: { caption: "Antes → depois", columns: ["", "Agora", "Depois"], rows: [["Situação", ORDER_LABEL(o.status), ORDER_LABEL(next)]] },
        missing: [], link: { label: `Abrir o pedido #${o.number}`, href: `/admin/pedidos/${o.id}` },
        conditions: ["Sem dados do cliente nesta prévia. Na execução o servidor revalida tudo com o pedido travado (exceções, estorno pendente, expedição, cancelamento solicitado)."],
      },
      blockers, warnings,
    };
  },
};

const cancelInput = z.object({ numero: numberArgP, usar_pedido_da_tela: z.boolean().optional() }).strict();
const cancelarPedido: ProposalTool<typeof cancelInput> = {
  name: "cancelar_pedido", version: 1, label: "Cancelar pedido",
  purpose: "PREPARAR a PRÉVIA do cancelamento de UM pedido (o que aconteceria: reserva liberada, cobrança encerrada, e-mail ao cliente). O assistente NUNCA executa cancelamento (decisão do dono): a pessoa cancela na tela do pedido.",
  argsHelp: "numero: número do pedido escrito OU usar_pedido_da_tela: true (\"este pedido\").",
  permission: { all: ["ai.query", "ai.propose.orders", "orders.read"] },
  input: cancelInput,
  async prepare(ctx, a) {
    const t = await docTarget(ctx, a.numero, a.usar_pedido_da_tela, "pedido", orderByNumber, orderById);
    if (isOutcome(t)) return t;
    const o = t.doc;
    // MESMAS condições do cancelamento real do painel (`cancelOrderPayment`): qualquer cobrança com criação não confirmada
    // bloqueia; sessões do Checkout Pro (a forma de pagamento da loja) acompanhadas; só a cobrança DIRETA pendente é
    // encerrada no provedor (a do Checkout Pro segue pela sessão)
    const [reservations, unconfirmed, pendingDirect, sessions] = await Promise.all([
      db.stockReservation.count({ where: { orderId: o.id, status: "active" } }),
      db.payment.count({ where: { orderId: o.id, creationStatus: { in: ["requesting", "unknown"] } } }),
      db.payment.findFirst({ where: { orderId: o.id, status: { in: ["pending", "in_analysis"] }, creationStatus: "created", checkoutSessionId: null }, select: { method: true } }),
      db.checkoutSession.findMany({ where: { orderId: o.id, state: { in: [...BLOCKING_SESSION_STATES] } }, orderBy: { createdAt: "asc" }, select: { state: true } }),
    ]);
    const blockers: Issue[] = []; const warnings: Issue[] = [];
    if (o.status === "paid" || o.status === "preparing") blockers.push({ code: "paid", message: "Pedido PAGO: cancelar exige estorno do pagamento, que o assistente não executa. Use a tela do pedido." });
    else if (o.status !== "awaiting_payment") blockers.push({ code: "status", message: `Pedido "${ORDER_LABEL(o.status)}" não pode ser cancelado por aqui (máquina de estados).` });
    if (unconfirmed) blockers.push({ code: "unknown_charge", message: "A cobrança deste pedido tem resultado ainda não confirmado: a tela do pedido recusa o cancelamento até a conciliação." });
    if (sessions.some((x) => x.state === "creating" || x.state === "unknown"))
      blockers.push({ code: "unknown_checkout", message: "O pagamento pelo Mercado Pago (Checkout Pro) deste pedido ainda não foi confirmado: a tela do pedido recusa o cancelamento até “Verificar no Mercado Pago”." });
    warnings.push({ code: "customer_email", message: "O cliente recebe e-mail de pedido cancelado." });
    if (sessions.length) warnings.push({ code: "best_effort", message: "O link de pagamento do Mercado Pago recebe pedido de fim de vigência e as cobranças pendentes, de cancelamento — por melhor esforço, com consulta de volta (nada é dado como encerrado sem a consulta). Se o cliente pagar mesmo assim, o sistema registra como exceção (pagamento em pedido cancelado)." });
    else if (pendingDirect) warnings.push({ code: "best_effort", message: "A cobrança pendente é encerrada no provedor por melhor esforço: se o cliente pagar mesmo assim, o sistema registra como exceção (pagamento em pedido cancelado)." });
    const methodLabel = (m: string) => paymentMethodLabels[m]?.label ?? m;
    const chargeRow = [sessions.length ? "Mercado Pago (Checkout Pro) — fim da vigência do link pedido e consulta de volta (melhor esforço)" : "",
      pendingDirect ? `${methodLabel(pendingDirect.method)} pendente — encerrada no provedor (melhor esforço)` : ""].filter(Boolean).join("; ") || "nenhuma cobrança pendente a encerrar";
    if (t.viaScreen) warnings.unshift(viaScreenDoc(t.viaScreen));
    return {
      kind: "ready",
      targets: [{ type: "order", id: o.id, sku: "", label: `Pedido #${o.number}` }],
      params: { numero: Number(o.number) },
      observed: { orderId: o.id, status: o.status, reservations, unconfirmedCharges: unconfirmed, pendingDirectCharge: pendingDirect?.method ?? null, checkoutSessions: sessions.map((x) => x.state) },
      preview: {
        action: "Cancelar pedido (prévia — feito na tela do pedido)",
        summary: `Prévia do cancelamento do pedido #${o.number} (${ORDER_LABEL(o.status)}).`,
        facts: [{ label: "Pedido", value: `#${o.number}` }, { label: "Total", value: fmtMoney(o.totalCents) }],
        table: { caption: "O que aconteceria ao cancelar", columns: ["Efeito", "Detalhe"], rows: [["Situação", `${ORDER_LABEL(o.status)} → Cancelado`], ["Reservas de estoque liberadas", fmtInt(reservations)],
          ["Cobrança", chargeRow], ["Cliente", "recebe e-mail de cancelamento"]] },
        missing: [], link: { label: `Abrir o pedido #${o.number} para cancelar`, href: `/admin/pedidos/${o.id}` },
        conditions: ["Esta é só uma prévia: o cancelamento é irreversível e feito pela pessoa na tela do pedido, que revalida tudo com o pedido travado."],
      },
      blockers, warnings,
    };
  },
};

const ETAPA_NEXT = { em_analise: "in_progress", recusado: "rejected" } as const;
const QUOTE_LABEL = (s: string) => ({ new_: "Novo", in_progress: "Em análise", sent: "Enviado ao cliente", accepted: "Aceito", rejected: "Recusado", expired: "Expirado", converted: "Virou pedido" } as Record<string, string>)[s] ?? s;
const quoteSelect = { id: true, number: true, status: true, kind: true, updatedAt: true, createdAt: true } as const;
const etapaInput = z.object({ numero: numberArgP, usar_orcamento_da_tela: z.boolean().optional(), etapa: z.enum(["em_analise", "recusado"]).optional() }).strict();
const etapaOrcamento: ProposalTool<typeof etapaInput> = {
  name: "etapa_orcamento", version: 1, label: "Etapa do orçamento",
  purpose: "PREPARAR (sem executar) a mudança INTERNA da etapa de UM orçamento ou pedido de manutenção: colocar \"em análise\" ou marcar \"recusado\" (decisões sem efeito externo). Não envia ao cliente, não aceita, não converte em pedido.",
  argsHelp: "numero: número do orçamento escrito OU usar_orcamento_da_tela: true (\"este orçamento\"); etapa: em_analise | recusado — só a que o usuário pediu.",
  permission: { all: ["ai.query", "ai.propose.quotes", "quotes.write"] },
  input: etapaInput,
  async prepare(ctx, a) {
    const t = await docTarget(ctx, a.numero, a.usar_orcamento_da_tela, "orcamento",
      (n) => db.quote.findUnique({ where: { number: BigInt(n) }, select: quoteSelect }), (id) => db.quote.findUnique({ where: { id }, select: quoteSelect }));
    if (isOutcome(t)) return t;
    if (!a.etapa) return clarify(["a nova etapa (em análise ou recusado)"]);
    if (!ctx.reprepare && !saidWord(ctx.evidence, a.etapa === "recusado" ? /\brecus/ : /\banalis/)) return unbound([[`a etapa "${a.etapa === "recusado" ? "recusado" : "em análise"}"`, "absent"]])!;
    const q = t.doc; const next = ETAPA_NEXT[a.etapa];
    if (q.status === next) return { kind: "refuse", message: `O orçamento #${q.number} já está "${QUOTE_LABEL(next)}".` };
    const blockers: Issue[] = []; const warnings: Issue[] = [];
    if (!canQuoteTransition(q.status, next)) blockers.push({ code: "transition", message: `Não é possível ir de "${QUOTE_LABEL(q.status)}" para "${QUOTE_LABEL(next)}".` });
    if (next === "rejected") warnings.push({ code: "reversible", message: "Recusar é uma decisão interna (sem e-mail ao cliente) e pode ser reconsiderada: o orçamento volta para análise." });
    if (t.viaScreen) warnings.unshift(viaScreenDoc(t.viaScreen));
    return {
      kind: "ready",
      targets: [{ type: "quote", id: q.id, sku: "", label: `Orçamento #${q.number}` }],
      params: { numero: Number(q.number), etapa: a.etapa },
      observed: { quoteId: q.id, number: Number(q.number), status: q.status, updatedAt: q.updatedAt.toISOString() },
      preview: {
        action: "Etapa do orçamento",
        summary: `Mudar o orçamento #${q.number} (${q.kind === "maintenance" ? "manutenção" : "produtos"}) de "${QUOTE_LABEL(q.status)}" para "${QUOTE_LABEL(next)}".`,
        facts: [{ label: "Orçamento", value: `#${q.number}` }, { label: "Tipo", value: q.kind === "maintenance" ? "manutenção" : "produtos" }, { label: "Criado em", value: fmtStore(q.createdAt) }],
        table: { caption: "Antes → depois", columns: ["", "Agora", "Depois"], rows: [["Etapa", QUOTE_LABEL(q.status), QUOTE_LABEL(next)]] },
        missing: [], link: { label: `Abrir o orçamento #${q.number}`, href: `/admin/orcamentos/${q.id}` },
        conditions: ["Sem dados do cliente nesta prévia. Se a etapa mudar por outra pessoa antes da execução, a proposta é cancelada."],
      },
      blockers, warnings,
    };
  },
};

const ALL: AnyTool[] = [rascunhoProduto, entradaEstoque, promocao, editarTextoProduto, precoCanal, statusPedido, cancelarPedido, etapaOrcamento] as unknown as AnyTool[];

const CATALOG: ReadonlyMap<string, AnyTool> = new Map(ALL.map((t) => [t.name, Object.freeze(t)]));
export const PROPOSAL_TOOL_NAMES: readonly string[] = Object.freeze(ALL.map((t) => t.name));

export const proposalToolAllowed = (u: Pick<SessionUser, "permissions">, t: Pick<AnyTool, "permission">) => t.permission.all.every((p) => hasPermission(u, p));
/** Ferramentas de proposta que ESTE usuário pode usar (as únicas oferecidas ao modelo). */
export const proposalToolsFor = (u: SessionUser) => ALL.filter((t) => proposalToolAllowed(u, t));
/** Busca segura por nome: só string simples da allowlist (nunca propriedade herdada). */
export function getProposalTool(name: unknown): AnyTool | null {
  if (typeof name !== "string" || !/^[a-z_]{3,40}$/.test(name)) return null;
  return CATALOG.get(name) ?? null;
}
