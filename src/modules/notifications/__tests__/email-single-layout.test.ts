/**
 * "Um layout só" travado por teste (revisão do #68, B-7): nenhum arquivo do código monta HTML de e-mail à mão. Todo e-mail vem de
 * `email-layout.ts` (fonte única do visual e do escape). Um e-mail novo que escreva `<p>…` num template-string dentro de
 * `src/modules` faz este teste falhar — o caminho é descrever o conteúdo em blocos (`renderEmail`).
 * Lê o código (sem banco).
 */
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, sep } from "node:path";
import { describe, expect, it } from "vitest";

const walk = (dir: string): string[] => readdirSync(dir).flatMap((n) => { const p = join(dir, n); return statSync(p).isDirectory() ? (n === "__tests__" || n === "node_modules" ? [] : walk(p)) : [p]; });
const sources = walk(join("src", "modules")).filter((f) => f.endsWith(".ts"));
/** Template-string / aspas com tag de bloco ou de documento de e-mail (`<p>`, `<table`, `<html`, `<div`, `<ul>`, `<li>`). */
const RAW_HTML = /[`"']<(?:p|table|tr|td|html|div|ul|li|h1|body)[\s>]/;
/** Quem PODE montar HTML: o layout (único) e as máscaras de texto que o próprio layout usa. */
const ALLOWED = new Set([join("src", "modules", "notifications", "email-layout.ts")]);

describe("um layout só (revisão do #68, B-7)", () => {
  it("só o email-layout.ts monta HTML de e-mail em src/modules (nenhum <p>, <table>, <html>, <div>… à mão)", () => {
    const offenders = sources.filter((f) => !ALLOWED.has(f)).filter((f) => RAW_HTML.test(readFileSync(f, "utf8"))).map((f) => f.split(sep).join("/"));
    expect(offenders).toEqual([]);
  });
  it("todo chamador de remetente (`.send({`) em src/modules recebe o conteúdo de montadores — nenhum `html:` literal", () => {
    const withLiteralHtml = sources.filter((f) => /\bhtml:\s*[`"']/.test(readFileSync(f, "utf8"))).map((f) => f.split(sep).join("/"));
    expect(withLiteralHtml).toEqual([]);
  });
  it("o detector funciona (um texto de e-mail à mão seria pego)", () => {
    expect(RAW_HTML.test("const html = `<p>Olá</p>`")).toBe(true);
    expect(RAW_HTML.test("const x = a < b && c > d")).toBe(false);
  });
});

describe("prévia 32 — link real do aviso da pós-venda para quem comprou sem conta (revisão do PR #79, B-2)", () => {
  it("usa /meus-pedidos?numero=N (o link de staffCustomerLink), nunca /pedido/N", () => {
    const line = readFileSync("scripts/dev/email-previews.ts", "utf8").split("\n").find((l) => l.includes('"32-falar-com-cliente-cancelamento"')) ?? "";
    expect(line).toContain("/meus-pedidos?numero=2");
    expect(line).not.toMatch(/\/pedido\/\d/);
  });
});
