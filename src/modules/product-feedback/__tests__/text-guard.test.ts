/**
 * Checagem automática do texto PÚBLICO (pergunta e avaliação) — desenho §4: telefone, e-mail, @usuário, CPF/CNPJ, link e palavrão
 * são recusados no envio. Função pura e LINEAR (V-52): entrada enorme termina rápido.
 */
import { describe, expect, it } from "vitest";
import { guardPublicText } from "../text-guard";

const flags = (t: string) => guardPublicText(t).flags;

describe("guardPublicText", () => {
  it("texto técnico normal passa (medidas, modelos, pitch, tensões, quantidades)", () => {
    for (const ok of ["Funciona com módulo de 1/8 de varredura?", "Serve no painel P3.9 de 500 × 500 mm com controlador NovaStar MRV412?",
      "A fonte é de 5 V 40 A? Preciso de 2.000 unidades.", "Vem com cabo HUB75 de 16 pinos?", "O receiving card DH7508 aceita 256 x 256?",
      "Comprei 3 em 2025 e funcionaram bem.", "Preço de 189,90 está certo?", "Modelo 2023-11 tem garantia?"])
      expect(flags(ok), ok).toEqual([]);
  });
  it("M-1 da revisão do #171: datas e medidas com barra NÃO são telefone", () => {
    for (const ok of ["Comprei em 30/10/2026, ainda tem garantia?", "Chegou dia 01/01/2025 e parou em 15/02/2025.", "Aguenta 1000/1000 ciclos?",
      "Funciona em 1920/1080 e 3840/2160?", "Varredura 1/16 com 320/160 mm de módulo?", "Pedido de 30/10/2026 às 14:30."])
      expect(flags(ok), ok).not.toContain("phone");
  });
  it("r175: telefone disfarçado com barra no meio ou letra no lugar de número também é pego", () => {
    for (const t of ["me chama no 11 9876/54321", "11/98765/4321", "fone 11o98765o4321", "liga 1l9876l5432", "11 9876i5432"])
      expect(flags(t), t).toContain("phone");
    // M-1 da revisão do #180: separadores SEGUIDOS (espaço duplo, " - ", " . ") continuam a sequência — a main pegava todos estes
    for (const t of ["11 - 98765 - 4321", "11 - 3456 - 7890", "11  98765  4321", "11 . 98765 . 4321", "+55 - 11 - 98765 - 4321", "11--98765--4321",
      "(11) 9876/54321", "11 9876 / 54321"])
      expect(flags(t), t).toContain("phone");
    for (const ok of ["Fiquei em 1o lugar com ele", "Funciona em 1920/1080?", "Chegou em 30/10/2026 às 10h", "Módulo P2.5 de 320/160 mm, 64x32",
      // B-2 da revisão do #176: medida com barra seguida de número solto não é telefone
      "Roda em 1920/1080 60Hz?", "Aguenta 100/100 1000 horas?", "Saída 3840/2160 60 quadros", "Lote 1/2025 10/2025", "Comprei 12/2025, 10 peças"])
      expect(flags(ok), ok).not.toContain("phone");
  });
  it("telefone: com DDD, com espaço, ponto, traço, parênteses, +55, e palavras como zap/whats", () => {
    for (const t of ["me chama no 11 98765-4321", "(11) 98765 4321", "11987654321", "+55 11 9 8765.4321", "liga 3456-7890", "chama no zap", "meu whats é esse", "whatsapp"])
      expect(flags(t), t).toContain("phone");
  });
  it("e-mail e @usuário", () => {
    expect(flags("escreve pra fulano@gmail.com")).toContain("email");
    expect(flags("fulano arroba gmail ponto com")).toContain("email");
    expect(flags("me segue no @fulano_led")).toContain("handle");
  });
  it("CPF e CNPJ (com e sem pontuação)", () => {
    for (const t of ["meu cpf 123.456.789-09", "cpf 12345678909", "CNPJ 12.345.678/0001-95", "12345678000195"]) expect(flags(t), t).toContain("document");
  });
  it("link: http, www e domínio", () => {
    for (const t of ["veja em http://x.com", "www.concorrente.com.br", "compra em loja.com.br mais barato", "ml.com/abc"]) expect(flags(t), t).toContain("link");
  });
  it("palavrão como palavra inteira, sem acento e sem caixa — sem pegar pedaço de palavra comum", () => {
    expect(flags("que PORRA é essa")).toContain("profanity");
    expect(flags("Desgraçado de produto")).toContain("profanity");
    for (const ok of ["Computador", "circuito", "acumulador", "escuro", "putativo"]) expect(flags(ok), ok).not.toContain("profanity");
  });
  it("ReDoS: entrada longa e maliciosa termina em menos de 100 ms", () => {
    const evil = ["1 ".repeat(20_000), "a@".repeat(20_000), "-".repeat(50_000) + "x", "1.".repeat(20_000) + "a", "www.".repeat(10_000)];
    for (const t of evil) { const t0 = performance.now(); guardPublicText(t); expect(performance.now() - t0, `${t.slice(0, 6)}…`).toBeLessThan(100); }
  });
  it("mensagem para o cliente diz O QUE tirar, em português, e não revela regra interna", () => {
    expect(guardPublicText("liga 11 98765-4321").message).toMatch(/telefone/);
    expect(guardPublicText("fulano@gmail.com").message).toMatch(/e-mail/);
    expect(guardPublicText("www.x.com").message).toMatch(/link/);
    expect(guardPublicText("Serve no P5?").message).toBeNull();
  });
});
