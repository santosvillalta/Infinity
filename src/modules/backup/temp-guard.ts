/**
 * Pastas temporárias do backup e da restauração (R-04, 2ª conferência N-4 e N-11). Elas guardam dado de cliente EM CLARO (o dump do
 * banco no servidor; o pacote decifrado no PC do técnico), então:
 *  - cada pasta nasce com o formato `<prefixo>` + 6 caracteres (mkdtemp) e com a MARCA `.infinity-tmp` dentro;
 *  - a varredura só apaga pasta com esse formato E essa marca (nunca uma pasta de nome parecido do técnico);
 *  - durante a restauração, Ctrl+C ou sinal ao processo apaga as pastas antes de sair.
 */
import { rmSync } from "node:fs";
import { mkdtemp, readdir, rm, stat, writeFile } from "node:fs/promises";
import path from "node:path";

export const TEMP_MARKER = ".infinity-tmp";
const SIGNALS = ["SIGINT", "SIGTERM", "SIGHUP"] as const;
const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Cria a pasta temporária com a marca do próprio processo. */
export async function makeTempDir(root: string, prefix: string) {
  const dir = await mkdtemp(path.join(root, prefix));
  await writeFile(path.join(dir, TEMP_MARKER), "");
  return dir;
}

/** Apaga sobras com o formato exato e a marca (e, se pedido, mais velhas que `olderThanMs`). Devolve quantas apagou. */
export async function sweepTemp(root: string, prefix: string, o: { olderThanMs?: number } = {}) {
  const shape = new RegExp(`^${escape(prefix)}[A-Za-z0-9]{6}$`);
  let n = 0;
  for (const name of await readdir(root).catch(() => [] as string[])) {
    if (!shape.test(name)) continue;
    const dir = path.join(root, name);
    const st = await stat(dir).catch(() => null);
    if (!st?.isDirectory()) continue;
    if (!(await stat(path.join(dir, TEMP_MARKER)).then(() => true, () => false))) continue;
    if (o.olderThanMs && Date.now() - st.mtimeMs < o.olderThanMs) continue;
    await rm(dir, { recursive: true, force: true }).then(() => { n++; }, () => undefined);
  }
  return n;
}

type Proc = { on(e: string, f: () => void): unknown; off(e: string, f: () => void): unknown; exit(code: number): unknown };

type CleanupOptions = { rm?: (p: string) => void; warn?: (msg: string) => void; retries?: number; waitMs?: number };
const pause = (ms: number) => { if (ms > 0) Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms); };

/**
 * Enquanto ativo, Ctrl+C / SIGTERM / SIGHUP apagam as pastas (síncrono) e saem com 130. Devolve a função que desliga.
 * 3ª conferência N3-3: no Windows o arquivo pode estar preso por um instante (o `pg_restore` ainda o segura) — tenta de novo e, se
 * mesmo assim não apagar, manda o técnico apagar ESTA pasta (tem dado em claro).
 */
export function cleanupOnSignal(paths: () => string[], proc: Proc = process as unknown as Proc, o: CleanupOptions = {}) {
  const rm = o.rm ?? ((p: string) => rmSync(p, { recursive: true, force: true }));
  const warn = o.warn ?? ((m: string) => process.stderr.write(`${m}\n`));
  const retries = o.retries ?? 5, waitMs = o.waitMs ?? (o.rm ? 0 : 200);
  const onSignal = () => {
    for (const p of paths()) {
      let done = false;
      for (let i = 0; i < retries && !done; i++) { try { rm(p); done = true; } catch { pause(waitMs); } }
      if (!done) warn(`ATENÇÃO: não consegui apagar a pasta temporária — ela tem dados de clientes EM CLARO. APAGUE esta pasta: ${p}`);
    }
    proc.exit(130);
  };
  for (const s of SIGNALS) proc.on(s, onSignal);
  return () => { for (const s of SIGNALS) proc.off(s, onSignal); };
}
