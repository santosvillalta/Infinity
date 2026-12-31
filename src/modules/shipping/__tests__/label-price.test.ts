import { describe, expect, it, vi } from "vitest";
import { comparedToPaid, paidSentence, parseBoxes, plannedByStore, splitDeclared, suggestBox } from "../label-price";
import { MelhorEnvioProvider } from "@/integrations/shipping/melhorenvio/melhorenvio-provider";

vi.mock("@/modules/settings/settings.service", () => ({ getSetting: async () => "" }));
vi.mock("@/modules/ops/ops-signals", () => ({ recordOpsSignal: vi.fn() }));

const vol = (weightGrams: number, heightMm: number, widthMm: number, lengthMm: number) => ({ weightGrams, heightMm, widthMm, lengthMm });
const box = { weight: "2320", height: "28", width: "15", length: "20" };

describe("caixa sugerida (R-237 P3)", () => {
  it("peso e altura somados (caixas empilhadas); largura e comprimento, os maiores", () => {
    expect(suggestBox([{ quantity: 2, volume: vol(1000, 120, 150, 100) }, { quantity: 1, volume: vol(320, 40, 100, 200) }])).toEqual({ weight: "2320", height: "28", width: "15", length: "20" });
    expect(suggestBox([{ quantity: 1, volume: vol(50, 5, 105, 100) }])).toEqual({ weight: "50", height: "0,5", width: "10,5", length: "10" });
  });
  it("item sem peso e medidas: campos vazios (nunca inventa)", () => {
    const vazia = { weight: "", height: "", width: "", length: "" };
    expect(suggestBox([{ quantity: 1, volume: vol(100, 10, 10, 10) }, { quantity: 1, volume: null }])).toEqual(vazia);
    expect(suggestBox([])).toEqual(vazia);
  });
});

describe("o que foi digitado", () => {
  it("aceita vírgula ou ponto nos centímetros e grama inteira", () => {
    expect(parseBoxes([box, { weight: "100", height: "0,5", width: "10.5", length: "20" }])).toEqual({ boxes: [vol(2320, 280, 150, 200), vol(100, 5, 105, 200)] });
  });
  it("recusa vazio, zero, texto, número enorme, milhar com ponto, nenhuma caixa e mais de 10", () => {
    for (const bad of [{ weight: "" }, { weight: "0" }, { weight: "2.320" }, { weight: "1e5" }, { weight: "999999" }, { height: "-1" }, { height: "abc" }, { width: "0" }, { length: "1000" }]) {
      expect(parseBoxes([{ ...box, ...bad }]), JSON.stringify(bad)).toHaveProperty("error");
    }
    expect(parseBoxes([])).toHaveProperty("error");
    expect(parseBoxes(Array(11).fill(box))).toHaveProperty("error");
    expect(parseBoxes("x" as never)).toHaveProperty("error");
    expect(parseBoxes([null as never])).toHaveProperty("error");
  });
  it("o valor declarado é o dos itens, dividido entre as caixas sem perder centavo", () => {
    expect(splitDeclared(100, 3)).toEqual([34, 33, 33]);
    expect(splitDeclared(46880, 1)).toEqual([46880]);
  });
});

describe("comparação com o que o cliente pagou", () => {
  it("diz quem paga a diferença", () => {
    expect(comparedToPaid(2290, 2430)).toMatchObject({ tone: "worse", text: expect.stringMatching(/^a loja paga R\$\s1,40 a mais$/) });
    expect(comparedToPaid(2290, 1980)).toMatchObject({ tone: "better", text: expect.stringMatching(/^sobra R\$\s3,10$/) });
    expect(comparedToPaid(2290, 2290)).toMatchObject({ tone: "even", text: "igual ao que o cliente pagou" });
  });
  it("frase do topo: pago, grátis, a combinar e com parte do frete paga pela loja", () => {
    expect(paidSentence(2290, { displayName: "Correios PAC" })).toMatch(/^O cliente pagou R\$\s22,90 de frete e escolheu Correios PAC\.$/);
    expect(paidSentence(0, { displayName: "Correios PAC" })).toBe("O cliente não pagou frete. Escolheu Correios PAC.");
    expect(paidSentence(0, { priceStatus: "not_quoted", displayName: "A combinar" })).toBe("O frete deste pedido ficou a combinar.");
    expect(paidSentence(500, { displayName: "X", storeSubsidyCents: 1000 })).toMatch(/A loja já ia pagar R\$\s10,00 desse frete\.$/);
    expect(paidSentence(4000, { provider: "quote", displayName: "Frete acordado no orçamento" })).toMatch(/^O cliente pagou R\$\s40,00 de frete, combinado no orçamento\.$/);
    expect(paidSentence(3000, null)).toMatch(/^O cliente pagou R\$\s30,00 de frete\.$/);
  });
});

