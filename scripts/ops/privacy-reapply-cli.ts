/**
 * `TARGET_DATABASE_URL=<banco restaurado> pnpm ops:privacy-reapply --lista "<arquivo>" (--pasta "<pasta que contém private/>" | --sem-pasta) [--marcar-restaurado] [--confirmo-ausentes]`
 * (LGPD, PR-L2; R-08 §14.6, §14.12 e §14.13). MÉDIA-1 da conferência do delta: a pasta tem de CONTER `private/`; lápide em que nenhum arquivo está
 * na pasta deixa a marca aberta, salvo `--confirmo-ausentes` (o backup é anterior às fotos). Com `--marcar-restaurado`, titular com pendência
 * no banco (pedido, cobrança ou conversa em aberto) faz a lista ser recusada. O `restore.sh` chama este; o `ops:backup-restore --lapides` faz o mesmo por dentro.
 *  - A lista é a mais nova do destino do backup (`infinity-lapides/…`), baixada pelo painel do provedor. Formato fechado: qualquer desvio
 *    (inclusive chave de arquivo com "..") é recusado sem mudar nada; lista mais velha que o banco restaurado também (B-M3 da revisão do #99).
 *  - Só roda num banco com MARCA de restauração aberta (B-B2: uma lista plantada não anonimiza ninguém num banco que não foi restaurado). Para um
 *    banco restaurado à mão, ou o caminho de volta do rollback (§14.12, B-M4), `--marcar-restaurado` grava a marca (`manual`) antes, de propósito.
 *  - Reaplica no banco ALVO (nunca adivinha: sem `TARGET_DATABASE_URL`, recusa) e apaga os arquivos das lápides de `<pasta>/private/…`; erro ≠
 *    "não existe" mantém a marca aberta (B-M2). Idempotente; fecha a marca de restauração (a prontidão para de bloquear).
 */
import { createHash } from "node:crypto";
import { readFileSync, statSync } from "node:fs";
import { createDbClient } from "@/lib/db";
import { describeReapply, folderProblem, hasOpenRestoreMark, hasPrivacyTables, openRestoreMark, parseTombstoneList, reapplyTombstones } from "@/modules/privacy/privacy-tombstones.service";
import { termSafe } from "@/modules/ops/security-audit";

export const USAGE = 'Uso: TARGET_DATABASE_URL=<banco restaurado> pnpm ops:privacy-reapply --lista "<arquivo da lista de fora>" (--pasta "<pasta que contém private/>" | --sem-pasta) [--marcar-restaurado] [--confirmo-ausentes]';

export function parsePrivacyReapplyArgs(argv: string[]): { lista: string; pasta: string | null; marcar: boolean; confirmoAusentes: boolean } | { error: string } {
  const got = new Map<string, string>(); const flags = new Set<string>();
  for (let i = 0; i < argv.length; i++) {
    const tok = argv[i]!;
    if (tok === "--sem-pasta" || tok === "--marcar-restaurado" || tok === "--confirmo-ausentes") { if (flags.has(tok)) return { error: `opção repetida: ${tok}` }; flags.add(tok); continue; }
    if (tok !== "--lista" && tok !== "--pasta") return { error: tok.startsWith("-") ? `opção desconhecida: ${termSafe(tok, 40)}` : `argumento solto: ${termSafe(tok, 40)}` };
    if (got.has(tok)) return { error: `opção repetida: ${tok}` };
    const v = argv[i + 1];
    if (v === undefined || v.startsWith("-") || !v.trim()) return { error: `falta o valor de ${tok}` };
    got.set(tok, v.trim()); i++;
  }
  if (!got.get("--lista")) return { error: "falta --lista" };
  if (flags.has("--sem-pasta") === got.has("--pasta")) return { error: "escolha --pasta <pasta que contém private/> OU --sem-pasta" };
  if (flags.has("--confirmo-ausentes") && !got.has("--pasta")) return { error: "--confirmo-ausentes só vale com --pasta" };
  return { lista: got.get("--lista")!, pasta: got.get("--pasta") ?? null, marcar: flags.has("--marcar-restaurado"), confirmoAusentes: flags.has("--confirmo-ausentes") };
}

type Deps = { out?: (s: string) => void; err?: (s: string) => void; targetUrl?: string; removeFile?: (p: string) => void };

/** 0 = reaplicado; 1 = falhou (lista velha, arquivo preso, banco sem as tabelas, erro no meio); 2 = uso errado, lista inválida ou banco sem marca. */
export async function runPrivacyReapply(argv: string[], deps: Deps = {}): Promise<number> {
  const out = deps.out ?? ((s: string) => console.log(s)); const err = deps.err ?? ((s: string) => console.error(s));
  const a = parsePrivacyReapplyArgs(argv);
  if ("error" in a) { err(`Recusado: ${a.error}.`); err(USAGE); return 2; }
  const target = (deps.targetUrl ?? process.env.TARGET_DATABASE_URL ?? "").trim();
  if (!target) { err("Recusado: defina TARGET_DATABASE_URL (o banco RESTAURADO). Nada foi mudado."); err(USAGE); return 2; }
  let text: string;
  try { text = readFileSync(a.lista, "utf8"); } catch { err("Recusado: não deu para ler o arquivo da lista. Nada foi mudado."); return 2; }
  const list = parseTombstoneList(text);
  if ("error" in list) { err(`Recusado: a lista não é uma lista de lápides válida (${list.error}). Nada foi mudado.`); return 2; }
  if (a.pasta) { try { if (!statSync(a.pasta).isDirectory()) throw new Error(); } catch { err("Recusado: a pasta dos arquivos restaurados não existe. Nada foi mudado."); return 2; } }
  const fp = a.pasta ? folderProblem(a.pasta, list) : null;   // MÉDIA-1: antes de tocar no banco
  if (fp) { err(`Recusado: ${fp}. Nada foi mudado.`); return 2; }
  const client = createDbClient(target);
  try {
    if (!(await hasPrivacyTables(client))) { err("O banco alvo não tem as tabelas da LGPD (backup anterior à migration 20261028200000): rode as migrations nele (DATABASE_URL=<alvo> pnpm db:migrate) e repita com --marcar-restaurado. NÃO aponte o app antes disso."); return 1; }
    if (a.marcar) await openRestoreMark(client, "manual");
    if (!(await hasOpenRestoreMark(client))) {
      err("Recusado: este banco não tem marca de restauração aberta (os dois restores a gravam). Se ele foi restaurado à mão, ou é o caminho de volta do rollback (R-08 §14.12), repita com --marcar-restaurado, de propósito. Nada foi mudado.");
      return 2;
    }
    out(`Lista de ${list.geradoEm.slice(0, 16).replace("T", " ")} (UTC) com ${list.lapides.length} lápide(s). Confira com o registro de pedidos de privacidade (R-08 §5) se o número bate.`);
    const r = await reapplyTombstones(client, list, { filesDir: a.pasta, listSha256: createHash("sha256").update(text).digest("hex"), removeFile: deps.removeFile,
      confirmAbsent: a.confirmoAusentes, checkPending: a.marcar });
    const d = describeReapply(r, !!a.pasta);
    for (const l of d.lines) (d.ok ? out : err)(l);
    return d.ok ? 0 : 1;
  } catch (e) {
    err(`Falhou no meio (${termSafe((e as Error)?.message ?? "erro", 160)}). Cada lápide é uma transação: rode de novo (é idempotente). NÃO aponte o app antes de terminar.`);
    return 1;
  } finally { await client.$disconnect(); }
}
