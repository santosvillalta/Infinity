/**
 * O processo foi iniciado POR ESTE arquivo de job (`tsx src/jobs/<nome>.ts`)? Compara o NOME EXATO do arquivo de `argv[1]` —
 * nunca um pedaço do caminho: o runner do CI fica em `/actions-runner/...`, e a trava antiga do worker (`/runner/`) subia o
 * worker inteiro dentro de qualquer teste que importasse `runner.ts` (CI do PR #61, run 38206193212).
 */
export function isEntrypoint(argv1: string | undefined, name: string): boolean {
  if (!argv1) return false;
  const file = argv1.split(/[\\/]/).pop() ?? "";
  return file === `${name}.ts` || file === `${name}.js` || file === `${name}.mjs` || file === `${name}.cjs`;
}
