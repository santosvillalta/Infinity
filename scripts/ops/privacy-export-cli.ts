/**
 * `pnpm ops:privacy-export --email "<e-mail>" --operador "<nome>" --saida "<pasta>"` (LGPD, PR-L1; R-08 §5 passo 4 e §13).
 * Separado do ponto de entrada para ser testado de ponta a ponta (tests/db/privacy-export.test.ts).
 *  - Só leitura dos dados do titular. Grava os dois arquivos pedidos e uma linha de auditoria SEM o e-mail.
 *  - Opções numa lista fechada (lição do `ops:fiscal-declare`): nada de opção desconhecida, `--opcao=valor`, repetida, valor que
 *    começa com "-" ou argumento solto. Operador com nome de verdade (`src/lib/declarations.ts`).
 *  - A pasta tem de existir e ficar FORA do repositório (o arquivo tem dado pessoal e nunca pode ir para um commit). Nunca
 *    sobrescreve: cria arquivos novos ("wx"), legíveis só pelo dono do processo, com nome sem o e-mail.
 *  - O terminal mostra os nomes dos arquivos e as contagens, nunca o conteúdo.
 */
import { randomBytes } from "node:crypto";
import { realpathSync, statSync, unlinkSync, writeFileSync } from "node:fs";
import path from "node:path";
import { z } from "zod";
import { declarerProblem } from "@/lib/declarations";
import { buildPrivacyExport, privacyExportText, recordPrivacyExport } from "@/modules/privacy/privacy-export.service";
import { termSafe } from "@/modules/ops/security-audit";

export const USAGE = 'Uso: pnpm ops:privacy-export --email "<e-mail do titular>" --operador "<seu nome>" --saida "<pasta fora do repositório>"';
const REPO_ROOT = path.resolve(__dirname, "../..");
const OPTIONS = ["--email", "--operador", "--saida"] as const;
type Option = (typeof OPTIONS)[number];
export type PrivacyExportArgs = { email: string; operador: string; saida: string };

/** Lista fechada: as três opções, cada uma uma vez e com valor. */
export function parsePrivacyExportArgs(argv: string[]): PrivacyExportArgs | { error: string } {
  const got = new Map<Option, string>();
  for (let i = 0; i < argv.length; i++) {
    const tok = argv[i]!;
    if (!(OPTIONS as readonly string[]).includes(tok))
      return { error: tok.startsWith("-") ? `opção desconhecida: ${termSafe(tok, 40)}` : `argumento solto: ${termSafe(tok, 40)} (use aspas depois da opção)` };
    if (got.has(tok as Option)) return { error: `opção repetida: ${tok}` };
    const value = argv[i + 1];
    if (value === undefined || value.startsWith("-")) return { error: `falta o valor de ${tok}` };
    got.set(tok as Option, value); i++;
  }
  for (const o of OPTIONS) if (!got.get(o)?.trim()) return { error: `falta ${o}` };
  const email = z.string().trim().toLowerCase().max(254).email().safeParse(got.get("--email"));
  if (!email.success) return { error: "e-mail inválido" };
  const operador = got.get("--operador")!.trim();
  const p = declarerProblem(operador);
  if (p) return { error: `operador ${p}` };
  return { email: email.data, operador, saida: got.get("--saida")!.trim() };
}

/** A pasta existe, é pasta e fica fora do repositório (comparando caminhos reais, sem diferença de maiúsculas no Windows). */
export function outputDirProblem(dir: string, repoRoot = REPO_ROOT): string | null {
  let real: string;
  try {
    if (!statSync(dir).isDirectory()) return "não é uma pasta";
    real = realpathSync(dir);
  } catch { return "a pasta não existe"; }
  const norm = (x: string) => (process.platform === "win32" ? x.toLowerCase() : x);
  const rel = path.relative(norm(realpathSync(repoRoot)), norm(real));
  if (rel === "" || (!rel.startsWith("..") && !path.isAbsolute(rel))) return "fica dentro do repositório (o arquivo tem dado pessoal e não pode ir para um commit)";
  return null;
}

type Deps = { out?: (s: string) => void; err?: (s: string) => void; now?: Date; suffix?: () => string };

/** Roda o comando. Devolve 0 (arquivo gerado), 1 (sem cadastro ou não deu para gravar) ou 2 (uso errado). */
export async function runPrivacyExport(argv: string[], deps: Deps = {}): Promise<number> {
  const out = deps.out ?? ((s: string) => console.log(s)); const err = deps.err ?? ((s: string) => console.error(s));
  const a = parsePrivacyExportArgs(argv);
  if ("error" in a) { err(`Recusado: ${a.error}. Nada foi gerado.`); err(USAGE); return 2; }
  const dirProblem = outputDirProblem(a.saida);
  if (dirProblem) { err(`Recusado: a pasta de saída ${dirProblem}. Nada foi gerado.`); return 2; }

  const now = deps.now ?? new Date();
  const built = await buildPrivacyExport(a.email, now);
  if (!built) {
    await recordPrivacyExport({ operador: a.operador, email: a.email, customerId: null, encontrado: false });
    err("Nenhum cadastro nem orçamento com esse e-mail. Nada foi gerado (a tentativa ficou registrada na auditoria, sem o e-mail).");
    return 1;
  }
  const base = `dados-titular-${now.toISOString().replace(/[-:]/g, "").slice(0, 15)}-${(deps.suffix ?? (() => randomBytes(3).toString("hex")))()}`;
  const jsonPath = path.join(a.saida, `${base}.json`); const txtPath = path.join(a.saida, `${base}.txt`);
  try {
    writeFileSync(jsonPath, JSON.stringify(built.arquivo, null, 2) + "\n", { flag: "wx", mode: 0o600 });
  } catch { err("Não deu para gravar o arquivo (já existe um com esse nome ou a pasta não aceita). Nada foi gerado."); return 1; }
  try {
    writeFileSync(txtPath, privacyExportText(built.arquivo), { flag: "wx", mode: 0o600 });
  } catch {
    try { unlinkSync(jsonPath); } catch { /* o .json fica: avisado abaixo */ }
    err("Não deu para gravar o resumo; o arquivo completo foi apagado. Nada foi gerado.");
    return 1;
  }
  const contagens = { pedidos: built.arquivo.pedidos.length, orcamentos: built.arquivo.orcamentos.length, conversas: built.arquivo.conversas.length };
  await recordPrivacyExport({ operador: a.operador, email: a.email, customerId: built.customerId, encontrado: true, contagens });
  out(`Arquivos gerados em ${a.saida}:`);
  out(`  ${base}.json (completo, formato aberto)`);
  out(`  ${base}.txt (resumo para ler)`);
  out(`Conteúdo: ${contagens.pedidos} pedido(s), ${contagens.orcamentos} orçamento(s), ${contagens.conversas} conversa(s).`);
  out("Antes de enviar: LEIA o arquivo. Envie SÓ para o e-mail cadastrado e registre o envio (R-08 §5). Depois do envio, apague os arquivos desta pasta.");
  return 0;
}
