/** R-229 — regras puras da planilha do Mercado Livre e leitura do `.xlsx` (arquivo inventado, nunca o do dono). */
import { describe, expect, it } from "vitest";
import { declaredSize, identifyCode } from "../ml-sales-rules";
import { parseMlReport } from "../ml-report";
import { COMPRADOR, relatorio, xlsx, zip, type Venda, cabecalho, NOMES, linhaDaVenda } from "./xlsx-inventado";

describe("identificador da linha", () => {
  it("usa o SKU; sem SKU, o título com os espaços arrumados", () => {
    expect(identifyCode(" 8806096037775 ", "Kit 100 pixel P3.9")).toEqual({ code: "8806096037775", reason: null });
    expect(identifyCode("", "Pixel  P3.9   Indoor")).toEqual({ code: "Pixel P3.9 Indoor", reason: "sem-codigo" });
  });
  it.each([
    ["P3.9", "PCB P2.9 para manutenção"], ["P3,9", "Módulo P10"], ["P3.9 INDOOR PIXEL", "Pixel P3.9 Outdoor"], ["PIX-P39-IN", "Pixel P2.9 Indoor"], ["P10", "Módulo P1.0"],
  ])("SKU %s contradiz o título %s: vale o título", (sku, titulo) => {
    expect(identifyCode(sku, titulo)).toEqual({ code: titulo, reason: "nao-combina" });
  });
  it.each([
    ["P3.9", "PCB P3,9"], ["P3.9", "Placa sem passo no nome"], ["MRV412", "Placa P2.9"], ["P3.9 INDOOR", "Pixel P3.9 Indoor/Outdoor"], ["HUB75-P5", "Cabo P5 e P10"], ["PIX-P39-IN", "100 Pixels Led P3.9 Indoor"], ["PIX-P39-OUT", "Pixel LED P3,9 Outdoor"], ["P39", "Pixel P3.91"], ["MOD-P29", "Módulo P2.97"], ["P2.0", "Módulo P2"],
  ])("SKU %s não contradiz %s", (sku, titulo) => expect(identifyCode(sku, titulo).reason).toBeNull());
});

describe("tamanho declarado no anúncio (r263 A-1)", () => {
  it.each([
    ["Kit 100 pixel P3.9", "", 100], ["Kit com 1.000 Pixel", "", 1000], ["Kit 1.000 Un-pixel P3.9 Outdoor #1921-manutencao 5v", "", 1000], ["500 Un pixel", "", 500],
    ["Pixel LED P3.9 1000", "", 1000], ["100 Pixels Led P3.9 Indoor", "Voltagem : 5V", 100], ["Pixel P3.9", "Quantidade : 1000", 1000], ["Pixel P3.9", "500", 500],
  ])("%s / %s = %s", (titulo, variacao, n) => expect(declaredSize(variacao, titulo)).toBe(n));
  it.each([
    "Módulo P10 320x160 1/16 SMD2020 3840Hz", "Fonte 5V 40A 200W", "Cabo flat 16 vias 30 cm", "Receiving card MRV208", "Pcb P3.9 Indoor (Kit Pcb P3.9: 1 Pcb + 100 Pixels Led)",
  ])("não é tamanho: %s", (titulo) => expect(declaredSize("", titulo)).toBeNull());
  it("dois tamanhos no mesmo texto: não dá para decidir", () => expect(declaredSize("", "Kit 100 ou 1000 pixel")).toBe("?"));
  it("pacote deixado de fora leva os números dos pedidos (para achar no Financeiro)", () => {
    const r = parseMlReport(relatorio([...vendas, { numero: "2000000000000880", estado: "Pacote de 2 produtos", receita: 20, total: 20 },
      { numero: "2000000000000881", estado: "Cancelada pelo comprador", unidades: 1, sku: "A", preco: 10 }, { numero: "2000000000000882", unidades: 1, sku: "B", preco: 10 }]));
    expect(r.excluded.find((x) => x.sale === "2000000000000880")!.refs).toEqual(["2000000000000881", "2000000000000882"]);
  });
  it("o Excel traz a variação do anúncio (coluna 24)", () => {
    const r = parseMlReport(relatorio([{ numero: "2000000000000777", unidades: 1, receita: 30, total: 30, sku: "A", titulo: "Pixel", variacao: "Quantidade : 100", preco: 30 }]));
    expect(r.rows[0]).toMatchObject({ variation: "Quantidade : 100" });
  });
});

