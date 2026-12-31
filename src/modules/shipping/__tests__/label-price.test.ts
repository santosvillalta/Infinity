import { describe, expect, it, vi } from "vitest";
import { comparedToPaid, paidSentence, parseBoxes, splitDeclared, suggestBox } from "../label-price";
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
    expect(paidSentence(500, { displayName: "X", storeSubsidyCents: 1000 })).toMatch(/A loja já pagou R\$\s10,00 desse frete\.$/);
    expect(paidSentence(4000, { provider: "quote", displayName: "Frete acordado no orçamento" })).toMatch(/^O cliente pagou R\$\s40,00 de frete, combinado no orçamento\.$/);
    expect(paidSentence(3000, null)).toMatch(/^O cliente pagou R\$\s30,00 de frete\.$/);
  });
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
