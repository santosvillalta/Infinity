/**
 * PLANILHA DE PRODUTOS — colunas e leitura das células, sem banco (docs/03-funcionalidades/IMPORTAR_PRODUTOS_PLANILHA.md §3).
 *  - uma linha por OPÇÃO de venda: chave = SKU + quantidade por pacote; preço é do pacote, custo é de UMA peça;
 *  - célula vazia = não mexer (nada se apaga pela planilha);
 *  - dinheiro pela regra estrita de `fromDecimal` (R-144: "1.234" é recusado); medidas em cm (o banco guarda mm);
 *  - texto que começa com `=`, `+`, `-`, `@` é recusado (o apóstrofo que a exportação põe é tirado — `stripFormulaGuard`).
 */
import { fromDecimal } from "@/lib/money";
import { looksLikeFormula, stripFormulaGuard } from "@/lib/csv";
import { hasControlChars } from "@/lib/text";
import { skuSchema } from "@/modules/products/products.schema";
import { quantityLimits } from "@config/quantity-limits";

export type ColumnKey = "sku" | "nome" | "categoria" | "marca" | "qtd_por_pacote" | "preco_site" | "custo_por_peca" | "estoque_contado"
  | "peso_g" | "altura_cm" | "largura_cm" | "comprimento_cm" | "gtin" | "resumo" | "garantia" | "prazo_dias" | "estoque_minimo" | "forma_de_venda"
  | "situacao" | "estoque_atual";

/** Ordem do arquivo baixado. `info` = só informação: vem no download e é ignorada na volta. `cost` = sai só para quem vê custos. */
export const CATALOG_COLUMNS: { key: ColumnKey; help: string; example: string; info?: true; cost?: true }[] = [
  { key: "sku", help: "Código do produto (chave). Código novo = produto novo; código existente = alteração.", example: "EXEMPLO-APAGUE" },
  { key: "nome", help: "Nome do produto (obrigatório no produto novo).", example: "Lâmpada SMD de exemplo" },
  { key: "categoria", help: "Nome de uma categoria que já existe no painel.", example: "" },
  { key: "marca", help: "Nome de uma marca que já existe no painel.", example: "" },
  { key: "qtd_por_pacote", help: "Peças em cada opção de venda (1, 100, 500…). Vazio = 1.", example: "100" },
  { key: "preco_site", help: "Preço do PACOTE inteiro no site, em reais (ex.: 89,90).", example: "89,90" },
  { key: "custo_por_peca", help: "Custo de UMA peça, em reais (ex.: 0,35). Kit não tem custo próprio.", example: "0,35", cost: true },
  { key: "estoque_contado", help: "Contagem real, em peças. A loja registra a diferença como ajuste, com histórico. Vazio = não mexe.", example: "" },
  { key: "peso_g", help: "Peso em gramas (para o frete).", example: "250" },
  { key: "altura_cm", help: "Altura em centímetros (aceita 1 casa: 3,5).", example: "3" },
  { key: "largura_cm", help: "Largura em centímetros.", example: "10" },
  { key: "comprimento_cm", help: "Comprimento em centímetros.", example: "15" },
  { key: "gtin", help: "Código de barras (8, 12, 13 ou 14 dígitos). Para digitar um novo, formate a coluna como Texto no Excel.", example: "" },
  { key: "resumo", help: "Resumo do produto (texto simples).", example: "" },
  { key: "garantia", help: "Texto da garantia.", example: "" },
  { key: "prazo_dias", help: "Dias para despachar.", example: "" },
  { key: "estoque_minimo", help: "Abaixo disto o painel avisa estoque baixo.", example: "" },
  { key: "forma_de_venda", help: "direta, orcamento ou ambas.", example: "ambas" },
  { key: "situacao", help: "Só informação: na loja, rascunho, fora da loja ou arquivado. Muda só na tela do produto.", example: "", info: true },
  { key: "estoque_atual", help: "Só informação: estoque hoje. Para mudar, use estoque_contado.", example: "", info: true },
];
const KEYS = new Set<string>(CATALOG_COLUMNS.map((c) => c.key));
export const EXAMPLE_SKU = "EXEMPLO-APAGUE";

export type SaleModeValue = "direct" | "quote" | "both";
export const SALE_MODE_CELL: Record<SaleModeValue, string> = { direct: "direta", quote: "orcamento", both: "ambas" };

/** Campos do PRODUTO (iguais em todas as linhas do mesmo SKU). Chave = nome no banco (`products`). */
export type ProductFields = {
  name?: string; categoryName?: string; brandName?: string; gtin?: string;
  /** o código de barras como o Excel o salvou ("7,89123E+12"): só serve para conferir com o atual (M2) */ gtinExcel?: string;
  shortDescription?: string; warrantyText?: string;
  leadTimeDays?: number; stockMin?: number; saleMode?: SaleModeValue; weightGrams?: number; heightMm?: number; widthMm?: number; lengthMm?: number;
  costCents?: number; counted?: number;
};
export const PRODUCT_FIELD_COLUMN: Record<keyof ProductFields, ColumnKey> = {
  name: "nome", categoryName: "categoria", brandName: "marca", gtin: "gtin", gtinExcel: "gtin", shortDescription: "resumo", warrantyText: "garantia", leadTimeDays: "prazo_dias",
  stockMin: "estoque_minimo", saleMode: "forma_de_venda", weightGrams: "peso_g", heightMm: "altura_cm", widthMm: "largura_cm", lengthMm: "comprimento_cm",
  costCents: "custo_por_peca", counted: "estoque_contado",
};

