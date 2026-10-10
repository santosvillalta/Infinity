import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { describe, expect, it } from "vitest";

/**
 * Regressão do React #418 intermitente (páginas de pedido sob carga): o React embutido no Next 15.5 não restaurava o
 * cursor de hidratação ao repetir ("replay") um HostComponent cujos filhos — linhas lazy do RSC — ainda não tinham
 * chegado; a 2ª tentativa comparava o elemento com o próprio 1º filho e a hidratação falhava. Correção oficial:
 * facebook/react#35494 (React 19.3.0), aplicada em next@15.5.25 por `patches/next@15.5.25.patch`.
 *
 * Este teste garante que os builds do React REALMENTE usados pelo Next (App Router) restauram o cursor nesse ramo —
 * pelo backport ou pela forma oficial (React ≥ 19.3). Falha se o patch se perder numa atualização do Next sem a correção.
 */
const require = createRequire(import.meta.url);
const compiled = path.join(path.dirname(require.resolve("next/package.json")), "dist/compiled");
const BUILDS = ["react-dom/cjs/react-dom-client.production.js", "react-dom/cjs/react-dom-client.development.js",
  "react-dom/cjs/react-dom-profiling.profiling.js", "react-dom/cjs/react-dom-profiling.development.js"];

/** Corpo do ramo `case 5` (HostComponent) da função de replay, até o `default:` seguinte. */
function hostComponentReplayBranch(source: string): string {
  const fn = /function replay(?:SuspendedUnitOfWork|BeginWork)\(unitOfWork\) \{/.exec(source);
  if (!fn) throw new Error("função de replay não encontrada");
  const body = source.slice(fn.index, fn.index + 4000);
  const start = body.indexOf("case 5:");
  const end = body.indexOf("default:", start);
  if (start < 0 || end < 0) throw new Error("ramo HostComponent do replay não encontrado");
  return body.slice(start, end);
}

describe("React embutido no Next: replay de HostComponent durante a hidratação", () => {
  it.each(BUILDS)("%s restaura o cursor de hidratação antes do replay", (rel) => {
    const branch = hostComponentReplayBranch(readFileSync(path.join(compiled, rel), "utf8"));
    const restores = /popHydrationStateOnInterruptedWork\(/.test(branch)
      || (/popToNextHostParent\(/.test(branch) && /nextHydratableInstance = \w+\.stateNode/.test(branch));
    expect(restores).toBe(true);
  });
});