describe("M1 da r314: com parte do frete paga pela loja, o mesmo dinheiro não é contado duas vezes", () => {
  const reais = (s: string) => s.replace(/\s/g, " ");
  const linha = (pago: number, chosen: Parameters<typeof plannedByStore>[0], preco: number) => reais(comparedToPaid(pago, preco, plannedByStore(chosen)).text);
  it("o que a loja já ia pagar: o frete grátis com teto e, com cupom de frete, o resto cotado", () => {
    expect(plannedByStore({ storeSubsidyCents: 1500 })).toBe(1500);
    expect(plannedByStore({ freeByCoupon: true, quotedCents: 2430 })).toBe(2430);
    expect(plannedByStore({ storeSubsidyCents: 1500, freeByCoupon: true, quotedCents: 930 })).toBe(2430);
    expect(plannedByStore({ displayName: "PAC" })).toBe(0);
    expect(plannedByStore(null)).toBe(0);
    expect(reais(paidSentence(0, { displayName: "PAC", freeByCoupon: true, quotedCents: 2430 }))).toBe("O cliente não pagou frete. Escolheu PAC. A loja já ia pagar R$ 24,30 desse frete.");
  });
  // cliente + loja = preço da etiqueta, sempre
  it.each([
    ["parte pela loja, mesmo preço", 930, { storeSubsidyCents: 1500 }, 2430, "a loja paga R$ 15,00, como previsto"],
    ["parte pela loja, mais cara", 930, { storeSubsidyCents: 1500 }, 3890, "R$ 14,60 além do previsto"],
    ["parte pela loja, mais barata", 930, { storeSubsidyCents: 1500 }, 1980, "sobram R$ 4,50 do previsto"],
    ["parte pela loja, abaixo do que o cliente pagou", 930, { storeSubsidyCents: 1500 }, 800, "a loja não paga nada e ainda sobra R$ 1,30"],
    ["frete grátis total, mesmo preço", 0, { storeSubsidyCents: 2430 }, 2430, "a loja paga R$ 24,30, como previsto"],
    ["frete grátis total, mais cara", 0, { storeSubsidyCents: 2430 }, 2700, "R$ 2,70 além do previsto"],
    ["cupom de frete grátis, mais barata", 0, { freeByCoupon: true, quotedCents: 2430 }, 1980, "sobram R$ 4,50 do previsto"],
    ["sem parte da loja, mais cara", 2290, null, 2430, "a loja paga R$ 1,40 a mais"],
    ["sem parte da loja, mais barata", 2290, null, 1980, "sobra R$ 3,10"],
    ["sem parte da loja, igual", 2290, null, 2290, "igual ao que o cliente pagou"],
  ] as const)("%s", (_n, pago, chosen, preco, esperado) => {
    expect(linha(pago, chosen, preco)).toBe(esperado);
  });
});

