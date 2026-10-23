/**
 * Opções do `pnpm ops:backup-restore` (R-04), numa lista fechada — separadas do ponto de entrada (que roda ao ser importado) para teste.
 * LGPD, PR-L2 (R-08 §14.6): a restauração EXIGE a escolha sobre as lápides: `--lapides <arquivo>` (a lista de fora mais nova, reaplicada
 * no banco e na pasta novos antes de liberar) ou `--sem-lapides` (o banco fica marcado e a prontidão bloqueia até o `ops:privacy-reapply`).
 */
import { termSafe } from "@/modules/ops/security-audit";

export type BackupRestoreArgs = { file: string; object: string; version: string; key: string; dir: string; lapides: string | null };
const VALUED = ["--arquivo", "--objeto", "--versao", "--chave", "--pasta", "--lapides"] as const;

export function parseBackupRestoreArgs(argv: string[]): BackupRestoreArgs | { error: string } {
  const got = new Map<string, string>(); let semLapides = false;
  for (let i = 0; i < argv.length; i++) {
    const tok = argv[i]!;
    if (tok === "--sem-lapides") { if (semLapides) return { error: "opção repetida: --sem-lapides" }; semLapides = true; continue; }
    if (!(VALUED as readonly string[]).includes(tok)) return { error: tok.startsWith("-") ? `opção desconhecida: ${termSafe(tok, 40)}` : `argumento solto: ${termSafe(tok, 40)}` };
    if (got.has(tok)) return { error: `opção repetida: ${tok}` };
    const v = argv[i + 1];
    if (v === undefined || v.startsWith("-") || !v.trim()) return { error: `falta o valor de ${tok}` };
    got.set(tok, v.trim()); i++;
  }
  const g = (k: string) => got.get(k) ?? "";
  if ((!g("--arquivo") && !g("--objeto")) || (g("--arquivo") && g("--objeto"))) return { error: "use --arquivo OU --objeto" };
  if (!g("--chave") || !g("--pasta")) return { error: "faltam --chave e --pasta" };
  if (g("--versao") && !g("--objeto")) return { error: "--versao só vale com --objeto" };
  if (semLapides === !!g("--lapides")) return { error: "escolha --lapides <arquivo da lista de fora mais nova> OU --sem-lapides (LGPD, R-08 §14.6)" };
  return { file: g("--arquivo"), object: g("--objeto"), version: g("--versao"), key: g("--chave"), dir: g("--pasta"), lapides: g("--lapides") || null };
}
