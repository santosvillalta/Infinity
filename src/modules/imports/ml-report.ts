/**
 * R-229 — lê o relatório de vendas do Mercado Livre (`.xlsx`) direto, sem dependência nova. Regras conferidas com o relatório real:
 * tarifa = −(col 8+9+10+15); frete = −(col 11+12); pacote = nº do PACOTE + -A/-B, rateio pelo preço, resto na última linha; só entra
 * venda entregue, sem reembolso e cuja conta fecha com o "Total" do próprio relatório.
 *
 * LGPD: só as 27 primeiras colunas são lidas (comprador, documento e endereço ficam da 27 em diante e NUNCA são decodificados).
 * Arquivo hostil: teto de tamanho descompactado (bomba), sem DOCTYPE/entidades, leitura linear, teto de linhas. Nada é gravado aqui.
 */
import { inflateRawSync } from "node:zlib";
import { DomainError, ValidationError } from "@/lib/errors";
import type { ExcludedSale, SalesRow } from "./imports.service";
import { collapseSpaces } from "./ml-sales-rules";

const LIMITS = { uncompressedBytes: 30 * 1024 * 1024, entries: 500, rows: 5000, packItems: 26, cell: 1000, letters: 3_000_000 };
/** Só estas colunas são decodificadas (venda, data, situação, valores, SKU, título, variação e preço). */
const USED = new Set([0, 1, 2, 6, 7, 8, 9, 10, 11, 12, 15, 16, 17, 21, 23, 24, 25]);
const COLUMNS = 27;
const notReport = () => new ValidationError("Este arquivo não é o relatório de vendas do Mercado Livre (Excel). Baixe o relatório de vendas e envie sem editar.", "file");
const tooBig = () => new ValidationError("Arquivo grande demais depois de aberto. Exporte um período menor.", "file");

/** Só as duas partes necessárias do zip, cada uma com teto de descompactação. */
function unzip(buf: Buffer, wanted: string[]): Map<string, string> {
  let end = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 22 - 65_536); i--) if (buf.readUInt32LE(i) === 0x06054b50) { end = i; break; }
  if (end < 0) throw new ValidationError("Este arquivo não é uma planilha do Excel (.xlsx).", "file");
  const count = buf.readUInt16LE(end + 10); let at = buf.readUInt32LE(end + 16);
  if (count > LIMITS.entries) throw notReport();
  const out = new Map<string, string>(); let total = 0;
  for (let i = 0; i < count; i++) {
    if (buf.readUInt32LE(at) !== 0x02014b50) throw notReport();
    const method = buf.readUInt16LE(at + 10), size = buf.readUInt32LE(at + 20), real = buf.readUInt32LE(at + 24);
    const nameLength = buf.readUInt16LE(at + 28), skip = buf.readUInt16LE(at + 30) + buf.readUInt16LE(at + 32), local = buf.readUInt32LE(at + 42);
    const name = buf.toString("utf8", at + 46, at + 46 + nameLength);
    at += 46 + nameLength + skip;
    if (!wanted.includes(name) || out.has(name)) continue;
    if (real > LIMITS.uncompressedBytes - total) throw tooBig();
    const start = local + 30 + buf.readUInt16LE(local + 26) + buf.readUInt16LE(local + 28);
    const data = buf.subarray(start, start + size);
    let content: Buffer;
    if (method === 0) content = data;
    else if (method === 8) {
      try { content = inflateRawSync(data, { maxOutputLength: LIMITS.uncompressedBytes - total }); }
      catch (e) { throw (e as { code?: string }).code === "ERR_BUFFER_TOO_LARGE" ? tooBig() : notReport(); }
    } else throw notReport();
    total += content.length;
    const xml = content.toString("utf8");
    if (xml.includes("<!DOCTYPE") || xml.includes("<!ENTITY")) throw notReport();
    out.set(name, xml);
  }
  return out;
}

