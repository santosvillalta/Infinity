/**
 * R-234 parte A (docs/03-funcionalidades/PAGINA_DE_ERRO.md). Escritos ANTES do código.
 * (1) Leitura do código: as telas de erro não podem depender do que pode estar quebrado (banco, serviços, sessão, ambiente) nem
 *     mostrar a mensagem do erro. (2) Renderização real: o texto certo em cada situação.
 */
import { existsSync, readFileSync } from "node:fs";
import { beforeEach, describe, expect, it, vi } from "vitest";
import * as React from "react";
import { renderToStaticMarkup } from "react-dom/server";
(globalThis as unknown as { React: typeof React }).React = React;

const FILES = {
  global: "src/app/global-error.tsx",
  root: "src/app/error.tsx",
  store: "src/app/(storefront)/error.tsx",
  admin: "src/app/(admin)/admin/error.tsx",
  storeView: "src/components/errors/store-error.tsx",
  adminView: "src/components/errors/admin-error.tsx",
} as const;
const read = (p: string) => readFileSync(p, "utf8");

describe("os quatro arquivos de erro existem e são componentes de navegador", () => {
  for (const [nome, p] of Object.entries(FILES)) {
    it(`${nome}: ${p}`, () => { expect(existsSync(p)).toBe(true); });
  }
  for (const p of [FILES.global, FILES.root, FILES.store, FILES.admin]) {
    it(`${p} começa com "use client"`, () => { expect(read(p).trimStart()).toMatch(/^(\/\*[\s\S]*?\*\/\s*)?(\/\/.*\n\s*)*["']use client["']/); });
  }
});

describe("não dependem do que pode estar quebrado", () => {
  const todos = [FILES.global, FILES.root, FILES.store, FILES.admin, FILES.storeView, FILES.adminView];
  for (const p of todos) {
    it(`${p}: sem banco, serviços, sessão nem ambiente`, () => {
      const src = existsSync(p) ? read(p) : "ARQUIVO AUSENTE";
      expect(src).not.toBe("ARQUIVO AUSENTE");
      expect(src).not.toMatch(/from ["']@\/modules\/|from ["']@\/lib\/(db|auth|env|prisma)|from ["']@config\/env|from ["']@\/integrations\/|@prisma\/client|server-only|\(storefront\)\/layout/);
    });
    it(`${p}: nunca mostra a mensagem, a pilha nem o nome do erro`, () => {
      const src = existsSync(p) ? read(p) : "ARQUIVO AUSENTE";
      expect(src).not.toBe("ARQUIVO AUSENTE");
      expect(src).not.toMatch(/error\.message|error\.stack|error\.name|String\(error\)|JSON\.stringify\(error/);
    });
    it(`${p}: não promete guardar o digitado (parte B) nem diz "já foi avisado"`, () => {
      const src = existsSync(p) ? read(p) : "ARQUIVO AUSENTE";
      expect(src).not.toBe("ARQUIVO AUSENTE");
      expect(src).not.toMatch(/12 horas|guardado neste computador|[Jj]á foi avisado/);
    });
  }
  it("global-error só importa React (nada do app) e traz seu próprio <html>/<body> e estilo claro/escuro", () => {
    const src = existsSync(FILES.global) ? read(FILES.global) : "";
    expect(src).toMatch(/<html lang="pt-BR"/);
    expect(src).toMatch(/<body/);
    expect(src).toMatch(/prefers-color-scheme: dark/);
    const imports = [...src.matchAll(/^import .* from ["']([^"']+)["']/gm)].map((m) => m[1]);
    expect(imports.filter((i) => !["react"].includes(i))).toEqual([]);
  });
});

// ---------------------------------------------------------------- renderização real
let pathname = "/";
let online = true;
vi.mock("next/navigation", () => ({ usePathname: () => pathname, useRouter: () => ({ refresh: () => undefined, push: () => undefined }) }));
vi.mock("next/link", () => ({ default: ({ href, children, ...r }: { href: string; children: React.ReactNode } & Record<string, unknown>) => React.createElement("a", { href, ...r }, children) }));
beforeEach(() => { pathname = "/"; online = true; Object.defineProperty(globalThis, "navigator", { value: { get onLine() { return online; } }, configurable: true }); });
const reset = () => undefined;

describe("loja: página comum", () => {
  it("texto, carrinho guardado, botões e os dois caminhos; nada técnico", async () => {
    pathname = "/c/pixels";
    const { StoreError } = await import("../store-error");
    const h = renderToStaticMarkup(React.createElement(StoreError, { reset }));
    expect(h).toContain("Não conseguimos abrir esta página agora.");
    expect(h).toContain("O problema é nosso, não seu.");
    expect(h).toContain("carrinho continua guardado neste aparelho");
    expect(h).toContain("Tentar de novo");
    expect(h).toMatch(/href="\/"[^>]*>[^<]*Voltar para o início/);
    expect(h).toContain('href="/c"');
    expect(h).toContain('href="/institucional/contato"');
    expect(h).not.toMatch(/não pague de novo/);
    expect(h).not.toMatch(/digest|Código para o suporte/);
  });
});

describe("loja: páginas de compra e pagamento", () => {
  for (const p of ["/checkout", "/checkout/pagamento", "/pedido/abc"]) {
    it(`${p}: manda não pagar de novo, não promete carrinho, dá caminho para os pedidos e o atendimento`, async () => {
      pathname = p;
      const { StoreError } = await import("../store-error");
      const h = renderToStaticMarkup(React.createElement(StoreError, { reset }));
      expect(h).toContain("Se você acabou de pagar, não pague de novo");
      expect(h).toContain('href="/meus-pedidos"');
      expect(h).toContain('href="/institucional/contato"');
      expect(h).not.toMatch(/carrinho continua guardado/);
      expect(h).toContain("Tentar de novo");
    });
  }
});

describe("painel", () => {
  it("seção conhecida: 'Voltar para Produtos', código do suporte só com digest, nada de 12 horas", async () => {
    pathname = "/admin/produtos/abc";
    const { AdminError } = await import("../admin-error");
    const h = renderToStaticMarkup(React.createElement(AdminError, { error: Object.assign(new Error("segredo interno: SELECT * FROM x"), { digest: "3f9a2c1d" }), reset }));
    expect(h).toContain("Não conseguimos carregar esta tela agora.");
    expect(h).toContain("Pode ser a internet ou um problema nosso.");
    expect(h).toContain("Tentar de novo");
    expect(h).toMatch(/href="\/admin\/produtos"[^>]*>Voltar para Produtos/);
    expect(h).toContain("Código para o suporte: 3f9a2c1d");
    expect(h).not.toMatch(/segredo interno|SELECT/);
    expect(h).not.toMatch(/12 horas|guardado/);
  });
  it("sem digest: não mostra a linha do código", async () => {
    pathname = "/admin/pedidos";
    const { AdminError } = await import("../admin-error");
    const h = renderToStaticMarkup(React.createElement(AdminError, { error: new Error("x"), reset }));
    expect(h).not.toContain("Código para o suporte");
  });
  it("rota sem seção: 'Voltar para a visão geral'", async () => {
    pathname = "/admin/dev-forcar-erro";
    const { AdminError } = await import("../admin-error");
    const h = renderToStaticMarkup(React.createElement(AdminError, { error: new Error("x"), reset }));
    expect(h).toMatch(/href="\/admin"[^>]*>Voltar para a visão geral/);
  });
  it("sem internet: troca a frase e NÃO promete guardar o digitado", async () => {
    pathname = "/admin/produtos/abc"; online = false;
    const { AdminError } = await import("../admin-error");
    const h = renderToStaticMarkup(React.createElement(AdminError, { error: new Error("x"), reset, offline: true }));
    expect(h).toContain("Parece que a internet caiu");
    expect(h).not.toMatch(/12 horas|guardado/);
    expect(h).toContain("Tentar de novo");
  });
});