describe("achados pequenos da r263", () => {
  const venda = (numero: string, extra: Partial<Venda> = {}): Venda => ({ numero, unidades: 1, receita: 10, total: 10, sku: "A", titulo: "Peça", preco: 10, ...extra });
  const filho = (numero: string, extra: Partial<Venda> = {}): Venda => ({ numero, unidades: 1, sku: "A", titulo: "Peça", preco: 10, ...extra });
  const pacote = (numero: string, n: number, total: number): Venda => ({ numero, estado: `Pacote de ${n} produtos`, receita: total, total });

  it.each([["PIX-P39-IN", "Pixel P3.9 Outdoor"], ["PIX-P39-OUT", "Pixel P3.9 Indoor"], ["PIX_P39_IN", "Pixel P3.9 externo"]])("B-1: %s contradiz '%s'", (sku, titulo) =>
    expect(identifyCode(sku, titulo).reason).toBe("nao-combina"));
  it("B-1: '-IN' que combina, e 'Plug-in' no título, não contradizem nada", () => {
    expect(identifyCode("PIX-P39-IN", "Pixel P3.9 Indoor").reason).toBeNull();
    expect(identifyCode("PIX-P39", "Conector Plug-in outdoor").reason).toBeNull();
  });
  it("B-2: a mesma venda repetida no arquivo (dois relatórios colados) é recusada", () =>
    expect(() => parseMlReport(relatorio([venda("2000000000000901"), venda("2000000000000902"), venda("2000000000000901")]))).toThrow(/duas vezes/));
  it.each([
    ["engoliria a venda seguinte", [pacote("2000000000000910", 3, 20), filho("2000000000000911"), filho("2000000000000912"), venda("2000000000000913")]],
    ["o arquivo acaba antes", [pacote("2000000000000920", 3, 30), filho("2000000000000921"), filho("2000000000000922")]],
    ["engoliria outro pacote", [pacote("2000000000000930", 2, 20), filho("2000000000000931"), pacote("2000000000000932", 1, 10), filho("2000000000000933")]],
  ])("B-3: pacote com menos linhas do que diz (%s): recusa o arquivo, nada some", (_, rows) =>
    expect(() => parseMlReport(relatorio(rows as Venda[]))).toThrow(/pacote/i));
  it.each([
    ["cancelada", { estado: "Cancelada pelo comprador" }], ["devolvida", { estado: "Devolução finalizada com reembolso", total: 0 }],
  ])("r263b B-9: pacote curto seguido de venda %s não engole a venda", (_, extra) =>
    expect(() => parseMlReport(relatorio([pacote("2000000000000960", 3, 20), filho("2000000000000961"), filho("2000000000000962"), venda("2000000000000963", extra)]))).toThrow(/pacote/i));
  it("r263b B-9: pacote completo com um item cancelado continua de fora, sem recusar o arquivo", () => {
    const r = parseMlReport(relatorio([venda("2000000000000970"), pacote("2000000000000971", 2, 10), filho("2000000000000972"), filho("2000000000000973", { estado: "Cancelada pelo comprador" })]));
    expect(r.rows).toHaveLength(1);
    expect(r.excluded.map((x) => [x.sale, x.group])).toEqual([["2000000000000971", "cancelada"]]);
  });
  it("B-6: '.0' e notação científica só saem de célula numérica; SKU de texto fica como está", () => {
    const r = parseMlReport(relatorio([venda("2000000000000940", { sku: "P2.0" }), venda("2000000000000941", { sku: "1E10" }), venda("2000000000000942", { sku: 7890000000001 as unknown as string })]));
    expect(r.rows.map((x) => x.sku)).toEqual(["P2.0", "1E10", "7890000000001"]);
  });
});

describe("nomes das colunas do relatório (r263 N-3)", () => {
  const uma = { numero: "2000000000000950", unidades: 1, receita: 10, total: 10, sku: "A", titulo: "Peça", preco: 10 };
  const com = (nomes: Record<number, string>) => xlsx([...cabecalho(nomes), linhaDaVenda(uma)]);

  it.each(["Data da venda", "Data de venda"])("aceita '%s' (o Mercado Livre usa as duas)", (data) => expect(parseMlReport(com({ ...NOMES, 1: data })).rows).toHaveLength(1));
  it("tolera acento, maiúscula, pontuação e espaço repetido", () => {
    const soltos = Object.fromEntries(Object.entries(NOMES).map(([k, v]) => [k, "  " + v.normalize("NFD").replace(/\p{M}/gu, "").toUpperCase().replace(/[().]/g, "").replace(/ /g, "  ")]));
    expect(parseMlReport(com(soltos)).rows).toHaveLength(1);
  });
  it.each([2, 6, 7, 8, 9, 10, 11, 12, 15, 16, 17, 21, 23, 24, 25])("coluna %i com outro nome: recusa e diz qual", (i) =>
    expect(() => parseMlReport(com({ ...NOMES, [i]: "Outra coisa" }))).toThrow(new RegExp(`coluna ${String.fromCharCode(65 + i)} .*Outra coisa`)));
  it("duas colunas de dinheiro trocadas de lugar: recusa (a conta sozinha não veria)", () =>
    expect(() => parseMlReport(com({ ...NOMES, 10: NOMES[12], 12: NOMES[10] }))).toThrow(/coluna K .*Tarifa de venda/));
  it("data renomeada ou sem a linha de nomes: recusa", () => {
    expect(() => parseMlReport(com({ ...NOMES, 1: "Data do envio" }))).toThrow(/coluna B/);
    expect(() => parseMlReport(xlsx([linhaDaVenda(uma)]))).toThrow(/não é o relatório/);
  });
});

