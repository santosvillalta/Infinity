import { describe, expect, it } from "vitest";
import { normalizeQuery } from "../normalize";
import { explain, rankCandidates, type Candidate, type VocabMatch } from "../rank";

const c = (p: Partial<Candidate> & { id: string; name: string; sku: string }): Candidate => ({ gtin: null, categoryId: null, categoryName: null, brandName: null, pitch: null, ambiente: null, identifiers: [], ...p });
const MRV208 = c({ id: "mrv208", sku: "RCV-MRV208N", name: "Receiving card Novastar MRV208-N", categoryId: "rcv", categoryName: "Placas receptoras", brandName: "Novastar" });
const MRV412 = c({ id: "mrv412", sku: "RCV-MRV412", name: "Receiving card Novastar MRV412", categoryId: "rcv", categoryName: "Placas receptoras", brandName: "Novastar" });
const DH = c({ id: "dh7508", sku: "RCV-DH7508", name: "Receiving card DH7508", categoryId: "rcv", categoryName: "Placas receptoras", identifiers: [{ alias: "DH", offerId: null }] });
const PIXOUT = c({ id: "pixout", sku: "PIX-P39-OUT", name: "Pixel/lâmpada LED P3.9 outdoor", categoryId: "pix", categoryName: "Pixels / Lâmpadas LED", pitch: 3.9, ambiente: "Outdoor",
  identifiers: [{ alias: "PIX-P39-1000", offerId: "off1000" }] });
const PIXIN = c({ id: "pixin", sku: "PIX-P39-IN", name: "Pixel LED P3.9 indoor", categoryId: "pix", categoryName: "Pixels / Lâmpadas LED", pitch: 3.9, ambiente: "Indoor" });
const PCB = c({ id: "pcb", sku: "PCB-P39", name: "PCB/módulo LED P3.9 indoor/outdoor", categoryId: "pcb", categoryName: "Módulos / PCB", pitch: 3.9 });   // ambiente desconhecido
const ALL = [MRV208, MRV412, DH, PIXOUT];
const rank = (q: string, vocab: VocabMatch[] = []) => rankCandidates(normalizeQuery(q), ALL, vocab);
const ids = (q: string, vocab: VocabMatch[] = []) => rank(q, vocab).map((h) => h.productId);

describe("ranking explicável", () => {
  it("código exato vence e isola: MRV208 / mrv 208 → só o MRV208-N; DH7508 → só ele", () => {
    expect(ids("MRV208")).toEqual(["mrv208"]); expect(ids("mrv 208")).toEqual(["mrv208"]);
    expect(ids("DH7508")).toEqual(["dh7508"]);
    expect(explain(rank("MRV208")[0])).toMatch(/code_exact|model_prefix/);
  });
  it("código de pack antigo aponta a oferta, sem duplicar o produto", () => {
    const [h] = rank("PIX-P39-1000");
    expect(h.productId).toBe("pixout"); expect(h.offerId).toBe("off1000");
    expect(rank("PIX-P39-1000")).toHaveLength(1);
  });
  it("vocabulário aprovado: receiver → categoria (as 3 receptoras); termo relacionado não iguala", () => {
    const receiver: VocabMatch = { term: "receiver", kind: "english_name", target: { type: "category", id: "rcv" } };
    expect(ids("receiver", [receiver]).sort()).toEqual(["dh7508", "mrv208", "mrv412"]);
    expect(explain(rank("receiver", [receiver])[0])).toMatch(/category_alias\(english_name:receiver\)/);
    const rel: VocabMatch = { term: "controladora", kind: "related_term", target: { type: "category", id: "rcv" } };
    const h = rank("controladora", [rel]);
    expect(h.every((x) => x.score <= 60 + 40)).toBe(true);                               // só o peso de "relacionado"
  });
  it("sinônimo por termo: externo → outdoor", () => {
    const ext: VocabMatch = { term: "externo", kind: "synonym", target: { type: "term", term: "outdoor" } };
    expect(ids("pixel externo", [ext])).toEqual(["pixout"]);
    expect(ids("pixel externo")).toEqual(["pixout"]);                                    // "pixel" já basta; o sinônimo reforça
  });
  it("pitch: P3.9 / P39 / modulo p39 acham o produto P3.9", () => {
    for (const q of ["P3.9", "P39", "p3 9", "pixel p39"]) expect(ids(q), q).toEqual(["pixout"]);
  });
  it("typo em texto: recptora / receving card; typo em código NÃO corrige em silêncio", () => {
    expect(ids("recptora").sort()).toEqual(["dh7508", "mrv208", "mrv412"]);
    expect(ids("receving card").length).toBe(3);
    expect(ids("mrv 280")).toEqual([]);                                                  // código parecido vira "você quis dizer", não resultado
  });
  it("consulta curta não vira dezenas de vagos: DH → só o alias exato", () => {
    expect(ids("DH")).toEqual(["dh7508"]);
    expect(ids("xx")).toEqual([]);
    expect(ids("banana")).toEqual([]);
  });
});