describe("B1 da r314: caixa acima do limite diz o limite", () => {
  it.each([{ weight: "250000" }, { height: "400" }, { width: "300,1" }, { length: "1200" }, { weight: "1000000" }])("%o", (over) => {
    expect(parseBoxes([{ ...box, ...over }])).toEqual({ error: "A caixa passa do limite deste formulário: até 200 kg de peso e 300 cm em cada medida. Divida em mais caixas." });
  });
  it("diz qual caixa; o que só está mal escrito continua pedindo para preencher", () => {
    expect(parseBoxes([box, { ...box, height: "400" }])).toEqual({ error: expect.stringMatching(/^A caixa 2 passa do limite/) });
    expect(parseBoxes([{ ...box, weight: "2.320" }])).toEqual({ error: expect.stringMatching(/^Preencha peso/) });
    expect(parseBoxes([{ ...box, weight: "200000", height: "300" }])).toHaveProperty("boxes");
  });
});

describe("O1 da r314: preço vazio ou que não é número nunca vira R$ 0,00", () => {
  const input = { originZip: "01001000", destinationZip: "04567000", subtotalCents: 0, packages: [{ ...vol(100, 10, 110, 160), quantity: 1, unitPriceCents: 1000 }] };
  const prices = async (service: Record<string, unknown>) => (await new MelhorEnvioProvider("token-de-teste", false,
    (async () => new Response(JSON.stringify([{ id: 1, name: "PAC", ...service }]))) as typeof fetch, "contato@exemplo.test").quote(input)).map((o) => o.priceCents);
  it.each([{ price: "" }, { custom_price: "" }, { price: "  " }, { custom_price: "", price: "24.30" }, { price: null }, { custom_price: null, price: null }, {},
    { price: "abc" }, { price: false }, { price: [] }, { price: "-1" }])("descartada: %o", async (s) => { expect(await prices(s)).toEqual([]); });
  // o que já valia continua igual, no quadro do pedido e no checkout
  it.each([
    [{ price: "24.30" }, 2430], [{ price: 24.3 }, 2430], [{ custom_price: "19.80", price: "24.30" }, 1980], [{ custom_price: null, price: "24.30" }, 2430],
    [{ price: "0.00" }, 0], [{ price: 0 }, 0],
  ] as const)("mantida: %o → %i", async (s, cents) => { expect(await prices(s)).toEqual([cents]); });
});

describe("adaptador do Melhor Envio: diz o motivo, sem mudar o que o checkout recebe", () => {
  const input = { originZip: "01001000", destinationZip: "04567000", subtotalCents: 0, packages: [{ ...vol(100, 10, 110, 160), quantity: 1, unitPriceCents: 1000 }] };
  const ok = [{ id: 1, name: "PAC", company: { name: "Correios" }, price: "24.30", delivery_time: 7 }, { id: 2, name: "SEDEX", error: "não atende" }];
  const me = (reply: () => Promise<Response>, token: string | undefined = "token-de-teste") => new MelhorEnvioProvider(token, false, reply as typeof fetch, "contato@exemplo.test");
  const res = (status: number, body: unknown) => async () => new Response(JSON.stringify(body), { status });
  it.each([
    ["sem chave", me(res(200, ok), ""), "not_connected"],
    ["chave recusada", me(res(401, {})), "refused"],
    ["403", me(res(403, {})), "refused"],
    ["fora do ar", me(res(503, {})), "no_response"],
    ["muitas consultas", me(res(429, {})), "no_response"],
    ["caixa não aceita", me(res(422, {})), "no_service"],
    ["sem resposta", me(async () => { throw new Error("timeout"); }), "no_response"],
    ["resposta que não é lista", me(res(200, { x: 1 })), "no_response"],
    ["nenhum serviço atende", me(res(200, [{ id: 2, error: "não atende" }])), "no_service"],
  ])("%s", async (_n, provider, reason) => {
    expect(await provider.quoteDetailed(input)).toEqual({ ok: false, reason });
    expect(await provider.quote(input)).toEqual([]);
  });
  it("com preço: as mesmas opções que o checkout já recebia", async () => {
    const r = await me(res(200, ok)).quoteDetailed(input);
    expect(r).toMatchObject({ ok: true, options: [{ serviceCode: "1", displayName: "Correios PAC", priceCents: 2430, etaDays: 7 }] });
    expect(await me(res(200, ok)).quote(input)).toEqual(r.ok ? r.options : null);
  });
});
