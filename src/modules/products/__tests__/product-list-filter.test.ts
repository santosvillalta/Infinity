/**
 * Filtro da lista de Produtos do painel (bug de 10/11, digest 4073915450): o formulário GET manda `status=` vazio quando a
 * Situação é "Todas" e o Zod recusava o texto vazio → "Application error". Vazio = sem filtro; valor inválido continua recusado.
 */
import { describe, expect, it } from "vitest";
import { ZodError } from "zod";
import { productListFilterSchema } from "../products.schema";

describe("productListFilterSchema", () => {
  it("Situação \"Todas\" (status vazio) com \"Só os que precisam de revisão\" = sem filtro de situação", () => {
    const f = productListFilterSchema.parse({ q: "", status: "", needsReview: true, page: "1" });
    expect(f.status).toBeUndefined();
    expect(f.needsReview).toBe(true);
    expect(f.page).toBe(1);
  });

  it("status só com espaços e categoria vazia também valem como ausentes", () => {
    const f = productListFilterSchema.parse({ status: "  ", categoryId: "" });
    expect(f.status).toBeUndefined();
    expect(f.categoryId).toBeUndefined();
  });

  it("status preenchido continua filtrando", () => {
    expect(productListFilterSchema.parse({ status: "active" }).status).toBe("active");
  });

  it("status inválido continua recusado (não vira \"sem filtro\" em silêncio)", () => {
    expect(() => productListFilterSchema.parse({ status: "publicado" })).toThrow(ZodError);
    expect(() => productListFilterSchema.parse({ categoryId: "nao-e-uuid" })).toThrow(ZodError);
  });
});
