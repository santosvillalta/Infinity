import { describe, expect, it, vi } from "vitest";
import { ViaCepProvider } from "../viacep-provider";
import { AddressProviderError } from "@/modules/address/ports/address-lookup-provider";

const BASE = "https://viacep.example/ws";
const json = (body: unknown, status = 200) => new Response(typeof body === "string" ? body : JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
const make = (impl: (url: string, init?: RequestInit) => Promise<Response>) => { const f = vi.fn(impl); return { f, p: new ViaCepProvider(f as unknown as typeof fetch, BASE) }; };
const sig = () => new AbortController().signal;
const SE = { cep: "01001-000", logradouro: "Praça da Sé", complemento: "lado ímpar", bairro: "Sé", localidade: "São Paulo", uf: "SP", ibge: "3550308" };

describe("ViaCEP — CEP → endereço", () => {
  it("CEP válido: normaliza (8 dígitos, UF, faixa) e chama SÓ a URL do CEP, sem credenciais", async () => {
    const { f, p } = make(async () => json(SE));
    expect(await p.lookupByPostalCode("01001000", sig())).toEqual({ zip: "01001000", street: "Praça da Sé", district: "Sé", city: "São Paulo", state: "SP", range: "lado ímpar" });
    expect(f.mock.calls[0][0]).toBe(`${BASE}/01001000/json/`);
    expect(f.mock.calls[0][1]).toMatchObject({ credentials: "omit", redirect: "error" });
    expect(JSON.stringify(f.mock.calls[0][1])).not.toMatch(/cookie|authorization/i);
  });
  it("CEP inexistente ({erro:'true'}) e formato recusado (400) → null, sem erro", async () => {
    expect(await make(async () => json({ erro: "true" })).p.lookupByPostalCode("99999999", sig())).toBeNull();
    expect(await make(async () => json("", 400)).p.lookupByPostalCode("00000000", sig())).toBeNull();
  });
  it("CEP geral (sem logradouro e sem bairro) continua válido com cidade/UF", async () => {
    expect(await make(async () => json({ ...SE, logradouro: "", bairro: "" })).p.lookupByPostalCode("01001000", sig())).toMatchObject({ street: "", district: "", city: "São Paulo" });
  });
  it("fonte não confiável: HTML/controle removidos; resposta malformada, 5xx, rede e timeout viram AddressProviderError", async () => {
    const dirty = await make(async () => json({ ...SE, logradouro: "<img src=x onerror=alert(1)>Rua‮ X", bairro: "<script>" })).p.lookupByPostalCode("01001000", sig());
    expect(dirty!.street).not.toMatch(/[<>‮]/); expect(dirty!.district).toBe("script");
    await expect(make(async () => json("não é json")).p.lookupByPostalCode("01001000", sig())).rejects.toMatchObject({ reason: "malformed" });
    await expect(make(async () => json({ ...SE, uf: "XX" })).p.lookupByPostalCode("01001000", sig())).rejects.toMatchObject({ reason: "malformed" });
    await expect(make(async () => json({}, 503)).p.lookupByPostalCode("01001000", sig())).rejects.toMatchObject({ reason: "http" });
    await expect(make(async () => { throw new TypeError("fetch failed"); }).p.lookupByPostalCode("01001000", sig())).rejects.toMatchObject({ reason: "network" });
    const c = new AbortController(); c.abort();
    await expect(make(async () => { throw Object.assign(new Error("aborted"), { name: "AbortError" }); }).p.lookupByPostalCode("01001000", c.signal)).rejects.toBeInstanceOf(AddressProviderError);
    await expect(make(async () => json("x".repeat(300_000))).p.lookupByPostalCode("01001000", sig())).rejects.toMatchObject({ reason: "malformed" });
  });
});

describe("ViaCEP — logradouro → candidatos", () => {
  it("monta /UF/cidade/rua codificados e descarta itens malformados", async () => {
    const { f, p } = make(async () => json([SE, { ...SE, cep: "abc" }, "lixo", { ...SE, cep: "01002-000", bairro: "Centro" }]));
    const r = await p.searchAddress({ state: "SP", city: "São Paulo", street: "Praça da Sé" }, sig());
    expect(r.map((x) => x.zip)).toEqual(["01001000", "01002000"]);
    expect(f.mock.calls[0][0]).toBe(`${BASE}/SP/S%C3%A3o%20Paulo/Pra%C3%A7a%20da%20S%C3%A9/json/`);
  });
  it("nenhum resultado e resposta que não é lista", async () => {
    expect(await make(async () => json([])).p.searchAddress({ state: "SP", city: "São Paulo", street: "Zzz" }, sig())).toEqual([]);
    await expect(make(async () => json({ a: 1 })).p.searchAddress({ state: "SP", city: "São Paulo", street: "Zzz" }, sig())).rejects.toMatchObject({ reason: "malformed" });
  });
});
