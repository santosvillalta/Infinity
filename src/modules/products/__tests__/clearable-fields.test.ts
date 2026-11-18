import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/auth", () => ({ currentUser: async () => null }));   // `admin-action` importa o login; aqui só interessa o `formToObject`
import { formToObject } from "@/lib/admin-action";
import { productUpdateSchema } from "../products.schema";
import { CLEAR_WHEN_EMPTY, applyEmptyClears } from "../clearable-fields";

const form = (o: Record<string, string>) => { const fd = new FormData(); for (const [k, v] of Object.entries(o)) fd.set(k, v); return fd; };
/** Mesmo caminho do painel: formulário → formToObject → (correção) → schema do update. */
const parse = (o: Record<string, string>) => { const fd = form(o); return productUpdateSchema.parse(applyEmptyClears(formToObject(fd, []), (k) => fd.get(k))); };

describe("vazio = padrão da loja (Garantia e Prazo de despacho) — auditoria 18/11/2026", () => {
  it("REPRODUZ o bug: sem a correção, o campo vazio some do patch e o valor antigo fica", () => {
    const fd = form({ name: "Receiving card", warrantyText: "" });
    const patch = productUpdateSchema.parse(formToObject(fd, []));
    expect(patch.warrantyText).toBeUndefined();   // ← o update ignora: valor antigo permanece
  });
  it("com a correção: Garantia vazia grava null (volta ao texto padrão da loja)", () => {
    expect(parse({ name: "Receiving card", warrantyText: "" }).warrantyText).toBeNull();
    expect(parse({ name: "Receiving card", warrantyText: "   " }).warrantyText).toBeNull();
  });
  it("Prazo de despacho vazio também volta ao padrão (mesma promessa na tela)", () => {
    expect(parse({ name: "Receiving card", leadTimeDays: "" }).leadTimeDays).toBeNull();
  });
  it("texto preenchido continua sendo gravado", () => {
    const p = parse({ name: "Receiving card", warrantyText: "90 dias no serviço", leadTimeDays: "3" });
    expect(p.warrantyText).toBe("90 dias no serviço");
    expect(p.leadTimeDays).toBe(3);
  });
  it("campo que nem veio no envio (outra aba) NÃO é limpo", () => {
    const p = parse({ name: "Receiving card" });
    expect("warrantyText" in p).toBe(false);
    expect("leadTimeDays" in p).toBe(false);
  });
  it("os OUTROS textos opcionais não mudam de comportamento: vazio continua sendo 'não mexer'", () => {
    const p = parse({ name: "Receiving card", shortDescription: "", descriptionHtml: "", seoTitle: "", returnPolicyText: "", warrantyText: "" });
    for (const k of ["shortDescription", "descriptionHtml", "seoTitle", "returnPolicyText"] as const) expect(p[k], k).toBeUndefined();
    expect(p.warrantyText).toBeNull();
  });
  it("a lista cobre só o que a tela promete", () => {
    expect([...CLEAR_WHEN_EMPTY]).toEqual(["warrantyText", "leadTimeDays"]);
  });
});
