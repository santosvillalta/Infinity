/**
 * R-237 P1 (docs/03-funcionalidades/COPIAR_DADOS_ENVIO.md) — regras PURAS do quadro "Dados para a etiqueta do Melhor Envio".
 * Só dados INVENTADOS (repositório público).
 */
import { describe, expect, it } from "vitest";
import { buildLabelData, cleanField, onlyDigits, type LabelInput } from "../shipment-label-data";

const base: LabelInput = {
  customer: { name: "Maria Exemplo", email: "maria@exemplo.test", phone: "(11) 91234-5678", document: "123.456.789-09" },
  address: { recipient: "Maria Exemplo", zip: "01001-000", street: "Rua de Teste", number: "100", complement: "Apto 2", district: "Centro", city: "São Paulo", state: "SP" },
  items: [
    { productId: "p1", name: "Pixel LED P3.9", offerLabel: "1.000 unidades", quantity: 2, totalCents: 69870, volume: { weightGrams: 1900, heightMm: 120, widthMm: 100, lengthMm: 200 } },
    { productId: "p2", name: "Fonte 5V", offerLabel: "Unidade", quantity: 1, totalCents: 8990, volume: { weightGrams: 450, heightMm: 50, widthMm: 80, lengthMm: 120 } },
  ],
  service: "Envio padrão (teste)", shippingCents: 2590,
};
const field = (d: ReturnType<typeof buildLabelData>, id: string) => d.groups.flatMap((g) => g.fields).find((f) => f.id === id);

describe("campos", () => {
  it("documento, telefone e CEP vão só com dígitos; o resto como está", () => {
    const d = buildLabelData(base);
    expect(field(d, "document")?.value).toBe("12345678909");
    expect(field(d, "phone")?.value).toBe("11912345678");
    expect(field(d, "zip")?.value).toBe("01001000");
    expect(field(d, "name")?.value).toBe("Maria Exemplo");
    expect(field(d, "email")?.value).toBe("maria@exemplo.test");
    expect(field(d, "street")?.value).toBe("Rua de Teste");
    expect(field(d, "state")?.value).toBe("SP");
  });
  it("pacote: um volume por item, com peso, altura, largura e comprimento SEPARADOS (g e cm) e o peso total do pedido (peso × quantidade)", () => {
    const d = buildLabelData(base);
    expect(field(d, "vol1-weight")?.value).toBe("1900");
    expect(field(d, "vol1-height")?.value).toBe("12");
    expect(field(d, "vol1-width")?.value).toBe("10");
    expect(field(d, "vol1-length")?.value).toBe("20");
    expect(field(d, "vol2-weight")?.value).toBe("450");
    expect(d.totalWeightGrams).toBe(1900 * 2 + 450);
    expect(field(d, "total-weight")?.value).toBe(String(1900 * 2 + 450));
  });
  it("itens e valores, serviço e frete cobrado", () => {
    const d = buildLabelData(base);
    expect(field(d, "item1")?.value).toBe("2× Pixel LED P3.9 (1.000 unidades) — R$ 698,70");
    expect(field(d, "service")?.value).toBe("Envio padrão (teste)");
    expect(field(d, "shipping")?.value).toBe("R$ 25,90");
  });
  it("'Copiar tudo' junta os campos por grupo, uma linha por campo, sem HTML", () => {
    const d = buildLabelData(base);
    expect(d.text).toContain("Nome: Maria Exemplo");
    expect(d.text).toContain("CPF/CNPJ: 12345678909");
    expect(d.text).toContain("CEP: 01001000");
    expect(d.text.split("\n").every((l) => !/[<>]/.test(l))).toBe(true);
  });
});

describe("avisos (nunca inventa o que falta)", () => {
  it("tudo certo: nenhum aviso", () => expect(buildLabelData(base).warnings).toEqual([]));
  it("sem CPF/CNPJ: aviso e o campo diz 'não informado'; nada de documento inventado", () => {
    const d = buildLabelData({ ...base, customer: { ...base.customer, document: null } });
    expect(d.warnings.map((w) => w.id)).toContain("no-document");
    expect(d.warnings.find((w) => w.id === "no-document")?.text).toMatch(/não compre a etiqueta ainda/);
    expect(field(d, "document")?.value).toBe("");
    expect(field(d, "document")?.empty).toBe(true);
    expect(d.text).toContain("CPF/CNPJ: (não informado)");
  });
  it("documento com tamanho que não é CPF nem CNPJ também avisa", () => {
    expect(buildLabelData({ ...base, customer: { ...base.customer, document: "123" } }).warnings.map((w) => w.id)).toContain("no-document");
  });
  it("telefone vazio ou com menos de 10 dígitos avisa", () => {
    for (const phone of ["", "1234", undefined]) expect(buildLabelData({ ...base, customer: { ...base.customer, phone } }).warnings.map((w) => w.id)).toContain("bad-phone");
    expect(buildLabelData({ ...base, customer: { ...base.customer, phone: "1133334444" } }).warnings).toEqual([]);
  });
  it("item sem peso e medidas: aviso com o produto (para o link) e o volume sai como não calculado", () => {
    const d = buildLabelData({ ...base, items: [{ ...base.items[0]!, volume: null }, base.items[1]!] });
    const w = d.warnings.find((x) => x.id === "no-weight");
    expect(w?.productId).toBe("p1");
    expect(w?.text).toMatch(/Pixel LED P3.9/);
    expect(field(d, "vol1-weight")?.empty).toBe(true);
    expect(d.totalWeightGrams).toBeNull();                     // total incompleto não é apresentado como se fosse certo
    expect(field(d, "total-weight")?.empty).toBe(true);
  });
});

describe("limpeza do texto copiado", () => {
  it("quebra de linha e caractere de controle viram espaço; espaços repetidos somem", () => {
    expect(cleanField("Rua\nA\r\nB\t\u0000C  D")).toBe("Rua A B C D");
    expect(cleanField("  Maria\u202Egnirts  ")).not.toMatch(/\u202E/);
    expect(cleanField(null)).toBe("");
  });
  it("um complemento com várias linhas não vira várias linhas no texto final", () => {
    const d = buildLabelData({ ...base, address: { ...base.address, complement: "Bloco B\nAp 12\nfundos" } });
    expect(field(d, "complement")?.value).toBe("Bloco B Ap 12 fundos");
    expect(d.text.split("\n").filter((l) => l.startsWith("Complemento:"))).toHaveLength(1);
  });
  it("onlyDigits", () => expect(onlyDigits("(11) 9 1234-5678")).toBe("11912345678"));
});
