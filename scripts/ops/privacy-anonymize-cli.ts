/**
 * `pnpm ops:privacy-anonymize --email "<e-mail>" --operador "<nome>" --pedido "<referência>"` (LGPD, PR-L2; R-08 §5 passo 6 e §14).
 * Separado do ponto de entrada para ser testado de ponta a ponta (tests/db/privacy-anonymize.test.ts).
 *  - Opções numa lista fechada (lição do `ops:fiscal-declare`); operador com nome de verdade e sem "@"; `--pedido` é a referência do
 *    pedido do titular no registro do dono (G-12), nunca o e-mail (sem "@").
 *  - Palavra própria da ação: ANONIMIZAR, digitada num terminal. Sem terminal, só ENSAIO num banco `_test` (`PRIVACY_ANONYMIZE_CONFIRM`),
 *    nunca em produção.
 *  - O terminal mostra contagens e motivos (número do pedido ou da conversa), nunca dado pessoal. A anonimização é irreversível.
 */
import { z } from "zod";
import { db } from "@/lib/db";
import { env } from "@config/env";
import { declarerProblem } from "@/lib/declarations";
import { isProductionRuntime } from "@/lib/runtime-env";
import { notAnonymized } from "@/lib/anonymized-email";
import { executeAnonymization, previewAnonymization, recordRefusal } from "@/modules/privacy/privacy-anonymize.service";
import { exportTombstones } from "@/modules/privacy/privacy-tombstones.service";
import { findRequestForCommand, parseRequestRef, recordPrivacyRequest, requestLabel, updateRequestFromCommand } from "@/modules/privacy/privacy-requests.service";
import { destinationFromEnv } from "@/modules/backup/setup";
import { termSafe } from "@/modules/ops/security-audit";
import { restoreLockConflict } from "@/modules/auth/admin-mfa.service";
import { confirmWord, isInteractive } from "./backup-tty";
import { isTestDatabaseName } from "./fiscal-declare-cli";
import type { Readable, Writable } from "node:stream";

export const USAGE = 'Uso: pnpm ops:privacy-anonymize --email "<e-mail do titular>" --operador "<seu nome>" --pedido "<referência do pedido no seu registro>" --identidade (resposta-do-email-cadastrado | codigo-no-email-cadastrado)';
const OPTIONS = ["--email", "--operador", "--pedido", "--identidade"] as const;
type Option = (typeof OPTIONS)[number];
/**
 * A-M3 da revisão do #99 — como a identidade foi conferida (R-08 §5 passo 2), numa lista fechada; vai para a auditoria:
 *  - `resposta-do-email-cadastrado`: o pedido veio do próprio e-mail cadastrado, ou o titular respondeu a partir dele;
 *  - `codigo-no-email-cadastrado`: a equipe mandou um código ao e-mail cadastrado e o titular o devolveu.
 */
export const IDENTITY_CHECKS = ["resposta-do-email-cadastrado", "codigo-no-email-cadastrado"] as const;
export type PrivacyAnonymizeArgs = { email: string; operador: string; pedido: string; identidade: (typeof IDENTITY_CHECKS)[number] };
const WORD = "ANONIMIZAR";

/** Lista fechada: as três opções, cada uma uma vez e com valor. */
export function parsePrivacyAnonymizeArgs(argv: string[]): PrivacyAnonymizeArgs | { error: string } {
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
  const email = z.string().trim().toLowerCase().max(254).email().refine(notAnonymized).safeParse(got.get("--email"));
  if (!email.success) return { error: "e-mail inválido (ou já anonimizado)" };
  const operador = got.get("--operador")!.trim();
  const p = declarerProblem(operador);
  if (p) return { error: `operador ${p}` };
  if (operador.includes("@")) return { error: "operador não pode ter @ (parece um e-mail)" };
  const pedido = got.get("--pedido")!.trim();
  if (pedido.length > 80 || pedido.includes("@") || /[\p{Cc}\p{Cf}]/u.test(pedido)) return { error: "--pedido é a referência curta do pedido no seu registro (até 80 caracteres, sem @ e sem e-mail)" };
  const identidade = got.get("--identidade")!.trim();
  if (!(IDENTITY_CHECKS as readonly string[]).includes(identidade))
    return { error: `--identidade diz como a identidade foi conferida pelo e-mail CADASTRADO (R-08 §5 passo 2): ${IDENTITY_CHECKS.join(" ou ")}` };
  return { email: email.data, operador, pedido, identidade: identidade as PrivacyAnonymizeArgs["identidade"] };
}