export type CellError = { column: ColumnKey; message: string };
export type SheetRow = {
  /** `sku` só quando válido; `skuTyped` = o que veio na célula (para mostrar na linha com erro) */
  line: number; sku: string; skuTyped: string; packQty: number | null; priceCents?: number; product: ProductFields;
  /** colunas só de informação, como vieram (a prévia avisa se mudaram) */
  info: { situacao?: string; estoque_atual?: string };
  errors: CellError[];
};

/** Cabeçalho → posição de cada coluna. Coluna desconhecida ou repetida é erro do arquivo (um "preco" digitado errado nunca é ignorado em silêncio). */
export function readHeader(header: string[]): Map<ColumnKey, number> {
  const index = new Map<ColumnKey, number>();
  const unknown: string[] = [];
  header.forEach((raw, i) => {
    const h = raw.trim().toLowerCase();
    if (!h) return;
    if (!KEYS.has(h)) { unknown.push(raw.trim().slice(0, 40)); return; }
    if (index.has(h as ColumnKey)) throw new SheetError(`A coluna “${h}” aparece duas vezes no cabeçalho.`);
    index.set(h as ColumnKey, i);
  });
  if (unknown.length) throw new SheetError(`Coluna(s) desconhecida(s): ${unknown.join(", ")}. Use o modelo baixado do painel (os nomes das colunas não podem mudar).`);
  if (!index.has("sku")) throw new SheetError("Falta a coluna “sku” no cabeçalho. Use o modelo baixado do painel.");
  return index;
}
export class SheetError extends Error { constructor(message: string) { super(message); this.name = "SheetError"; } }

/** B4 da revisão do #115: tetos de bom senso (as colunas do banco são `Int`): valor absurdo é ERRO na prévia, nunca erro de banco. */
export const MAX_MONEY_CENTS = 100_000_000;   // R$ 1.000.000,00
export const MAX_INT = 1_000_000_000;

/** "7,89123E+12": o jeito que o Excel mostra (e salva no CSV) um número de 13 dígitos — os últimos dígitos se perdem. */
const EXCEL_SCIENTIFIC = /^(\d)(?:[.,](\d+))?e\+?(\d{1,2})$/i;

/**
 * M2 da revisão do #115: o código de barras `gtin` (BigInt, sem zeros à esquerda) cabe na notação do Excel `raw`? Só então a planilha
 * "não mexe" nele; senão é erro (o Excel jogou fora os dígitos e não dá para saber qual era o código).
 */
export function excelGtinMatches(gtin: string, raw: string): boolean {
  const m = EXCEL_SCIENTIFIC.exec(raw.trim());
  if (!m || !/^\d+$/.test(gtin)) return false;
  const digits = `${m[1]}${m[2] ?? ""}`; const exp = Number(m[3]);
  const g = BigInt(gtin);
  if (g.toString().length !== exp + 1 || digits.length > exp + 1) return false;
  const unit = BigInt(10) ** BigInt(exp + 1 - digits.length);
  const diff = g - BigInt(digits) * unit;
  return (diff < BigInt(0) ? -diff : diff) * BigInt(2) <= unit;
}

