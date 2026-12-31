/**
 * Foto da LOGO e das CORES (marca, passo 7), tirada na `main` ANTES de trocar qualquer coisa: o passo só liga a configuração
 * (`config/brand-visual.ts`) a quem já usa essas cores; nenhum arquivo de imagem, linha de CSS ou variável pode mudar um byte.
 * 1) hash e tamanho de cada arquivo da marca (SVG e `brand-data.ts` sem contar fim de linha; PNG/ICO/JPG como estão);
 * 2) todas as variáveis de cor do CSS (`--st-*`, `--ad-*`, `--brand-*`), por bloco (claro, escuro, painel).
 * `BRAND_VISUAL_UPDATE=1` regrava a foto — só num PR que diga que logo ou cor mudou DE PROPÓSITO (aprovação do dono).
 */
import { createHash } from "node:crypto";
import { readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const ROOT = path.resolve(__dirname, "../..");
const FILE = path.join(__dirname, "brand-visual-golden.json");
const TEXT = /\.(svg|ts|css)$/;

/** Arquivos da marca: tudo de `public/brand` e `public/email`, os três ícones do Next e o vetor gerado. */
function brandFiles(): string[] {
  const list = (d: string) => readdirSync(path.join(ROOT, d)).filter((n) => statSync(path.join(ROOT, d, n)).isFile()).map((n) => `${d}/${n}`);
  return [...list("public/brand"), ...list("public/email"), "src/app/favicon.ico", "src/app/icon.png", "src/app/apple-icon.png", "src/components/store/brand-data.ts"].sort();
}
const hashOf = (rel: string) => {
  let buf = readFileSync(path.join(ROOT, rel));
  if (TEXT.test(rel)) buf = Buffer.from(buf.toString("utf8").replace(/\r\n/g, "\n"));
  return `${buf.length}:${createHash("sha256").update(buf).digest("hex")}`;
};

/** Variáveis de cor do CSS por bloco: `{ "<seletor> | <@media>": { "--nome": "valor" } }`. Lê só o que importa (sem interpretar o resto do CSS). */
export function cssColorVars(css: string): Record<string, Record<string, string>> {
  const out: Record<string, Record<string, string>> = {};
  const stack: string[] = [];
  let buf = "";
  for (let i = 0; i < css.length; i++) {
    const ch = css[i]!;
    if (ch === "/" && css[i + 1] === "*") { const end = css.indexOf("*/", i + 2); i = end < 0 ? css.length : end + 1; continue; }
    if (ch === "{") { stack.push(buf.trim().replace(/\s+/g, " ")); buf = ""; continue; }
    if (ch === "}") { takeDecls(); stack.pop(); buf = ""; continue; }
    if (ch === ";") { takeDecls(); buf = ""; continue; }
    buf += ch;
  }
  function takeDecls() {
    const m = /^\s*(--(?:st|ad|brand)[a-z0-9-]*)\s*:\s*([\s\S]+?)\s*$/.exec(buf);
    if (!m) return;
    const key = stack.length ? stack.join(" | ") : "(raiz)";
    (out[key] ??= {})[m[1]!] = m[2]!.replace(/\s+/g, " ");
  }
  return out;
}

function now() {
  const files = Object.fromEntries(brandFiles().map((f) => [f, hashOf(f)]));
  const css = cssColorVars(readFileSync(path.join(ROOT, "src/app/globals.css"), "utf8"));
  return { files, css };
}

describe("logo e cores (foto da main)", () => {
  it("arquivos da marca e variáveis de cor do CSS iguais à foto guardada", () => {
    const cur = now();
    if (process.env.BRAND_VISUAL_UPDATE) { writeFileSync(FILE, JSON.stringify(cur, null, 1) + "\n"); return; }
    const before = JSON.parse(readFileSync(FILE, "utf8")) as typeof cur;
    expect(Object.keys(cur.files)).toEqual(Object.keys(before.files));
    for (const k of Object.keys(cur.files)) expect(cur.files[k], k).toBe(before.files[k]);
    expect(cur.css).toEqual(before.css);
  });
  it("a foto não está vazia: as três cores e as duas tintas estão nela", () => {
    const { css } = now();
    const all = JSON.stringify(css).toLowerCase();
    for (const c of ["#ff3355", "#1fe07a", "#2d6bff", "#0b1220", "#5b6475", "#a9b2c3"]) expect(all, c).toContain(c);
    expect(Object.keys(brandFiles()).length).toBeGreaterThan(20);
  });
  it("o leitor de CSS entende bloco dentro de @media e comentário", () => {
    const v = cssColorVars("/* --st-x: #000; */ :root { --st-a: #fff; color: red; } @media (prefers-color-scheme: dark) { :root { --st-a: #000; --brand-ink: #fff } }");
    expect(v["(raiz)"]).toBeUndefined();
    expect(v[":root"]).toEqual({ "--st-a": "#fff" });
    expect(v["@media (prefers-color-scheme: dark) | :root"]).toEqual({ "--st-a": "#000", "--brand-ink": "#fff" });
  });
});