/** Elementos `<tag …>…</tag>` (ou `<tag …/>`), em uma passada só: nunca volta atrás (nada de regex sobre o documento). */
function* elements(xml: string, tag: string): Generator<{ attrs: string; body: string }> {
  const open = `<${tag}`, close = `</${tag}>`;
  let at = 0;
  while ((at = xml.indexOf(open, at)) >= 0) {
    const next = xml[at + open.length];
    if (next !== " " && next !== ">" && next !== "/") { at += open.length; continue; }
    const gt = xml.indexOf(">", at);
    if (gt < 0) throw notReport();
    if (xml[gt - 1] === "/") { yield { attrs: xml.slice(at + open.length, gt - 1), body: "" }; at = gt + 1; continue; }
    const end = xml.indexOf(close, gt);
    if (end < 0) throw notReport();
    yield { attrs: xml.slice(at + open.length, gt), body: xml.slice(gt + 1, end) };
    at = end + close.length;
  }
}
const ENTITY: Record<string, string> = { lt: "<", gt: ">", quot: '"', apos: "'", amp: "&" };
const decode = (s: string) => s.replace(/&(lt|gt|quot|apos|amp|#\d{1,7}|#x[0-9a-fA-F]{1,6});/g, (m, e: string) => {
  if (e[0] !== "#") return ENTITY[e];
  const code = e[1] === "x" ? parseInt(e.slice(2), 16) : Number(e.slice(1));
  return code <= 0x10ffff ? String.fromCodePoint(code) : m;
});
const textOf = (xml: string) => decode([...elements(xml, "t")].map((t) => t.body).join(""));
/** r263 M-1: muitas linhas podem apontar para o MESMO texto gigante; o teto vale antes de qualquer trabalho sobre ele. */
const capped = (xml: string, read: (x: string) => string) => {
  if (xml.length > LIMITS.cell * 12) throw tooBig();                               // 12× cobre a marcação e as entidades
  const text = read(xml);
  if (text.length > LIMITS.cell) throw tooBig();
  return text;
};
const attr = (attrs: string, name: string) => new RegExp(`\\b${name}="([^"]*)"`).exec(attrs)?.[1];

/** Código numérico guardado como número no Excel (`8.806096037775E12`, `2.0`) volta a ser o texto. */
const plain = (v: string) => (/^\d+(\.\d+)?E\+?\d+$/i.test(v) ? Number(v).toFixed(0) : v.replace(/\.0$/, ""));

/** A primeira aba como texto: colunas 0..26, decodificadas só as usadas. */
function readRows(buf: Buffer): string[][] {
  const parts = unzip(buf, ["xl/worksheets/sheet1.xml", "xl/sharedStrings.xml"]);
  const sheet = parts.get("xl/worksheets/sheet1.xml");
  if (!sheet) throw notReport();
  const needed = new Set<number>(); const rows: (string | { shared: number })[][] = [];
  for (const row of elements(sheet, "row")) {
    if (rows.length > LIMITS.rows) throw new ValidationError(`O relatório tem linhas demais (máximo ${LIMITS.rows}). Exporte um período menor.`, "file");
    const cells: (string | { shared: number })[] = Array.from({ length: COLUMNS }, () => "");
    let position = -1;
    for (const c of elements(row.body, "c")) {
      const letters = /^[A-Z]{1,3}/.exec(attr(c.attrs, "r") ?? "")?.[0];
      position = letters ? [...letters].reduce((n, l) => n * 26 + l.charCodeAt(0) - 64, 0) - 1 : position + 1;
      if (!USED.has(position)) continue;                                              // comprador e endereço: nem são lidos
      const type = attr(c.attrs, "t");
      const value = [...elements(c.body, "v")][0]?.body ?? "";
      if (type === "s") { if (value) { const shared = Number(value); needed.add(shared); cells[position] = { shared }; } }
      else if (type === "inlineStr") cells[position] = capped(c.body, textOf);
      // B-6: só o SKU guardado como NÚMERO no Excel volta a ser o código; texto "P2.0" ou "1E10" fica como está
      else cells[position] = position === 21 && (type ?? "n") === "n" && value ? plain(value) : capped(value, decode);
    }
    rows.push(cells);
  }
  const strings = new Map<number, string>(); let index = 0;
  for (const si of elements(parts.get("xl/sharedStrings.xml") ?? "", "si")) { if (needed.has(index)) strings.set(index, capped(si.body, textOf)); index++; }
  let letters = 0;                                                                   // cada CITAÇÃO conta: é o que o resto do código percorre
  return rows.map((r) => r.map((v) => {
    const text = typeof v === "string" ? v : strings.get(v.shared) ?? "";
    if ((letters += text.length) > LIMITS.letters) throw tooBig();
    return text.trim();
  }));
}

