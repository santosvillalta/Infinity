/**
 * `pnpm ops:privacy-tombstones --exportar` e/ou `--saida "<pasta>"` (LGPD, PR-L2; R-08 §14.6). Separado do ponto de entrada para teste.
 *  - `--exportar`: tenta de novo apagar os arquivos pendentes e grava a lista de fora (TODAS as lápides) como objeto NOVO no destino do
 *    backup. É o que fecha a trava `PRIVACY_TOMBSTONES` da prontidão depois de uma exportação que falhou.
 *  - `--saida <pasta>`: grava uma cópia da lista numa pasta que já existe (ex.: antes do rollback da migration, §14.10).
 * A lista não tem dado pessoal (ids, e-mail anonimizado aleatório, chaves de arquivo e marcas HMAC do cupom).
 */
import { statSync } from "node:fs";
import { exportTombstones, retryPendingFiles } from "@/modules/privacy/privacy-tombstones.service";
import { destinationFromEnv } from "@/modules/backup/setup";
import { termSafe } from "@/modules/ops/security-audit";

export const USAGE = 'Uso: pnpm ops:privacy-tombstones --exportar   e/ou   --saida "<pasta que já existe>"';

export function parsePrivacyTombstonesArgs(argv: string[]): { exportar: boolean; saida: string | null } | { error: string } {
  let exportar = false; let saida: string | null = null;
  for (let i = 0; i < argv.length; i++) {
    const tok = argv[i]!;
    if (tok === "--exportar") { if (exportar) return { error: "opção repetida: --exportar" }; exportar = true; continue; }
    if (tok === "--saida") {
      if (saida !== null) return { error: "opção repetida: --saida" };
      const v = argv[i + 1];
      if (v === undefined || v.startsWith("-") || !v.trim()) return { error: "falta o valor de --saida" };
      saida = v.trim(); i++; continue;
    }
    return { error: tok.startsWith("-") ? `opção desconhecida: ${termSafe(tok, 40)}` : `argumento solto: ${termSafe(tok, 40)}` };
  }
  if (!exportar && saida === null) return { error: "diga --exportar e/ou --saida" };
  return { exportar, saida };
}

type Deps = { out?: (s: string) => void; err?: (s: string) => void };

/** 0 = feito; 1 = falhou (destino fora do ar, pasta); 2 = uso errado. */
export async function runPrivacyTombstones(argv: string[], deps: Deps = {}): Promise<number> {
  const out = deps.out ?? ((s: string) => console.log(s)); const err = deps.err ?? ((s: string) => console.error(s));
  const a = parsePrivacyTombstonesArgs(argv);
  if ("error" in a) { err(`Recusado: ${a.error}.`); err(USAGE); return 2; }
  if (a.saida) { try { if (!statSync(a.saida).isDirectory()) throw new Error(); } catch { err("Recusado: a pasta de --saida não existe."); return 1; } }
  try {
    if (a.exportar) {
      const left = await retryPendingFiles();
      out(left ? `${left} arquivo(s) de titular removido ainda não saíram do armazenamento.` : "Nenhum arquivo pendente.");
    }
    const r = await exportTombstones({ destination: a.exportar ? destinationFromEnv() : null, saida: a.saida });
    if (r.key) out(`Lista de fora gravada no destino do backup: ${r.key} (${r.count} lápide(s)).`);
    if (r.file) out(`Cópia gravada: ${r.file} (${r.count} lápide(s)).`);
    return 0;
  } catch (e) {
    err(`Falhou: ${termSafe((e as Error)?.message ?? "erro", 160)}. A prontidão continua bloqueada enquanto houver lápide fora da lista.`);
    return 1;
  }
}