/** Uma linha do CSV → valores tipados + erros por coluna. Nada aqui consulta o banco. */
export function parseSheetRow(cells: string[], index: Map<ColumnKey, number>, line: number): SheetRow {
  const errors: CellError[] = [];
  const get = (k: ColumnKey) => { const i = index.get(k); return i === undefined ? "" : (cells[i] ?? "").trim(); };
  const fail = (column: ColumnKey, message: string) => { errors.push({ column, message }); return undefined; };

  const text = (k: ColumnKey, min: number, max: number) => {
    const raw = get(k);
    if (!raw) return undefined;
    const s = stripFormulaGuard(raw);
    if (s === raw && looksLikeFormula(s)) return fail(k, "começa com =, +, - ou @ (o Excel trataria como fórmula). Tire o símbolo do início.");
    if (hasControlChars(s.replace(/\r?\n/g, ""))) return fail(k, "tem caracteres de controle invisíveis.");
    if (s.length < min) return fail(k, `precisa ter pelo menos ${min} caracteres.`);
    if (s.length > max) return fail(k, `passa de ${max} caracteres.`);
    return s;
  };
  const money = (k: ColumnKey) => {
    const raw = get(k);
    if (!raw) return undefined;
    let c: number;
    try { c = fromDecimal(raw); } catch { return fail(k, `“${raw.slice(0, 20)}” não é um valor em reais sem dúvida. Use vírgula para os centavos (ex.: 1234,56).`); }
    if (c <= 0) return fail(k, "precisa ser maior que zero (para não mexer, deixe a célula vazia).");
    if (c > MAX_MONEY_CENTS) return fail(k, "acima de R$ 1.000.000,00 — confira o valor.");
    return c;
  };
  const int = (k: ColumnKey, min: number, maxValue = MAX_INT) => {
    const raw = get(k);
    if (!raw) return undefined;
    if (!/^\d+$/.test(raw) && !/^\d{1,3}(\.\d{3})+$/.test(raw)) return fail(k, `“${raw.slice(0, 20)}” não é um número inteiro.`);
    const n = Number(raw.replace(/\./g, ""));
    if (!Number.isSafeInteger(n) || n < min || n > maxValue) return fail(k, `precisa ser um número inteiro de ${min} até ${maxValue}.`);
    return n;
  };
  const cm = (k: ColumnKey) => {
    const raw = get(k);
    if (!raw) return undefined;
    if (!/^\d{1,5}([.,]\d)?$/.test(raw)) return fail(k, `“${raw.slice(0, 20)}” não é uma medida em centímetros (ex.: 3 ou 3,5).`);
    const mm = Math.round(Number(raw.replace(",", ".")) * 10);
    return mm > 0 ? mm : fail(k, "precisa ser maior que zero.");
  };

  const skuRaw = get("sku").toUpperCase();
  let sku = "";
  if (!skuRaw) fail("sku", "está vazio.");
  else if (skuRaw === EXAMPLE_SKU) fail("sku", "é a linha de exemplo do modelo: apague esta linha antes de enviar.");
  else if (!skuSchema.safeParse(skuRaw).success) fail("sku", "use só letras maiúsculas, números e hífen (2 a 40 caracteres).");
  else sku = skuRaw;

  const gtinRaw = get("gtin");
  let gtin: string | undefined; let gtinExcel: string | undefined;
  if (gtinRaw) {
    // notação do Excel: decidida no serviço (bate com o código atual = não mexe; senão erro) — M2 da revisão do #115
    if (EXCEL_SCIENTIFIC.test(gtinRaw)) gtinExcel = gtinRaw;
    else if (/e\+?\d/i.test(gtinRaw) || /[.,]/.test(gtinRaw)) fail("gtin", "o Excel converteu o código de barras em número. Formate a coluna como Texto e digite de novo.");
    // tamanho exato (8, 12, 13 ou 14) conferido no serviço, depois de reconhecer o zero que o Excel tira do começo (N1; R3: GTIN-8 → 6–7)
    else if (!/^\d{6,14}$/.test(gtinRaw)) fail("gtin", "o código de barras tem 8, 12, 13 ou 14 dígitos.");
    else gtin = gtinRaw;
  }
  const modeRaw = get("forma_de_venda").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
  const saleMode = !modeRaw ? undefined : (Object.entries(SALE_MODE_CELL).find(([, v]) => v === modeRaw)?.[0] as SaleModeValue | undefined)
    ?? fail("forma_de_venda", "use direta, orcamento ou ambas.");

  const product: ProductFields = {
    name: text("nome", 3, 200), categoryName: text("categoria", 1, 100), brandName: text("marca", 1, 100), gtin, gtinExcel,
    shortDescription: text("resumo", 1, 5000), warrantyText: text("garantia", 1, 5000),
    leadTimeDays: int("prazo_dias", 1), stockMin: int("estoque_minimo", 0), saleMode,
    weightGrams: int("peso_g", 1), heightMm: cm("altura_cm"), widthMm: cm("largura_cm"), lengthMm: cm("comprimento_cm"),
    costCents: money("custo_por_peca"), counted: int("estoque_contado", 0),
  };
  for (const k of Object.keys(product) as (keyof ProductFields)[]) if (product[k] === undefined) delete product[k];
  const info: SheetRow["info"] = {};
  if (get("situacao")) info.situacao = get("situacao");
  if (get("estoque_atual")) info.estoque_atual = get("estoque_atual");
  return { line, sku, skuTyped: skuRaw.slice(0, 40), packQty: int("qtd_por_pacote", 1, quantityLimits.maxPackQty) ?? null, priceCents: money("preco_site"), product, info, errors };
}

// ------------------------------------------------------------------ formatação (download e prévia)
export const moneyCell = (cents: number | null | undefined) => (cents == null ? "" : (cents / 100).toFixed(2).replace(".", ","));
export const cmCell = (mm: number | null | undefined) => (mm == null ? "" : String(mm / 10).replace(".", ","));
export const intCell = (n: number | null | undefined) => (n == null ? "" : String(n));
export const offerLabel = (packQty: number) => (packQty === 1 ? "Unidade" : `${packQty.toLocaleString("pt-BR")} unidades`);
