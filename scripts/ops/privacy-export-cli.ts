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
import { existsSync, realpathSync, renameSync, statSync, unlinkSync, writeFileSync } from "node:fs";
import path from "node:path";
import { z } from "zod";
import { env } from "@config/env";
import { declarerProblem } from "@/lib/declarations";
import { buildPrivacyExport, privacyExportText, recordPrivacyExport } from "@/modules/privacy/privacy-export.service";
import { termSafe } from "@/modules/ops/security-audit";
import { notAnonymized } from "@/lib/anonymized-email";
import { db } from "@/lib/db";
import { findRequestForCommand, parseRequestRef, recordPrivacyRequest, requestLabel, updateRequestFromCommand } from "@/modules/privacy/privacy-requests.service";

export const USAGE = 'Uso: pnpm ops:privacy-export --email "<e-mail do titular>" --operador "<seu nome>" --saida "<pasta fora do repositório>" [--pedido LGPD-<n>]';
const REPO_ROOT = path.resolve(__dirname, "../..");
const OPTIONS = ["--email", "--operador", "--saida", "--pedido"] as const;
/** PR-L4: `--pedido` é opcional (o número do registro, `LGPD-<n>`); as outras três são obrigatórias */
const REQUIRED = ["--email", "--operador", "--saida"] as const;
type Option = (typeof OPTIONS)[number];
export type PrivacyExportArgs = { email: string; operador: string; saida: string; pedido: number | null };

/** Lista fechada: as três opções (mais o `--pedido` opcional), cada uma uma vez e com valor. */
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
  for (const o of REQUIRED) if (!got.get(o)?.trim()) return { error: `falta ${o}` };
  const email = z.string().trim().toLowerCase().max(254).email().refine(notAnonymized).safeParse(got.get("--email"));
  if (!email.success) return { error: "e-mail inválido" };
  const pedidoRaw = got.get("--pedido");
  const pedido = pedidoRaw === undefined ? null : parseRequestRef(pedidoRaw);
  if (pedidoRaw !== undefined && pedido === null) return { error: "--pedido é o número do registro de pedidos de privacidade (LGPD-<n>, na tela Pedidos de privacidade)" };
  const operador = got.get("--operador")!.trim();
  const p = declarerProblem(operador);
  if (p) return { error: `operador ${p}` };
  // baixa 9 da revisão do #94: com as opções trocadas, o e-mail iria parar na auditoria como "operador"
  if (operador.includes("@")) return { error: "operador não pode ter @ (parece um e-mail)" };
  return { email: email.data, operador, saida: got.get("--saida")!.trim(), pedido };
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
  // baixa 3 da revisão do #94: "..dados" NÃO é sair do repositório — só ".." ou ".." + separador (ou outro disco) é
  const outside = rel === ".." || rel.startsWith(`..${path.sep}`) || path.isAbsolute(rel);
  if (!outside) return "fica dentro do repositório (o arquivo tem dado pessoal e não pode ir para um commit)";
  return null;
}

type Deps = { out?: (s: string) => void; err?: (s: string) => void; now?: Date; suffix?: () => string;
  /** para teste: simular a falha da auditoria (M-1) e a falta da chave do servidor (baixa 9) */
  record?: typeof recordPrivacyExport; secretConfigured?: () => boolean };

/** Apaga o que der; devolve os que NÃO puderam ser apagados (para dizer ao operador exatamente o que ficou). */
function removeAll(paths: string[]): string[] {
  const left: string[] = [];
  for (const p of paths) { try { if (existsSync(p)) unlinkSync(p); } catch { left.push(path.basename(p)); } }
  return left;
}