const MONTHS = ["janeiro", "fevereiro", "março", "abril", "maio", "junho", "julho", "agosto", "setembro", "outubro", "novembro", "dezembro"];
function isoDate(s: string): string {
  const m = /^(\d{1,2}) de (\p{L}+) de (\d{4})/u.exec(s);
  const month = m ? MONTHS.indexOf(m[2].toLowerCase()) : -1;
  if (!m || month < 0) throw notReport();
  return `${m[3]}-${String(month + 1).padStart(2, "0")}-${m[1].padStart(2, "0")}`;
}
const cents = (v: string) => (v === "" ? 0 : Math.round(Number(v) * 100));

const DELIVERED = /^(Entregue|Venda entregue|Mediação finalizada\. Te demos o dinheiro\.)$/;
const groupOf = (status: string): ExcludedSale["group"] => (/cancel|devol|reembols/i.test(status) ? "cancelada" : /media[çc]/i.test(status) ? "mediacao" : "pendente");

export function parseMlReport(buf: Buffer): { rows: SalesRow[]; excluded: ExcludedSale[]; sales: number } {
  try { return parse(buf); }
  catch (e) { throw e instanceof DomainError ? e : notReport(); }                          // arquivo estragado nunca vira erro interno
}

/**
 * r263 N-3: as colunas são lidas pela POSIÇÃO; o nome de cada uma é conferido antes, para uma coluna que mudou de lugar não virar dinheiro
 * errado. Só nomes de coluna do relatório (a data já veio escrita das duas formas).
 */
const HEADERS: [number, ...string[]][] = [
  [0, "N.º de venda"], [1, "Data da venda", "Data de venda"], [2, "Estado"], [6, "Unidades"], [7, "Receita por produtos (BRL)"],
  [8, "Receita por acréscimo no preço (pago pelo comprador)"], [9, "Taxa de parcelamento equivalente ao acréscimo"], [10, "Tarifa de venda e impostos (BRL)"],
  [11, "Receita por envio (BRL)"], [12, "Tarifas de envio (BRL)"], [15, "Descontos e bônus"], [16, "Cancelamentos e reembolsos (BRL)"], [17, "Total (BRL)"],
  [21, "SKU"], [23, "Título do anúncio"], [24, "Variação"], [25, "Preço unitário de venda do anúncio (BRL)"],
];
/** Sem acento, maiúscula, pontuação nem espaço repetido. */
const plainName = (s: string) => s.replace(/[º°]/g, "").normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
function checkHeader(rows: string[][]): void {
  const header = rows.find((r) => plainName(r[0]) === plainName(HEADERS[0][1]));
  if (!header) throw notReport();
  for (const [column, ...names] of HEADERS) {
    if (names.some((n) => plainName(n) === plainName(header[column]))) continue;
    const letter = String.fromCharCode(65 + column);
    throw new ValidationError(`O relatório do Mercado Livre mudou: a coluna ${letter} deveria ser "${names[0]}" e veio "${header[column].slice(0, 80) || "(vazia)"}". Nada foi lido; envie o relatório sem editar ou avise o suporte.`, "file");
  }
}

