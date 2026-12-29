/**
 * R-237 P1 (docs/03-funcionalidades/COPIAR_DADOS_ENVIO.md) — regras PURAS do quadro "Dados para a etiqueta do Melhor Envio".
 * Só dados INVENTADOS (repositório público).
 */
import { describe, expect, it } from "vitest";
import { buildLabelData, cleanField, isStorePickupOrder, onlyDigits, type LabelInput } from "../shipment-label-data";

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

// ---------------------------------------------------------------- correções da revisão r275 (29/12)
describe("quem RECEBE vem primeiro (ALTA 1)", () => {
  const outro: LabelInput = { ...base, customer: { ...base.customer, name: "Compradora Teste" }, address: { ...base.address, recipient: "Recebedor Diferente" } };
  it("nome do destinatário = quem recebe, não quem comprou", () => {
    const d = buildLabelData(outro);
    expect(field(d, "name")?.value).toBe("Recebedor Diferente");
    expect(d.text).toContain("Nome: Recebedor Diferente");
    expect(d.text).not.toContain("Compradora Teste");
  });
  it("com pessoas diferentes: aviso próprio, e CPF/CNPJ, telefone e e-mail ficam marcados como do COMPRADOR", () => {
    const d = buildLabelData(outro);
    expect(d.warnings.map((w) => w.id)).toContain("other-recipient");
    expect(d.recipientIsOtherPerson).toBe(true);
    for (const id of ["document", "phone", "email"]) expect(field(d, id)?.note, id).toMatch(/comprador/i);
    expect(field(d, "name")?.note ?? "").not.toMatch(/comprador/i);
  });
  it("r277: a frase diz que os NOMES são diferentes (a loja não sabe se são pessoas diferentes) — texto exato", () => {
    const w = buildLabelData(outro).warnings.find((x) => x.id === "other-recipient");
    expect(w?.text).toBe("O nome de quem recebe está diferente do nome de quem comprou. O CPF/CNPJ, o telefone e o e-mail que aparecerem abaixo são de quem comprou (a loja não pede os de quem recebe). Confira antes de comprar a etiqueta.");
    expect(w?.text).not.toMatch(/pessoa|Quem recebe não é quem comprou/);
  });
  it("r277: no \"Copiar tudo\" os três dados saem marcados \"(do comprador)\"; o \"Copiar\" de cada campo continua só com o valor", () => {
    const d = buildLabelData({ ...outro, customer: { ...outro.customer, document: "529.982.247-25" } });
    expect(d.text).toContain("CPF/CNPJ (do comprador): 52998224725");
    expect(d.text).toContain("Telefone (do comprador): ");
    expect(d.text).toContain("E-mail (do comprador): ");
    expect(d.text).toContain("Nome: Recebedor Diferente");                               // o nome é de quem recebe: sem marca
    expect(d.text).not.toMatch(/Nome \(do comprador\)/);
    for (const id of ["document", "phone", "email"]) { const f = field(d, id)!; expect(f.value).not.toMatch(/comprador/i); expect(f.value).toMatch(/^[0-9@.a-z_-]+$/i); }
    expect(field(d, "document")?.value).toBe("52998224725");
  });
  it("r277: pedido de uma pessoa só: o texto copiado não leva a marca", () => {
    const d = buildLabelData({ ...base, customer: { ...base.customer, document: "529.982.247-25" } });
    expect(d.text).toContain("CPF/CNPJ: 52998224725");
    expect(d.text).not.toMatch(/do comprador/);
  });
  it("sem recebedor informado a loja grava o nome do comprador: nenhum aviso e nenhuma marca", () => {
    const d = buildLabelData({ ...base, address: { ...base.address, recipient: "Maria Exemplo" } });
    expect(d.warnings).toEqual([]); expect(d.recipientIsOtherPerson).toBe(false);
    const vazio = buildLabelData({ ...base, address: { ...base.address, recipient: "" } });
    expect(field(vazio, "name")?.value).toBe("Maria Exemplo"); expect(vazio.warnings).toEqual([]);
    const ausente = buildLabelData({ ...base, address: { ...base.address, recipient: undefined } });
    expect(field(ausente, "name")?.value).toBe("Maria Exemplo"); expect(ausente.recipientIsOtherPerson).toBe(false);
  });
  it.each([["MARIA EXEMPLO"], ["  maria   exemplo "], ["María Exemplo"], ["Maria\u00A0Exemplo"]])("mesmo nome só com maiúscula, acento ou espaço diferente (%j): NÃO é outra pessoa", (r) => {
    const d = buildLabelData({ ...base, address: { ...base.address, recipient: r } });
    expect(d.recipientIsOtherPerson).toBe(false); expect(d.warnings.map((w) => w.id)).not.toContain("other-recipient");
  });
  it("sem nome do comprador e com recebedor: usa o recebedor, sem aviso (não há com quem comparar)", () => {
    const d = buildLabelData({ ...base, customer: { ...base.customer, name: "" }, address: { ...base.address, recipient: "Só Recebedor" } });
    expect(field(d, "name")?.value).toBe("Só Recebedor"); expect(d.recipientIsOtherPerson).toBe(false);
  });
});

