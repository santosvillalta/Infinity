/**
 * O gerador de imagens da marca, rodado numa pasta temporária (`--out`, só o que é texto, sem navegador), tem de reproduzir byte a byte os
 * arquivos de texto que estão no projeto: os 10 SVG e `brand-data.ts` (vetor da loja). Assim, trocar uma cor em `config/brand-visual.ts`
 * sem regerar a marca, ou editar `brand-data.ts` à mão, falha aqui. Os PNG/ICO dependem do Chromium: ficam na foto de hash
 * (`brand-visual-golden.test.ts`) e na prova com o gerador completo (`docs/evidence/etapa-1-marca/pr7-logo-cores.txt`).
 */
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, describe, expect, it } from "vitest";

const ROOT = path.resolve(__dirname, "../..");
const tmp = mkdtempSync(path.join(tmpdir(), "brand-gen-"));
afterAll(() => rmSync(tmp, { recursive: true, force: true }));

describe("gerador da marca (pasta temporária, só texto)", () => {
  it("reproduz os SVG e o brand-data.ts do projeto, byte a byte", () => {
    const r = spawnSync(process.execPath, ["--import", "tsx", "scripts/dev/generate-brand-assets.mjs", "--out", tmp, "--only=text"], { cwd: ROOT, encoding: "utf8", timeout: 60_000 });
    expect(r.status, r.stderr).toBe(0);
    const svgs = readdirSync(path.join(tmp, "public/brand")).filter((n) => n.endsWith(".svg")).sort();
    expect(svgs.length).toBe(10);
    for (const n of svgs) expect(readFileSync(path.join(tmp, "public/brand", n)).equals(readFileSync(path.join(ROOT, "public/brand", n))), n).toBe(true);
    const data = readFileSync(path.join(tmp, "src/components/store/brand-data.ts"));
    expect(data.includes(Buffer.from("\r\n")), "brand-data.ts sai com LF (.gitattributes fixa o do projeto)").toBe(false);
    expect(data.equals(readFileSync(path.join(ROOT, "src/components/store/brand-data.ts")))).toBe(true);
  });
  it("com --only=text não escreve imagem nenhuma", () => {
    const png = readdirSync(path.join(tmp, "public/brand")).filter((n) => /\.(png|jpg|ico)$/.test(n));
    expect(png).toEqual([]);
  });
});

describe("`--out` sem a pasta (O1 da r312)", () => {
  // sem a correção, `--out --only=text` escrevia numa pasta chamada `--only=text` dentro do projeto
  it.each([["--out", "--only=text"], ["--only=text", "--out"], ["--out"]].map((a) => [a.join(" "), a] as const))("%s: para com aviso, sem escrever nada", (_nome, args) => {
    const cwd = mkdtempSync(path.join(tmpdir(), "brand-gen-cwd-"));
    try {
      const r = spawnSync(process.execPath, [path.join(ROOT, "node_modules/tsx/dist/cli.mjs"), path.join(ROOT, "scripts/dev/generate-brand-assets.mjs"), ...args], { cwd, encoding: "utf8", timeout: 60_000 });
      expect(r.status, r.stderr).toBe(2);
      expect(r.stderr).toMatch(/--out precisa de uma pasta/);
      expect(readdirSync(cwd)).toEqual([]);                      // nenhuma pasta criada onde a pessoa estava
      expect(existsSync(path.join(ROOT, "--only=text"))).toBe(false);
    } finally { rmSync(cwd, { recursive: true, force: true }); }
  });
});