function parse(buf: Buffer): { rows: SalesRow[]; excluded: ExcludedSale[]; sales: number } {
  // linhas de venda = as que começam pelo número dela; título e cabeçalho ficam de fora sozinhos
  const all = readRows(buf);
  checkHeader(all);
  const data = all.filter((r) => /^\d{10,20}$/.test(r[0]));
  if (data.length === 0) throw notReport();
  const rows: SalesRow[] = []; const excluded: ExcludedSale[] = []; let sales = 0; let included = 0; let broken = 0;
  const seen = new Set<string>();
  for (let i = 0; i < data.length; i++) {
    const head = data[i];
    const pack = /^Pacote de (\d+) (?:produtos|itens)/.exec(head[2]);
    const items = pack ? data.slice(i + 1, i + 1 + Number(pack[1])) : [head];
    if (pack) {
      i += items.length;
      // B-3: menos linhas do que o pacote diz = a venda seguinte sumiria dentro dele. Recusa o arquivo inteiro.
      const value = cents(head[7]); let sum = 0;
      // B-9: os itens de um pacote são iguais entre si nas colunas de receita e total; um que as tem quando o 1º não tem é OUTRA venda,
      // mesmo cancelada ou devolvida (aí a soma não serve, porque só confere venda entregue)
      const ownMoney = (r: string[]) => r[7] !== "" || r[17] !== "";
      const short = items.length < Number(pack[1]) || items.some((r) => /^Pacote de \d+/.test(r[2]))
        || (items.length > 0 && !ownMoney(items[0]) && items.some(ownMoney))
        || (items.every((r) => DELIVERED.test(r[2])) && value > 0 && items.slice(0, -1).some((r) => (sum += cents(r[25]) * Number(r[6])) === value)
          && items.reduce((s, r) => s + cents(r[25]) * Number(r[6]), 0) !== value);
      if (short) throw new ValidationError(`O pacote da venda ${head[0]} diz ${pack[1]} produtos, mas as linhas dele não batem. Baixe o relatório de novo e envie sem editar.`, "file");
    }
    const numbers = [...new Set([head, ...items].map((r) => r[0]))];
    const again = numbers.find((n) => seen.has(n));                                  // B-2: dois relatórios colados dobrariam os itens
    if (again) throw new ValidationError(`A venda ${again} aparece duas vezes no arquivo. Envie o relatório sem editar (um de cada vez).`, "file");
    numbers.forEach((n) => seen.add(n));
    sales++;
    const date = isoDate(head[1]);
    const refs = pack ? items.map((r) => r[0]).filter((n) => n !== head[0]) : [];
    const leaveOut = (reason: string, group: ExcludedSale["group"]) => excluded.push({ sale: head[0], date, reason: reason.slice(0, 200), group, title: items.map((r) => collapseSpaces(r[23])).join(" + ").slice(0, 200), ...(refs.length ? { refs } : {}) });

    const status = items.map((r) => r[2]).find((s) => !DELIVERED.test(s));
    if (status !== undefined) { leaveOut(status || "Sem situação no relatório", groupOf(status)); continue; }
    if (cents(head[16]) !== 0) { leaveOut("Teve reembolso", "cancelada"); continue; }

    const quantities = items.map((r) => Number(r[6]));
    const gross = items.reduce((s, r, k) => s + cents(r[25]) * quantities[k], 0);
    const fee = 0 - (cents(head[8]) + cents(head[9]) + cents(head[10]) + cents(head[15]));
    const shipping = 0 - (cents(head[11]) + cents(head[12]));
    const complete = items.length > 0 && items.length <= LIMITS.packItems && (!pack || items.length === Number(pack[1]));
    if (!complete || !quantities.every((q) => Number.isInteger(q) && q > 0) || !(gross > 0) || gross !== cents(head[7]) || gross - fee - shipping !== cents(head[17])) {
      broken++; leaveOut("A conta desta venda não fecha com o Total do relatório: confira no Mercado Livre", "conta"); continue;
    }
    included++;
    let feeLeft = fee, shippingLeft = shipping;
    items.forEach((r, k) => {
      const last = k === items.length - 1;
      const share = (cents(r[25]) * quantities[k]) / gross;
      const f = last ? feeLeft : Math.round(fee * share), s = last ? shippingLeft : Math.round(shipping * share);
      feeLeft -= f; shippingLeft -= s;
      rows.push({ date, line: pack ? `${head[0]}-${String.fromCharCode(65 + k)}` : head[0], ref: pack && r[0] !== head[0] ? r[0] : undefined,
        sku: r[21], title: collapseSpaces(r[23]) || undefined, variation: collapseSpaces(r[24]) || undefined, qty: quantities[k], unitPrice: cents(r[25]) / 100, fee: f / 100, shipping: s / 100, tax: 0 });
    });
  }
  if (broken > included) throw notReport();                                            // colunas em outro lugar: não adivinha
  return { rows, excluded, sales };
}
