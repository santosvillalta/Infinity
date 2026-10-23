/**
 * R-141 — o Prisma escolhe o motor pela versão do OpenSSL que acha no sistema. Sem `openssl` na hora do `prisma generate`,
 * ele gera o motor 1.1.x; o estágio `tools` roda com libssl3 (vem com o postgresql-client) e procura o 3.0.x → worker, backup,
 * seed e prontidão sem motor. Guarda estática: o `openssl` entra no `base` (de onde saem deps/build/tools, antes do 1º
 * `pnpm install`) e no `app`. A prova real é `scripts/ci/docker-image-smoke.sh` (constrói e roda as imagens).
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const dockerfile = readFileSync(path.resolve(__dirname, "../../Dockerfile"), "utf8").replace(/\r\n/g, "\n");
/** Texto de cada estágio (`FROM … AS nome` até o próximo FROM), com as continuações de linha juntadas. */
const stage = (name: string) => {
  const m = new RegExp(`^FROM [^\\n]* AS ${name}\\n([\\s\\S]*?)(?=^FROM |(?![\\s\\S]))`, "m").exec(dockerfile);
  if (!m) throw new Error(`estágio ${name} não encontrado`);
  // sem comentários (o texto deles cita `pnpm install`) e com as continuações de linha juntadas
  return m[1]!.split("\n").filter((l) => !/^\s*#/.test(l)).join("\n").replace(/\\\n/g, " ");
};
const installsOpenssl = (text: string) =>
  text.split("\n").some((l) => /^RUN\b/.test(l) && /apt-get install\b/.test(l) && /(^|\s)openssl(\s|$)/.test(l));

describe("R-141 — openssl nas imagens antes do prisma generate", () => {
  it("o estágio base instala o openssl antes de qualquer pnpm install / prisma generate", () => {
    const base = stage("base");
    expect(installsOpenssl(base), "o estágio base precisa de RUN apt-get install … openssl").toBe(true);
    const idx = base.search(/apt-get install[^\n]*openssl/);
    const firstInstall = base.search(/pnpm (install|prisma generate)/);
    if (firstInstall >= 0) expect(idx).toBeLessThan(firstInstall);
  });

  it("deps, build e tools herdam do base", () => {
    for (const [name, parent] of [["deps", "base"], ["build", "deps"], ["tools", "deps"]] as const)
      expect(dockerfile, `${name} deve vir de ${parent}`).toMatch(new RegExp(`^FROM ${parent} AS ${name}$`, "m"));
  });

  it("o estágio app (imagem própria) também instala o openssl", () => {
    expect(installsOpenssl(stage("app")), "o estágio app precisa de RUN apt-get install … openssl").toBe(true);
  });
});