type Io = { input?: Readable; output?: Writable; interactive?: boolean };
type Deps = { out?: (s: string) => void; err?: (s: string) => void; now?: Date; databaseName?: () => Promise<string>;
  /** para teste: a falta da chave do servidor e a corrida com o checkout */
  secretConfigured?: () => boolean; beforeCommit?: () => Promise<void>; beforeApply?: () => Promise<void>; deleteFiles?: (keys: string[]) => Promise<string[]> };

const STAYS = [
  "FICAM (guarda fiscal e defesa, até o fim do 5º ano depois da venda — D-3; a limpeza por prazo é o PR-L4): pedidos com nome, documento e endereço da",
  "  compra, pagamentos, estornos, devoluções, notas e etiquetas, anotações da equipe e mensagens da equipe. O e-mail sai de todos eles.",
];

/**
 * O Postgres derrubou a transação por concorrência? A regra do 2FA (`restoreLockConflict`: `P2034` do Prisma em consulta de MODELO,
 * `meta.code` `40P01`/`55P03`, ou o texto) e, além dela, a falha de serialização (`40001`) — baixa 2 da conferência do delta 2 do #99.
 */
export const isConcurrencyAbort = (e: unknown) => restoreLockConflict(e)
  || /\b40001\b|could not serialize/i.test(`${(e as Error)?.message ?? ""} ${JSON.stringify((e as { meta?: unknown })?.meta ?? {})}`);

async function currentDatabaseName() {
  const [row] = await db.$queryRaw<{ name: string }[]>`SELECT current_database()::text AS name`;
  return row?.name ?? "";
}