describe("volumes: quantidade de pacotes iguais (MÉDIA 1)", () => {
  const tres: LabelInput = { ...base, items: [
    { productId: "a", name: "Item A", offerLabel: null, quantity: 2, totalCents: 1000, volume: { weightGrams: 1000, heightMm: 100, widthMm: 100, lengthMm: 100 } },
    { productId: "b", name: "Item B", offerLabel: null, quantity: 3, totalCents: 1000, volume: { weightGrams: 900, heightMm: 100, widthMm: 100, lengthMm: 100 } },
    { productId: "c", name: "Item C", offerLabel: null, quantity: 1, totalCents: 1000, volume: { weightGrams: 2200, heightMm: 100, widthMm: 100, lengthMm: 100 } },
  ] };
  it("cada volume traz e copia a quantidade; o peso é o de CADA pacote", () => {
    const d = buildLabelData(tres);
    expect(field(d, "vol1-qty")?.value).toBe("2"); expect(field(d, "vol2-qty")?.value).toBe("3"); expect(field(d, "vol3-qty")?.value).toBe("1");
    expect(field(d, "vol2-weight")?.label).toMatch(/cada pacote/i);
    expect(d.text).toMatch(/Volume 2 — quantidade de pacotes iguais: 3/);
  });
  it("a soma (peso de cada × quantidade) bate com o peso total e com o campo copiável", () => {
    const d = buildLabelData(tres);
    const soma = [1, 2, 3].reduce((acc, k) => acc + Number(field(d, `vol${k}-weight`)!.value) * Number(field(d, `vol${k}-qty`)!.value), 0);
    expect(soma).toBe(2000 + 2700 + 2200);
    expect(d.totalWeightGrams).toBe(soma); expect(field(d, "total-weight")?.value).toBe(String(soma));
  });
  it("item sem peso: sem quantidade inventada de peso e total vazio (o aviso já existe)", () => {
    const d = buildLabelData({ ...tres, items: [{ ...tres.items[0], volume: null }, tres.items[1]] });
    expect(field(d, "vol1-weight")?.empty).toBe(true); expect(field(d, "total-weight")?.empty).toBe(true); expect(d.totalWeightGrams).toBeNull();
  });
});

describe("telefone com +55 (BAIXA 2)", () => {
  const com = (phone: string) => buildLabelData({ ...base, customer: { ...base.customer, phone } });
  it("tira o 55 só quando sobra telefone válido (10 ou 11 números)", () => {
    expect(field(com("+55 (11) 91234-5678"), "phone")?.value).toBe("11912345678");
    expect(field(com("+55 (11) 1234-5678"), "phone")?.value).toBe("1112345678");
    expect(com("+55 (11) 91234-5678").warnings).toEqual([]);
  });
  it("não mexe em telefone que já está no tamanho (DDD 55 é do Rio Grande do Sul)", () => {
    expect(field(com("(55) 91234-5678"), "phone")?.value).toBe("55912345678");
    expect(field(com("(55) 1234-5678"), "phone")?.value).toBe("5512345678");
  });
  it("tamanho fora de 10/11 (e que não é +55 válido) avisa e não diz conferido", () => {
    for (const p of ["12345678", "119123456789012", "5511123"]) expect(com(p).warnings.map((w) => w.id), p).toContain("bad-phone");
  });
});

describe("retirada na loja não tem quadro (BAIXA 1)", () => {
  it("isStorePickupOrder reconhece a opção da loja pelo provedor gravado no pedido", () => {
    expect(isStorePickupOrder({ provider: "pickup", serviceCode: "pickup", displayName: "Retirar na loja" })).toBe(true);
    expect(isStorePickupOrder({ provider: "internal_table", serviceCode: "table" })).toBe(false);
    for (const v of [null, undefined, {}, "pickup", 3]) expect(isStorePickupOrder(v)).toBe(false);
  });
});