describe("hardening: atributo explícito contraditório", () => {
  const EXT: VocabMatch = { term: "externo", kind: "synonym", target: { type: "term", term: "outdoor" } };
  const INT: VocabMatch = { term: "interno", kind: "synonym", target: { type: "term", term: "indoor" } };
  const PIX = [PIXOUT, PIXIN, PCB];
  const r = (q: string, v: VocabMatch[] = []) => rankCandidates(normalizeQuery(q), PIX, v).map((h) => h.productId);
  it("ambiente pedido (direto ou por sinônimo aprovado) exclui o ambiente contrário CONHECIDO; desconhecido fica", () => {
    expect(r("pixel externo", [EXT])[0]).toBe("pixout");
    expect(r("pixel externo", [EXT])).not.toContain("pixin");
    expect(r("pixel interno", [INT])[0]).toBe("pixin"); expect(r("pixel interno", [INT])).not.toContain("pixout");
    expect(r("outdoor")).toEqual(expect.arrayContaining(["pixout", "pcb"]));             // PCB sem atributo: não é excluído
  });
  it("sem intenção inequívoca, nada é excluído (recall)", () => {
    expect(r("pixel").sort()).toEqual(["pixin", "pixout"]);
    expect(r("pixel indoor outdoor")).toEqual(expect.arrayContaining(["pixin", "pixout"]));
    expect(r("P3.9").sort()).toEqual(["pcb", "pixin", "pixout"]);                        // pitch sozinho: tipos diferentes, todos válidos
  });
  it("tipo de peça dita na consulta ordena: pixel p3.9 → pixels acima do PCB; pcb p3.9 → PCB acima dos pixels", () => {
    const px = rankCandidates(normalizeQuery("pixel p3.9"), PIX, []);
    expect(px.slice(0, 2).map((h) => h.productId).sort()).toEqual(["pixin", "pixout"]);
    expect(px[1].score).toBeGreaterThan(px[2].score * 1.5);                              // claramente acima
    const pc = rankCandidates(normalizeQuery("pcb p3.9"), PIX, []);
    expect(pc[0].productId).toBe("pcb"); expect(pc[0].score).toBeGreaterThan(pc[1].score * 1.5);
  });
  it("tensão e marca: conflito conhecido exclui; desconhecido fica", () => {
    const V = [{ ...MRV208, tensao: 5 }, MRV412, DH];
    expect(rankCandidates(normalizeQuery("receiving card 12v"), V, []).map((h) => h.productId)).not.toContain("mrv208");
    expect(rankCandidates(normalizeQuery("receiving card 12v"), V, []).map((h) => h.productId)).toContain("mrv412");
    expect(rankCandidates(normalizeQuery("receiving card 5v"), V, []).map((h) => h.productId)).toContain("mrv208");
    const other = { ...DH, brandName: "Colorlight" };
    expect(rankCandidates(normalizeQuery("receiving card novastar"), [MRV208, MRV412, { ...other, id: "colorlight" }], []).map((h) => h.productId)).not.toContain("colorlight");
    expect(rankCandidates(normalizeQuery("receiving card novastar"), [MRV208, MRV412, DH], []).map((h) => h.productId)).toContain("dh7508");   // marca desconhecida fica
  });
});