const vendas: Venda[] = [
  { numero: "2000000000000101", unidades: 1, receita: 100, tarifa: 16, envioPago: 20, total: 64, sku: "AAA", titulo: "Peça A", preco: 100 },
  // pacote de 2: a linha-mãe tem os totais; frete recebido do comprador (10) abate o frete pago (30)
  { numero: "2000000000000200", estado: "Pacote de 2 produtos", receita: 300, tarifa: 45, envioRecebido: 10, envioPago: 30, total: 235 },
  { numero: "2000000000000201", unidades: 2, sku: "AAA", titulo: "Peça A", preco: 50 },
  { numero: "2000000000000202", unidades: 1, sku: "", titulo: "Pixel  sem   código P3.9", preco: 200 },
  // bônus reduz a tarifa
  { numero: "2000000000000102", unidades: 1, receita: 100, tarifa: 16, bonus: 5, total: 89, sku: "P3.9", titulo: "PCB P2.9", preco: 100 },
  { numero: "2000000000000103", estado: "Cancelada pelo comprador", unidades: 1, receita: 100, sku: "AAA", titulo: "Peça A", preco: 100 },
  { numero: "2000000000000104", estado: "Devolução finalizada com reembolso para o comprador", unidades: 1, sku: "AAA", titulo: "Peça A", preco: 10 },
  { numero: "2000000000000105", estado: "Mediação em andamento", unidades: 1, sku: "AAA", titulo: "Peça A", preco: 10 },
  { numero: "2000000000000106", estado: "A caminho", unidades: 1, sku: "AAA", titulo: "Peça A", preco: 10 },
  { numero: "2000000000000107", unidades: 1, receita: 10, reembolso: -10, total: 0, sku: "AAA", titulo: "Peça A", preco: 10 },
  { numero: "2000000000000108", unidades: 1, receita: 100, tarifa: 16, total: 99, sku: "AAA", titulo: "Peça A", preco: 100 },
];

describe("leitura do relatório .xlsx", () => {
  const r = parseMlReport(relatorio(vendas));
  it("pacote vira -A/-B com o número do pedido, rateio pelo preço e resto na última linha", () => {
    const pacote = r.rows.filter((x) => x.line.startsWith("2000000000000200"));
    expect(pacote.map((x) => x.line)).toEqual(["2000000000000200-A", "2000000000000200-B"]);
    expect(pacote.map((x) => x.ref)).toEqual(["2000000000000201", "2000000000000202"]);
    expect(pacote.map((x) => x.fee)).toEqual([15, 30]);
    expect(pacote.map((x) => x.shipping)).toEqual([6.67, 13.33]);
    expect(pacote[1]).toMatchObject({ sku: "", title: "Pixel sem código P3.9", date: "2026-10-10", qty: 1, unitPrice: 200 });
  });
  it("a soma do que entra é igual ao Total do relatório", () => {
    const soma = r.rows.reduce((s, x) => s + Math.round(Number(x.unitPrice) * 100) * Number(x.qty) - Math.round(Number(x.fee) * 100) - Math.round(Number(x.shipping) * 100), 0);
    expect(soma).toBe(6400 + 23500 + 8900);
  });
  it("fica de fora, com motivo: cancelada, devolvida, mediação, por entregar, reembolso e conta que não fecha", () => {
    expect(r.excluded.map((x) => [x.sale, x.group])).toEqual([
      ["2000000000000103", "cancelada"], ["2000000000000104", "cancelada"], ["2000000000000105", "mediacao"],
      ["2000000000000106", "pendente"], ["2000000000000107", "cancelada"], ["2000000000000108", "conta"],
    ]);
    expect(r.excluded[5].reason).toMatch(/não fecha/);
    expect(r.sales).toBe(9);
  });
  it("nunca devolve dado do comprador (colunas 27 em diante)", () => {
    expect(JSON.stringify(r)).not.toContain(COMPRADOR);
  });
});