/** Roda o comando. Devolve 0 (arquivo gerado), 1 (sem cadastro ou não deu para gravar) ou 2 (uso errado). */
export async function runPrivacyExport(argv: string[], deps: Deps = {}): Promise<number> {
  const out = deps.out ?? ((s: string) => console.log(s)); const err = deps.err ?? ((s: string) => console.error(s));
  const record = deps.record ?? recordPrivacyExport;
  const a = parsePrivacyExportArgs(argv);
  if ("error" in a) { err(`Recusado: ${a.error}. Nada foi gerado.`); err(USAGE); return 2; }
  // baixa 9: sem a chave do servidor a referência do e-mail usaria uma chave aleatória do processo e não se compararia depois
  if (!(deps.secretConfigured ?? (() => !!(env.AUTH_SECRET || env.APP_ENCRYPTION_KEY)))()) {
    err("Recusado: sem AUTH_SECRET ou APP_ENCRYPTION_KEY a referência do e-mail na auditoria não seria comparável. Configure a chave do servidor. Nada foi gerado.");
    return 2;
  }
  const dirProblem = outputDirProblem(a.saida);
  if (dirProblem) { err(`Recusado: a pasta de saída ${dirProblem}. Nada foi gerado.`); return 2; }

  // PR-L4: o número do registro confere ANTES de qualquer coisa (existe, está aberto, é deste e-mail)
  let linked: { id: string; number: number } | null = null;
  if (a.pedido !== null) {
    const f = await findRequestForCommand(db, { number: a.pedido, email: a.email, kinds: ["access", "export", "confirmation"] });
    if (!f.ok) { err(`Recusado: ${f.error}. Nada foi gerado.`); return 2; }
    linked = f;
  }
  const now = deps.now ?? new Date();
  const built = await buildPrivacyExport(a.email, now);
  if (!built) {
    if (linked) await updateRequestFromCommand(db, linked.id, { status: "in_progress", detail: { exportNotFoundAt: now.toISOString() }, operator: a.operador }).catch(() => undefined);
    try { await record({ operador: a.operador, email: a.email, customerId: null, encontrado: false }); }
    catch { err("A auditoria da tentativa falhou (o banco respondeu com erro)."); }
    err("Nenhum cadastro nem orçamento com esse e-mail. Nada foi gerado (a tentativa fica registrada na auditoria, sem o e-mail).");
    return 1;
  }
  const base = `dados-titular-${now.toISOString().replace(/[-:]/g, "").slice(0, 15)}-${(deps.suffix ?? (() => randomBytes(3).toString("hex")))()}`;
  const final = { json: path.join(a.saida, `${base}.json`), txt: path.join(a.saida, `${base}.txt`) };
  const temp = { json: `${final.json}.parcial`, txt: `${final.txt}.parcial` };
  if (existsSync(final.json) || existsSync(final.txt)) { err("Já existe um arquivo com esse nome na pasta; nada foi mexido. Nada foi gerado."); return 1; }
  // M-1 da revisão do #94: grava com nome TEMPORÁRIO, audita, e só então dá o nome final. Se a auditoria falhar, nada fica
  try {
    writeFileSync(temp.json, JSON.stringify(built.arquivo, null, 2) + "\n", { flag: "wx", mode: 0o600 });
    writeFileSync(temp.txt, privacyExportText(built.arquivo), { flag: "wx", mode: 0o600 });
  } catch {
    const left = removeAll([temp.json, temp.txt]);
    err(left.length ? `Não deu para gravar os arquivos, e NÃO deu para apagar: ${left.join(", ")} — apague à mão. Nada foi gerado.`
      : "Não deu para gravar os arquivos (a pasta não aceita?); os temporários foram apagados. Nada foi gerado.");
    return 1;
  }
  const contagens = { pedidos: built.arquivo.pedidos.length, orcamentos: built.arquivo.orcamentos.length, conversas: built.arquivo.conversas.length };
  try {
    await record({ operador: a.operador, email: a.email, customerId: built.customerId, encontrado: true, contagens });
  } catch {
    const left = removeAll([temp.json, temp.txt]);
    err(left.length ? `A auditoria falhou e NÃO deu para apagar: ${left.join(", ")} — apague à mão agora (tem dado pessoal). Nada foi gerado.`
      : "A auditoria falhou (o banco respondeu com erro); os arquivos temporários foram apagados. Nada foi gerado.");
    return 1;
  }
  try {
    renameSync(temp.json, final.json); renameSync(temp.txt, final.txt);
  } catch {
    const left = removeAll([temp.json, temp.txt, final.json, final.txt]);
    err(left.length ? `Não deu para dar o nome final, e NÃO deu para apagar: ${left.join(", ")} — apague à mão. A auditoria registrou a exportação.`
      : "Não deu para dar o nome final aos arquivos; eles foram apagados. A auditoria registrou a exportação, mas nada ficou na pasta.");
    return 1;
  }
  // PR-L4: o registro diz que o arquivo existe; "atendido" é do dono, depois de enviar (R-08 §5 passo 7)
  try {
    const detail = { exportedAt: now.toISOString(), contagens };
    if (linked) {
      if (!(await updateRequestFromCommand(db, linked.id, { status: "in_progress", detail, operator: a.operador, now }))) { out(`Registro: ${requestLabel(linked.number)} já estava fechado no painel — nada mudou nele.`); linked = null; }
    } else linked = await recordPrivacyRequest(db, { kind: "export", channel: "terminal", email: a.email, customerId: built.customerId, status: "in_progress", detail, operator: a.operador, now });
    if (linked) out(`Registro: ${requestLabel(linked.number)} fica "em andamento"; depois de enviar o arquivo, marque "atendido" na tela Pedidos de privacidade.`);
  } catch { err("ATENÇÃO: o arquivo foi gerado, mas o registro de pedidos não foi atualizado — anote na tela Pedidos de privacidade."); }
  for (const w of built.operador) out(`AVISO: ${w}`);
  out(`Arquivos gerados em ${a.saida}:`);
  out(`  ${base}.json (completo, formato aberto)`);
  out(`  ${base}.txt (resumo para ler)`);
  out(`Conteúdo: ${contagens.pedidos} pedido(s), ${contagens.orcamentos} orçamento(s), ${contagens.conversas} conversa(s).`);
  out("Antes de enviar: LEIA o arquivo. Envie SÓ para o e-mail cadastrado e registre o envio (R-08 §5). Depois do envio, apague os arquivos desta pasta.");
  return 0;
}
