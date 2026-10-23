/**
 * `TARGET_DATABASE_URL=<banco restaurado> pnpm ops:privacy-reapply --lista "<arquivo>" [--pasta "<pasta dos arquivos restaurados>"]`
 * (LGPD, PR-L2; R-08 §14.6). O `restore.sh` chama este; o `ops:backup-restore --lapides` faz o mesmo por dentro.
 *  - A lista é a mais nova do destino do backup (`infinity-lapides/…`), baixada pelo painel do provedor. Formato fechado: qualquer desvio
 *    (inclusive chave de arquivo com "..") é recusado sem mudar nada.
 *  - Reaplica no banco ALVO (nunca adivinha: sem `TARGET_DATABASE_URL`, recusa) e apaga os arquivos listados de `<pasta>/private/…`.
 *  - Idempotente; fecha a marca de restauração (a prontidão para de bloquear).
 */
import { createHash } from "node:crypto";
import { readFileSync, statSync } from "node:fs";
import { createDbClient } from "@/lib/db";
import { parseTombstoneList, reapplyTombstones } from "@/modules/privacy/privacy-tombstones.service";
import { termSafe } from "@/modules/ops/security-audit";

export const USAGE = 'Uso: TARGET_DATABASE_URL=<banco restaurado> pnpm ops:privacy-reapply --lista "<arquivo da lista de fora>" [--pasta "<pasta dos arquivos restaurados>"]';

export function parsePrivacyReapplyArgs(argv: string[]): { lista: string; pasta: string | null } | { error: string } {
  const got = new Map<string, string>();
  for (let i = 0; i < argv.length; i++) {
    const tok = argv[i]!;
    if (tok !== "--lista" && tok !== "--pasta") return { error: tok.startsWith("-") ? `opção desconhecida: ${termSafe(tok, 40)}` : `argumento solto: ${termSafe(tok, 40)}` };
    if (got.has(tok)) return { error: `opção repetida: ${tok}` };
    const v = argv[i + 1];
    if (v === undefined || v.startsWith("-") || !v.trim()) return { error: `falta o valor de ${tok}` };
    got.set(tok, v.trim()); i++;
  }
  if (!got.get("--lista")) return { error: "falta --lista" };
  return { lista: got.get("--lista")!, pasta: got.get("--pasta") ?? null };
}

type Deps = { out?: (s: string) => void; err?: (s: string) => void; targetUrl?: string };

/** 0 = reaplicado; 1 = falhou (banco sem as tabelas, erro no meio); 2 = uso errado ou lista inválida. */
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
  const client = createDbClient(target);
  try {
    const [t] = await client.$queryRaw<{ ok: boolean }[]>`SELECT to_regclass('public.privacy_tombstones') IS NOT NULL AS ok`;
    if (!t?.ok) { err("O banco alvo não tem as tabelas da LGPD (backup anterior à migration 20261028200000): rode as migrations nele (DATABASE_URL=<alvo> pnpm db:migrate) e repita. NÃO aponte o app antes disso."); return 1; }
    out(`Lista de ${list.geradoEm.slice(0, 10)} com ${list.lapides.length} lápide(s). Confira com o registro de pedidos de privacidade (R-08 §5) se o número bate.`);
    const r = await reapplyTombstones(client, list, { filesDir: a.pasta, listSha256: createHash("sha256").update(text).digest("hex") });
    out(`Reaplicado: ${r.aplicadas} titular(es) anonimizado(s) de novo · ${r.jaPresentes} já estavam no banco · ${r.semDados} sem dados neste backup · ${r.arquivosApagados} arquivo(s) apagado(s) da pasta restaurada.`);
    if (!a.pasta) out("Sem --pasta: os arquivos da pasta restaurada NÃO foram conferidos. Rode de novo com --pasta se restaurou arquivos.");
    return 0;
  } catch (e) {
    err(`Falhou no meio (${termSafe((e as Error)?.message ?? "erro", 160)}). Cada lápide é uma transação: rode de novo (é idempotente). NÃO aponte o app antes de terminar.`);
    return 1;
  } finally { await client.$disconnect(); }
}