describe("arquivo ruim ou malicioso", () => {
  it("não é Excel", () => expect(() => parseMlReport(Buffer.from("date;line;sku"))).toThrow(/Excel/));
  it("bomba de compressão: recusa sem descompactar além do teto", () => {
    const bomba = zip({ "xl/worksheets/sheet1.xml": Buffer.alloc(40 * 1024 * 1024, 65), "xl/sharedStrings.xml": "<sst/>" });
    expect(bomba.length).toBeLessThan(1024 * 1024);
    expect(() => parseMlReport(bomba)).toThrow(/grande demais/);
  });
  it("XML com DOCTYPE é recusado", () => {
    const x = zip({ "xl/worksheets/sheet1.xml": `<!DOCTYPE x [<!ENTITY a "aaaa">]><worksheet/>`, "xl/sharedStrings.xml": "<sst/>" });
    expect(() => parseMlReport(x)).toThrow(/não é o relatório/);
  });
  it("planilha de outro formato (sem nenhuma venda) e formato trocado (a conta não fecha) são recusados", () => {
    expect(() => parseMlReport(xlsx([["nome", "preco"], ["a", 1]]))).toThrow(/não é o relatório/);
    expect(() => parseMlReport(relatorio([{ numero: "2000000000000109", unidades: 1, receita: 100, total: 1, sku: "A", preco: 100 }]))).toThrow(/não é o relatório/);
  });
  it("arquivo cortado ou com o índice do zip estragado: a mesma recusa clara, nunca um erro interno", () => {
    const bom = relatorio(vendas);
    const fim = bom.length - 22;
    const indiceFora = Buffer.from(bom); indiceFora.writeUInt32LE(0x7fffffff, fim + 16);
    const contagemMaior = Buffer.from(bom); contagemMaior.writeUInt16LE(400, fim + 10);
    for (const ruim of [indiceFora, contagemMaior]) expect(() => parseMlReport(ruim)).toThrow(/não é o relatório/);
  });
  it("texto de situação enorme não vai inteiro para o banco", () => {
    const r = parseMlReport(relatorio([...vendas, { numero: "2000000000000999", estado: "Cancelada ".repeat(90), titulo: "Peça A" }]));
    expect(r.excluded.find((x) => x.sale === "2000000000000999")!.reason.length).toBeLessThanOrEqual(200);
  });
  it("título gigante repetido em muitas linhas (21 KB que travavam a loja): recusa rápido", () => {
    // UM texto compartilhado de 8 MB, referenciado por 40 linhas (o gerador comum repetiria o texto)
    const rows = Array.from({ length: 40 }, (_, i) => `<row r="${i + 7}"><c r="A${i + 7}"><v>${2000000000200000 + i}</v></c><c r="B${i + 7}" t="s"><v>1</v></c><c r="C${i + 7}" t="s"><v>2</v></c><c r="G${i + 7}"><v>1</v></c><c r="H${i + 7}"><v>10</v></c><c r="R${i + 7}"><v>10</v></c><c r="X${i + 7}" t="s"><v>0</v></c><c r="Z${i + 7}"><v>10</v></c></row>`).join("");
    const arquivo = zip({ "xl/worksheets/sheet1.xml": `<worksheet><sheetData>${rows}</sheetData></worksheet>`,
      "xl/sharedStrings.xml": `<sst><si><t>${"P ".repeat(4_000_000)}</t></si><si><t>10 de outubro de 2026 10:00 hs.</t></si><si><t>Entregue</t></si></sst>` });
    expect(arquivo.length).toBeLessThan(100_000);
    const antes = Date.now();
    expect(() => parseMlReport(arquivo)).toThrow(/grande demais/);
    expect(Date.now() - antes).toBeLessThan(3_000);
  });
  it("texto demais somando todas as células: recusa", () => {
    const linhas = Array.from({ length: 3000 }, (_, i) => ({ numero: String(2000000000300000 + i), estado: "x".repeat(990), titulo: "y".repeat(990) }));
    expect(() => parseMlReport(relatorio(linhas))).toThrow(/grande demais/);
  });
  it("linhas demais", () => {
    expect(() => parseMlReport(relatorio(Array.from({ length: 5001 }, (_, i) => ({ numero: String(2000000000100000 + i), estado: "x" }))))).toThrow(/linhas/);
  });
});
