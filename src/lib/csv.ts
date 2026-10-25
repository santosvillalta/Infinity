/**
 * CSV das planilhas do painel (docs/03-funcionalidades/IMPORTAR_PRODUTOS_PLANILHA.md §2 e §5):
 *  - LEITURA RFC 4180 (aspas, aspas dobradas, quebra de linha dentro de aspas), separador `;` (Excel em português) ou `,`,
 *    texto em UTF-8 ou — quando não é UTF-8 válido — Windows-1252, que é o "CSV" que o Excel em português salva;
 *  - limites ANTES de ler tudo (tamanho, linhas, colunas, célula);
 *  - ESCRITA para o Excel: BOM UTF-8 (acentos), `;` e célula de texto que começa com `=`, `+`, `-`, `@`, tab ou retorno sai com
 *    apóstrofo na frente (injeção de fórmula, OWASP "CSV Injection"); número puro não é tocado.
 */
import { ValidationError } from "./errors";

export const CSV_LIMITS = { maxBytes: 1_000_000, maxRows: 2_000, maxColumns: 40, maxCell: 5_000 } as const;
export type CsvLimits = { maxBytes: number; maxRows: number; maxColumns: number; maxCell: number };

/** Bytes → texto: UTF-8 estrito (com ou sem BOM); senão Windows-1252 ("Lâmpada" nunca vira "LÃ¢mpada"). */
export function decodeCsvBytes(bytes: Uint8Array, limits: CsvLimits = CSV_LIMITS): string {
  if (bytes.byteLength > limits.maxBytes) throw new ValidationError(`Arquivo acima de ${Math.round(limits.maxBytes / 1_000_000)} MB.`, "file");
  let text: string;
  try { text = new TextDecoder("utf-8", { fatal: true }).decode(bytes); }
  catch { text = new TextDecoder("windows-1252").decode(bytes); }
  return text.replace(/^﻿/, "");
}

/** Uma linha lida: o número dela como o Excel mostra (o cabeçalho é a linha 1) e as células, sem espaços nas pontas. */
export type CsvRecord = { line: number; cells: string[] };

/**
 * Texto → cabeçalho + linhas. Separador: o que aparece mais no cabeçalho (`;` ganha no empate). Linhas inteiramente vazias são
 * puladas (a numeração continua igual à do Excel). Aspas sem fechar = erro (nunca "adivinha" onde a célula acaba).
 */
export function parseCsv(text: string, limits: CsvLimits = CSV_LIMITS): { header: string[]; records: CsvRecord[]; separator: ";" | "," } {
  const src = text.replace(/^﻿/, "");
  const firstLine = src.slice(0, src.search(/\r?\n|$/));
  const separator = (firstLine.split(",").length > firstLine.split(";").length ? "," : ";") as ";" | ",";
  const raw: string[][] = [];
  let row: string[] = []; let cell = ""; let quoted = false; let i = 0;
  const pushCell = () => {
    if (cell.length > limits.maxCell) throw new ValidationError(`Linha ${raw.length + 1}: célula com mais de ${limits.maxCell} caracteres.`, "file");
    row.push(cell); cell = "";
    if (row.length > limits.maxColumns) throw new ValidationError(`Linha ${raw.length + 1}: mais de ${limits.maxColumns} colunas.`, "file");
  };
  const pushRow = () => {
    pushCell(); raw.push(row); row = [];
    if (raw.length > limits.maxRows + 1) throw new ValidationError(`A planilha passa de ${limits.maxRows} linhas. Divida em arquivos menores.`, "file");
  };
  while (i < src.length) {
    const ch = src[i];
    if (quoted) {
      if (ch === "\"") { if (src[i + 1] === "\"") { cell += "\""; i += 2; continue; } quoted = false; i++; continue; }
      cell += ch; i++; continue;
    }
    if (ch === "\"" && cell.length === 0) { quoted = true; i++; continue; }
    if (ch === separator) { pushCell(); i++; continue; }
    if (ch === "\r" || ch === "\n") { pushRow(); i += ch === "\r" && src[i + 1] === "\n" ? 2 : 1; continue; }
    cell += ch; i++;
  }
  if (quoted) throw new ValidationError(`Linha ${raw.length + 1}: aspas abertas e não fechadas.`, "file");
  if (cell.length > 0 || row.length > 0) pushRow();
  const records = raw.map((cells, idx) => ({ line: idx + 1, cells: cells.map((c) => c.trim()) }));
  const [head, ...rest] = records;
  if (!head || head.cells.every((c) => c === "")) throw new ValidationError("Arquivo vazio ou sem cabeçalho.", "file");
  // autorrevisão (A2): célula a MAIS que o cabeçalho = valor deslocado ("12,50" sem aspas num arquivo com `,`) — nunca grava o valor do lado.
  // A MENOS é aceito (as que faltam ficam vazias = "não mexer")
  const over = rest.find((r) => r.cells.length > head.cells.length);
  if (over) throw new ValidationError(`Linha ${over.line} tem ${over.cells.length} colunas e o cabeçalho tem ${head.cells.length}: provavelmente um número com vírgula sem aspas ou o separador errado. Salve de novo pelo Excel como CSV.`, "file");
  return { header: head.cells, records: rest.filter((r) => r.cells.some((c) => c !== "")), separator };
}

const FORMULA_START = /^[=+\-@\t\r]/;
const PLAIN_NUMBER = /^-?\d+([.,]\d+)*$/;

/** Texto que o Excel executaria como fórmula (começa com `=`, `+`, `-`, `@`, tab ou retorno e não é número puro). */
export const looksLikeFormula = (s: string) => FORMULA_START.test(s) && !PLAIN_NUMBER.test(s);

/** Célula de texto que o Excel executaria como fórmula ganha um apóstrofo na frente. Número puro ("-5", "1.234,56") fica igual. */
export function neutralizeFormula(s: string): string {
  return looksLikeFormula(s) ? `'${s}` : s;
}

/** Na volta: o apóstrofo que a exportação pôs na frente de `=`, `+`, `-`, `@` sai (o texto original volta). */
export function stripFormulaGuard(s: string): string {
  return /^'[=+\-@\t\r]/.test(s) ? s.slice(1) : s;
}

export type CsvCell = string | number | null | undefined;

/** Linhas → CSV para o Excel em português: BOM, `;`, CRLF, aspas quando preciso, fórmula neutralizada. */
export function toCsv(rows: CsvCell[][], separator: ";" | "," = ";"): string {
  const enc = (v: CsvCell) => {
    if (v === null || v === undefined) return "";
    const s = typeof v === "number" ? String(v) : neutralizeFormula(v);
    return /["\r\n]/.test(s) || s.includes(separator) || s.startsWith("'") ? `"${s.replace(/"/g, "\"\"")}"` : s;
  };
  return `﻿${rows.map((r) => r.map(enc).join(separator)).join("\r\n")}\r\n`;
}
