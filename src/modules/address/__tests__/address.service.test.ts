import { afterEach, describe, expect, it, vi } from "vitest";
import { addressLookup } from "@config/address";
import { allowAddressRequest, lookupPostalCode, resetAddressRateForTests, searchAddresses, setAddressProviderForTests } from "../address.service";
import { AddressProviderError, type AddressCandidate, type AddressLookupProvider } from "../ports/address-lookup-provider";

const A = (zip: string, over: Partial<AddressCandidate> = {}): AddressCandidate => ({ zip, street: "Avenida Andrômeda", district: "Jardim Satélite", city: "São José dos Campos", state: "SP", range: null, ...over });
function fake(over: Partial<AddressLookupProvider> = {}) {
  const p = { id: "fake", lookupByPostalCode: vi.fn(async () => A("12230000")), searchAddress: vi.fn(async () => [A("12230000"), A("12233000", { district: "Bosque" })]), ...over };
  setAddressProviderForTests(p as AddressLookupProvider); return p;
}
const Q = { street: "Avenida Andr", city: "São José dos Campos", state: "SP" };
afterEach(() => { setAddressProviderForTests(undefined); vi.useRealTimers(); vi.spyOn(console, "warn").mockRestore(); });

describe("address.service — CEP", () => {
  it("válido → encontrado; CEP inexistente → not_found; mal formado nem chega ao provedor", async () => {
    const p = fake();
    expect(await lookupPostalCode("12230-000")).toMatchObject({ status: "found", address: { zip: "12230000", city: "São José dos Campos" } });
    expect(p.lookupByPostalCode).toHaveBeenCalledWith("12230000", expect.any(AbortSignal));   // só o CEP vai ao provedor
    fake({ lookupByPostalCode: vi.fn(async () => null) });
    expect(await lookupPostalCode("99999999")).toEqual({ status: "not_found" });
    const q = fake();
    for (const bad of ["123", "1234567890", "", "abcdefgh"]) expect(await lookupPostalCode(bad)).toEqual({ status: "invalid" });
    expect(await lookupPostalCode({ zip: "12230000" } as never)).toEqual({ status: "invalid" });
    expect(q.lookupByPostalCode).not.toHaveBeenCalled();
  });
  it("provedor fora do ar → unavailable (nunca lança) e NÃO é guardado em cache; sucesso é guardado", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const down = fake({ lookupByPostalCode: vi.fn(async () => { throw new AddressProviderError("http"); }) });
    expect(await lookupPostalCode("12230000")).toEqual({ status: "unavailable" });
    expect(await lookupPostalCode("12230000")).toEqual({ status: "unavailable" });
    expect(down.lookupByPostalCode).toHaveBeenCalledTimes(2);
    const ok = fake();
    await lookupPostalCode("12230000"); await lookupPostalCode("12230-000");
    expect(ok.lookupByPostalCode).toHaveBeenCalledTimes(1);                                   // cache
    expect(String(vi.mocked(console.warn).mock.calls[0][0])).not.toMatch(/12230/);            // log sem o CEP
  });
  it("timeout do serviço corta provedor que não responde", async () => {
    vi.useFakeTimers();
    fake({ lookupByPostalCode: vi.fn(() => new Promise<never>(() => undefined)) });
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const r = lookupPostalCode("12230000");
    await vi.advanceTimersByTimeAsync(addressLookup.timeoutMs + 10);
    expect(await r).toEqual({ status: "unavailable" });
  });
  it("desligado (provedor null) → unavailable", async () => {
    setAddressProviderForTests(null);
    expect(await lookupPostalCode("12230000")).toEqual({ status: "unavailable" });
  });
});

describe("address.service — rua → candidatos", () => {
  it("rua curta ou sem cidade/UF não chama o provedor; só UF+cidade+rua são enviados", async () => {
    const p = fake();
    expect(await searchAddresses({ ...Q, street: "Av" })).toEqual({ status: "invalid", reason: "short" });
    expect(await searchAddresses({ ...Q, city: "" })).toEqual({ status: "invalid", reason: "context" });
    expect(await searchAddresses({ ...Q, state: "XX" })).toEqual({ status: "invalid", reason: "context" });
    expect(p.searchAddress).not.toHaveBeenCalled();
    await searchAddresses({ ...Q, zipPrefix: "12" });
    expect(p.searchAddress).toHaveBeenCalledWith({ state: "SP", city: "São José dos Campos", street: "Avenida Andr" }, expect.any(AbortSignal));
  });
  it("entrada grande, caracteres inválidos e campos extras são recusados antes do provedor", async () => {
    const p = fake();
    expect(await searchAddresses({ ...Q, street: "a".repeat(81) })).toMatchObject({ status: "invalid" });
    for (const s of ["Rua <script>", "Rua ../../x", "Rua %2F", "Rua\u0000x", "Rua/ABC"]) expect(await searchAddresses({ ...Q, street: s })).toMatchObject({ status: "invalid", reason: "chars" });
    expect(await searchAddresses({ ...Q, email: "x@y.com" })).toMatchObject({ status: "invalid" });   // mass assignment
    expect(p.searchAddress).not.toHaveBeenCalled();
  });
  it("vários resultados; contexto de cidade/UF e CEP parcial reduzem a ambiguidade; nenhum resultado", async () => {
    fake({ searchAddress: vi.fn(async () => [A("12230000"), A("12233000"), A("13000000", { city: "Campinas" })]) });
    expect(await searchAddresses(Q)).toMatchObject({ status: "found", results: [{ zip: "12230000" }, { zip: "12233000" }] });   // outra cidade fora
    expect(await searchAddresses({ ...Q, zipPrefix: "12233" })).toMatchObject({ status: "found", results: [{ zip: "12233000" }] });
    fake({ searchAddress: vi.fn(async () => []) });
    expect(await searchAddresses({ ...Q, street: "Rua Inexistente" })).toEqual({ status: "not_found" });
  });
  it("mesma pesquisa (com outra caixa/acentos) vem do cache; limita a quantidade exibida", async () => {
    const p = fake({ searchAddress: vi.fn(async () => Array.from({ length: 40 }, (_, i) => A(String(12230000 + i)))) });
    const r = await searchAddresses(Q); await searchAddresses({ ...Q, street: "avenida ANDR", city: "sao jose dos campos" });
    expect(p.searchAddress).toHaveBeenCalledTimes(1);
    expect(r.status === "found" && r.results.length).toBe(addressLookup.search.maxResults);
  });
  it("provedor falha → unavailable", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    fake({ searchAddress: vi.fn(async () => { throw new AddressProviderError("malformed"); }) });
    expect(await searchAddresses(Q)).toEqual({ status: "unavailable" });
  });
});

describe("address.service — rate limit por IP", () => {
  it("bloqueia depois do limite e separa CEP de rua", () => {
    const ip = "203.0.113.9"; resetAddressRateForTests(ip);
    for (let i = 0; i < addressLookup.rate.postalCode.max; i++) expect(allowAddressRequest("cep", ip)).toBe(true);
    expect(allowAddressRequest("cep", ip)).toBe(false);
    expect(allowAddressRequest("rua", ip)).toBe(true);
    resetAddressRateForTests(ip);
  });
});