/** Roda o comando. 0 = anonimizado (ou já estava); 1 = recusado/cancelado/nada encontrado; 2 = uso errado. */
export async function runPrivacyAnonymize(argv: string[], io: Io = {}, deps: Deps = {}): Promise<number> {
  const out = deps.out ?? ((s: string) => console.log(s)); const err = deps.err ?? ((s: string) => console.error(s));
  const a = parsePrivacyAnonymizeArgs(argv);
  if ("error" in a) { err(`Recusado: ${a.error}. Nada foi mudado.`); err(USAGE); return 2; }
  if (!(deps.secretConfigured ?? (() => !!(env.AUTH_SECRET || env.APP_ENCRYPTION_KEY)))()) {
    err("Recusado: sem AUTH_SECRET ou APP_ENCRYPTION_KEY a referência do e-mail e a marca do cupom não seriam comparáveis. Configure a chave do servidor. Nada foi mudado.");
    return 2;
  }
  const terminal = io.interactive ?? isInteractive();
  if (!terminal) {
    if (isProductionRuntime()) { err("Sem terminal interativo em produção: a confirmação só vale digitada num terminal. Nada foi mudado."); return 1; }
    if (!isTestDatabaseName(await (deps.databaseName ?? currentDatabaseName)())) {
      err("Sem terminal, só um ENSAIO num banco de teste (nome terminado em _test) — este banco não é. Rode num terminal. Nada foi mudado.");
      return 1;
    }
  }
  // PR-L4 (R-08_L4 §3): `--pedido LGPD-<n>` confere ANTES de qualquer coisa que o pedido existe, está aberto e é DESTE e-mail (HMAC igual);
  // texto livre continua valendo (e vira uma linha nova no registro, sem o texto)
  const ref = parseRequestRef(a.pedido);
  let linked: { id: string; number: number } | null = null;
  if (ref !== null) {
    const f = await findRequestForCommand(db, { number: ref, email: a.email, kinds: ["anonymize"] });
    if (!f.ok) { err(`Recusado: ${f.error}. Nada foi mudado.`); return 2; }
    linked = f;
  }
  const register = async (status: "in_progress" | "done", detail: Record<string, unknown>, customerId: string | null) => {
    try {
      if (linked) {
        // B-5 da revisão do #102: pedido fechado no painel enquanto o comando rodava não muda — e o terminal diz isso
        if (!(await updateRequestFromCommand(db, linked.id, { status, detail, operator: a.operador }))) { out(`Registro: ${requestLabel(linked.number)} já estava fechado no painel — nada mudou nele; confira a situação na tela.`); return; }
      } else linked = await recordPrivacyRequest(db, { kind: "anonymize", channel: "terminal", email: a.email, customerId, status, detail, operator: a.operador });
      out(`Registro: ${requestLabel(linked.number)} — ${status === "done" ? "atendido" : "continua aberto (motivos anotados)"}.`);
    } catch { err("ATENÇÃO: o registro de pedidos não foi atualizado — anote na tela Pedidos de privacidade."); }
  };
  const now = deps.now ?? new Date();
  const pre = await previewAnonymization(a.email, now);
  if (pre.status === "already") {
    out(`Já anonimizado (este e-mail) em ${pre.at.toISOString().slice(0, 10)} — nada a fazer.`);
    if (linked) await register("done", { alreadyAnonymizedAt: pre.at.toISOString() }, null);
    return 0;
  }
  if (pre.status === "not_found") {
    await recordRefusal({ operador: a.operador, pedido: a.pedido, email: a.email, customerId: null, reasons: ["nenhum cadastro, pedido ou orçamento com esse e-mail"] }).catch(() => undefined);
    err("Nenhum cadastro, pedido ou orçamento com esse e-mail. Nada foi mudado (a tentativa fica na auditoria, sem o e-mail).");
    return 1;
  }
  if (pre.reasons.length) {
    await recordRefusal({ operador: a.operador, pedido: a.pedido, email: a.email, customerId: pre.customerId, reasons: pre.reasons }).catch(() => undefined);
    err("Recusado — ainda não dá para anonimizar (R-08 §14.3). Nada foi mudado. Resolva e rode de novo:");
    for (const r of pre.reasons) err(`  - ${r}`);
    if (linked) await register("in_progress", { lastRefusal: { at: now.toISOString(), motivos: pre.reasons.slice(0, 30) } }, pre.customerId);
    return 1;
  }
  out([
    "ANONIMIZAR o titular (LGPD — R-08 §14). É IRREVERSÍVEL.",
    `Encontrado: ${pre.customerId ? "um cadastro" : "nenhum cadastro"}, ${pre.counts.pedidos} pedido(s), ${pre.counts.orcamentos} orçamento(s).`,
    // A-M3: os números (não são dado pessoal) para cruzar com o pedido do titular — um e-mail digitado errado mostra outros pedidos
    `Pedidos: ${pre.numeros.pedidos.slice(0, 50).map((n) => `#${n}`).join(", ") || "nenhum"}${pre.numeros.pedidos.length > 50 ? " …" : ""} · orçamentos: ${pre.numeros.orcamentos.slice(0, 50).map((n) => `#${n}`).join(", ") || "nenhum"}${pre.numeros.orcamentos.length > 50 ? " …" : ""}`,
    "CONFIRA: são estes os pedidos e orçamentos do titular que pediu a exclusão? Se não forem, cancele (Ctrl+C).",
    "MUDA: nome e contatos do cadastro, senha, endereços salvos, sessões e códigos; o e-mail de pedidos, orçamentos e avisos vira um endereço anonimizado;",
    "  texto do cliente no pós-venda e nas conversas; fotos e anexos dele; orçamentos sem pedido; estatística dos pedidos. O e-mail real fica livre.",
    ...STAYS,
    `Operador: ${a.operador} · pedido do titular: ${a.pedido} · identidade: ${a.identidade}`,
    "ANTES: o estorno de todo pedido já foi CONCLUÍDO e o cliente foi AVISADO pelo Atendimento (D-9)? Depois daqui, a loja não tem mais o e-mail dele.",
  ].join("\n"));
  if (!(await confirmWord(`Digite ${WORD} para anonimizar: `, WORD, { ...io, interactive: terminal, envVar: "PRIVACY_ANONYMIZE_CONFIRM" }))) {
    err("Cancelado — nada foi mudado."); return 1;
  }
  let r: Awaited<ReturnType<typeof executeAnonymization>>;
  try {
    r = await executeAnonymization({ email: a.email, operador: a.operador, pedido: a.pedido, identidade: a.identidade, now,
      beforeCommit: deps.beforeCommit, beforeApply: deps.beforeApply, deleteFiles: deps.deleteFiles });
  } catch (e) {
    // BAIXA-1 da conferência do delta do #99: 40P01 (deadlock) / 40001 (serialização) — a transação foi desfeita inteira
    if (isConcurrencyAbort(e)) { err("O banco derrubou esta tentativa por concorrência (outra operação no mesmo pedido ao mesmo tempo). Nada foi mudado: rode o comando de novo."); return 1; }
    throw e;
  }
  if (r.status === "already") {
    out(`Já anonimizado (este e-mail) em ${r.at.toISOString().slice(0, 10)} — nada a fazer.`);
    if (linked) await register("done", { alreadyAnonymizedAt: r.at.toISOString() }, null);
    return 0;
  }
  if (r.status === "not_found") { err("Nada mais com esse e-mail (mudou enquanto você confirmava). Nada foi mudado."); return 1; }
  if (r.status === "refused") {
    err("Recusado na conferência final (algo mudou enquanto você confirmava). Nada foi mudado:");
    for (const x of r.reasons) err(`  - ${x}`);
    if (linked) await register("in_progress", { lastRefusal: { at: now.toISOString(), motivos: r.reasons.slice(0, 30) } }, r.customerId);
    return 1;
  }
  if (r.status === "aborted") { err("Nada foi mudado (a conferência final recusou)."); return 1; }   // só com `guard` (PR-L3); o comando não usa
  const c = r.counts;
  await register("done", { anonymizedAt: now.toISOString(), lapide: r.tombstoneId, contagens: c }, r.customerId);
  out(`Anonimizado. Pedidos com o e-mail trocado: ${c.pedidos} · orçamentos: ${c.orcamentos} · conversas: ${c.conversas} · pós-vendas: ${c.posVendas} · arquivos apagados: ${c.arquivos - r.filesPending} · auditorias com o destinatário trocado: ${c.auditoriasTrocadas} · registros de estatística apagados: ${c.estatisticasApagadas} · respostas da loja sem o nome: ${c.respostasSemNome}.`);
  if (r.filesPending) err(`ATENÇÃO: ${r.filesPending} arquivo(s) não saíram do armazenamento agora. Rode \`pnpm ops:privacy-tombstones --exportar\` para tentar de novo (a prontidão avisa).`);
  try {
    const e = await exportTombstones({ destination: destinationFromEnv() });   // B-M3: a hora da exportação, não a do início
    out(`Lista de fora gravada no destino do backup: ${e.key} (${e.count} lápide(s)). Um restore futuro precisa dela (R-08 §14.6).`);
  } catch (e) {
    err(`A lista de fora NÃO foi gravada (${termSafe((e as Error)?.message ?? "erro", 120)}). Rode \`pnpm ops:privacy-tombstones --exportar\` — a prontidão fica BLOQUEADA até lá.`);
  }
  out("Responda ao titular com o que foi feito, o que ficou guardado e até quando, e anote a resposta no registro (R-08 §5 passo 7).");
  return 0;
}
