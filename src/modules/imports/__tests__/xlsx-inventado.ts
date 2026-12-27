/** Monta um `.xlsx` mínimo em memória, com vendas INVENTADAS no layout do relatório (título, cabeçalho na linha 6, pacotes com linha-mãe). */
import { deflateRawSync } from "node:zlib";

export function zip(entries: Record<string, string | Buffer>): Buffer {
  const locals: Buffer[] = []; const central: Buffer[] = []; let offset = 0;
  for (const [name, content] of Object.entries(entries)) {
    const raw = Buffer.from(content); const data = deflateRawSync(raw); const n = Buffer.from(name);
    const l = Buffer.alloc(30); l.writeUInt32LE(0x04034b50, 0); l.writeUInt16LE(8, 8); l.writeUInt32LE(data.length, 18); l.writeUInt32LE(raw.length, 22); l.writeUInt16LE(n.length, 26);
    const c = Buffer.alloc(46); c.writeUInt32LE(0x02014b50, 0); c.writeUInt16LE(8, 10); c.writeUInt32LE(data.length, 20); c.writeUInt32LE(raw.length, 24); c.writeUInt16LE(n.length, 28); c.writeUInt32LE(offset, 42);
    locals.push(l, n, data); central.push(c, n); offset += l.length + n.length + data.length;
  }
  const dir = Buffer.concat(central);
  const end = Buffer.alloc(22); end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(central.length / 2, 8); end.writeUInt16LE(central.length / 2, 10); end.writeUInt32LE(dir.length, 12); end.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, dir, end]);
}

export type Cell = string | number | undefined;
const colName = (i: number): string => (i >= 26 ? colName(Math.floor(i / 26) - 1) : "") + String.fromCharCode(65 + (i % 26));
const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

export function xlsx(rows: Cell[][], extra: Record<string, string> = {}): Buffer {
  const strings: string[] = [];
  const sheet = rows.map((r, i) => `<row r="${i + 1}">${r.map((v, c) => {
    if (v === undefined || v === "") return "";
    const ref = `${colName(c)}${i + 1}`;
    if (typeof v === "number") return `<c r="${ref}"><v>${v}</v></c>`;
    strings.push(v); return `<c r="${ref}" t="s"><v>${strings.length - 1}</v></c>`;
  }).join("")}</row>`).join("");
  return zip({
    "xl/worksheets/sheet1.xml": `<?xml version="1.0" encoding="UTF-8"?><worksheet><sheetData>${sheet}</sheetData></worksheet>`,
    "xl/sharedStrings.xml": `<?xml version="1.0" encoding="UTF-8"?><sst>${strings.map((s) => `<si><t>${esc(s)}</t></si>`).join("")}</sst>`,
    ...extra,
  });
}

/** Dados de comprador INVENTADOS nas colunas 27 em diante: nunca podem sair do leitor. */
export const COMPRADOR = "COMPRADOR-INVENTADO";
export type Venda = { numero: string; data?: string; estado?: string; unidades?: number; receita?: number; tarifa?: number; bonus?: number; envioRecebido?: number; envioPago?: number; reembolso?: number; total?: number; sku?: string; titulo?: string; variacao?: string; preco?: number };
export function linhaDaVenda(v: Venda): Cell[] {
  const r: Cell[] = Array.from({ length: 40 }, () => undefined);
  r[0] = v.numero; r[1] = v.data ?? "10 de outubro de 2026 10:00 hs."; r[2] = v.estado ?? "Entregue"; r[6] = v.unidades; r[7] = v.receita;
  r[8] = v.tarifa === undefined ? undefined : -v.tarifa; r[10] = v.bonus; r[11] = v.envioRecebido; r[12] = v.envioPago === undefined ? undefined : -v.envioPago;
  r[16] = v.reembolso; r[17] = v.total; r[21] = v.sku; r[22] = v.titulo ? "MLB0000000000" : undefined; r[23] = v.titulo; r[24] = v.variacao; r[25] = v.preco;
  for (let c = 27; c < 40; c++) r[c] = `${COMPRADOR}-${c}`;
  return r;
}
/** Nomes das colunas como o relatório do Mercado Livre escreve (só nomes, sem dado). As que o leitor não usa ficam vazias. */
export const NOMES: Record<number, string> = {
  0: "N.º de venda", 1: "Data da venda", 2: "Estado", 6: "Unidades", 7: "Receita por produtos (BRL)", 8: "Receita por acréscimo no preço (pago pelo comprador)",
  9: "Taxa de parcelamento equivalente ao acréscimo", 10: "Tarifa de venda e impostos (BRL)", 11: "Receita por envio (BRL)", 12: "Tarifas de envio (BRL)",
  15: "Descontos e bônus", 16: "Cancelamentos e reembolsos (BRL)", 17: "Total (BRL)", 21: "SKU", 23: "Título do anúncio", 24: "Variação",
  25: "Preço unitário de venda do anúncio (BRL)",
};
export const cabecalho = (nomes: Record<number, string> = NOMES): Cell[][] => [["Vendas (arquivo inventado)"], [], [], [], [], Array.from({ length: 26 }, (_, i) => nomes[i])];
export const CABECALHO: Cell[][] = cabecalho();
export const relatorio = (vendas: Venda[], extra?: Record<string, string>) => xlsx([...CABECALHO, ...vendas.map(linhaDaVenda)], extra);
