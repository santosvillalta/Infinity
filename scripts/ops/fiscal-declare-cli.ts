/**
 * O comando `pnpm ops:fiscal-declare` (NF_EMITIDA_A_MAO.md §7 e §8), separado do ponto de entrada para ser testado de ponta a ponta
 * (tests/db/fiscal-declaration.test.ts). Revisão do #88:
 *  - S-2: opções numa lista fechada (`--por`, `--revogar`, `--motivo`). Qualquer outra coisa é recusada — uma opção escrita errado
 *    (`--revoke`) nunca cai em DECLARAR — e uma palavra por ação: DECLARO para declarar (o comando avisa que isto LIBERA a trava
 *    fiscal), REVOGAR para revogar. "SIM" não confirma nenhuma das duas.
 *  - S-1: sem terminal, só ENSAIO — fora de produção E num banco cujo nome termina em `_test` — e o registro fica "ensaio", que a
 *    prontidão não aceita. Mudar APP_ENV no comando não basta. Simular um terminal continua possível para quem tem o servidor: o
 *    registro guarda a procedência e aparece no `pnpm ops:security-audit`.
 *  - S-3: depois de cada declaração ou revogação confirmada num terminal, o comando AVISA O DONO por e-mail (fiscal-notice.ts). O aviso sai
 *    depois do registro e fora dele: falha de envio nunca desfaz nada, fica na auditoria e é dita na tela. O ensaio não avisa (não libera nada).
 */
import { db } from "@/lib/db";
import { declarerProblem } from "@/lib/declarations";
import { isProductionRuntime } from "@/lib/runtime-env";
import { declareManualInvoice, fiscalProvenance, revokeManualInvoice } from "@/modules/fiscal/manual-invoice-declaration";
import { FISCAL_NOTICE_TIMEOUT_MS, FISCAL_NOTICE_WHY, notifyOwnerFiscalChange, type FiscalNoticeOutcome } from "@/modules/fiscal/fiscal-notice";
import { termSafe } from "@/modules/ops/security-audit";
import { confirmWord, isInteractive } from "./backup-tty";
import type { Readable, Writable } from "node:stream";

export const USAGE = 'Uso: pnpm ops:fiscal-declare --por "<nome>"   (ou, para revogar: pnpm ops:fiscal-declare --revogar --por "<nome>" [--motivo "<texto>"])';
export type FiscalArgs = { action: "declare" | "revoke"; by: string; reason?: string };

/** S-2: lista fechada. Recusa opção desconhecida, `--opcao=valor`, repetida, valor que começa com "-", argumento solto. */
export function parseFiscalArgs(argv: string[]): FiscalArgs | { error: string } {
  const seen = new Set<string>(); let by: string | undefined; let reason: string | undefined; let revoke = false;
  for (let i = 0; i < argv.length; i++) {
    const tok = argv[i]!;
    if (tok !== "--por" && tok !== "--motivo" && tok !== "--revogar")
      return { error: tok.startsWith("-") ? `opção desconhecida: ${termSafe(tok, 40)}` : `argumento solto: ${termSafe(tok, 40)} (ponha o nome entre aspas depois de --por)` };
    if (seen.has(tok)) return { error: `opção repetida: ${tok}` };
    seen.add(tok);
    if (tok === "--revogar") { revoke = true; continue; }
    const value = argv[i + 1];
    if (value === undefined || value.startsWith("-")) return { error: `falta o valor de ${tok}` };
    i++;
    if (tok === "--por") by = value.trim(); else reason = value;
  }
  if (!by) return { error: "falta --por" };
  if (reason !== undefined && !revoke) return { error: "--motivo só vale com --revogar" };
  return revoke ? { action: "revoke", by, ...(reason !== undefined ? { reason } : {}) } : { action: "declare", by };
}

/** Banco de teste: nome terminado em `_test` (a mesma regra das travas destrutivas dos testes). */
export const isTestDatabaseName = (name: string) => /^\w+_test$/.test(name);

async function currentDatabaseName() {
  const [row] = await db.$queryRaw<{ name: string }[]>`SELECT current_database()::text AS name`;   // o tipo "name" do Postgres não desserializa
  return row?.name ?? "";
}

type Io = { input?: Readable; output?: Writable; interactive?: boolean };
type Deps = { databaseName?: () => Promise<string>; out?: (s: string) => void; err?: (s: string) => void; notify?: typeof notifyOwnerFiscalChange };

/** Roda o comando. Devolve o código de saída (0 feito, 1 cancelado/recusado, 2 uso errado). */
export async function runFiscalDeclare(argv: string[], io: Io = {}, deps: Deps = {}): Promise<number> {
  const out = deps.out ?? ((s: string) => console.log(s)); const err = deps.err ?? ((s: string) => console.error(s));
  const p = parseFiscalArgs(argv);
  if ("error" in p) { err(`Recusado: ${p.error}. Nada foi registrado.`); err(USAGE); return 2; }
  const problem = declarerProblem(p.by);
  if (problem) { err(`Recusado: responsável ${problem}. Informe o nome de quem responde pela emissão à mão.`); return 2; }

  const terminal = io.interactive ?? isInteractive();
  if (!terminal) {
    if (isProductionRuntime()) { err("Sem terminal interativo em produção: a confirmação só vale digitada num terminal. Nada foi registrado."); return 1; }
    if (!isTestDatabaseName(await (deps.databaseName ?? currentDatabaseName)())) {
      err("Sem terminal, só um ENSAIO num banco de teste (nome terminado em _test) — este banco não é. Rode num terminal. Nada foi registrado.");
      return 1;
    }
    out("ENSAIO sem terminal (banco _test): o registro fica marcado como ensaio e NÃO libera a trava fiscal.");
  }
  const confirm = (q: string, word: string) => confirmWord(q, word, { ...io, interactive: terminal, envVar: "FISCAL_DECLARE_CONFIRM" });
  const via = terminal ? "terminal" as const : "ensaio" as const;
  const origem = fiscalProvenance(terminal);
  /** S-3: avisa o dono depois do registro (só com terminal; o ensaio não libera nada). Nunca muda o resultado do comando. */
  const tellOwner = async (kind: "declared" | "revoked", registro: string | null, reason?: string) => {
    if (!terminal) return;
    out(`Avisando o dono por e-mail (até ${FISCAL_NOTICE_TIMEOUT_MS / 1000} s; não interrompa)…`);
    const o = await (deps.notify ?? notifyOwnerFiscalChange)({ kind, by: p.by, reason, origem, registro }).catch((): FiscalNoticeOutcome => ({ result: "failed", aceitos: 0, total: 0, para: [], naoConfirmados: [] }));
    const what = kind === "declared" ? "declaração" : "revogação";
    if (o.result === "sent") {
      out(`Aviso ao dono: e-mail de alerta aceito pelo provedor em ${o.aceitos} de ${o.total} endereço(s) (${o.para.join(", ")}); pode cair no spam.`);
      if (o.naoConfirmados.length) out(`NÃO confirmado em: ${o.naoConfirmados.join(", ")} — avise o dono por outro canal.`);
    } else out(`Aviso ao dono: ${o.result === "unknown" ? "NÃO foi possível confirmar" : "NÃO foi enviado"} (${FISCAL_NOTICE_WHY[o.result]}). A ${what} continua valendo e ficou na auditoria; avise o dono por outro canal.`);
  };

  if (p.action === "revoke") {
    out("REVOGAR a declaração da nota fiscal emitida à mão: a trava FISCAL da prontidão volta a \"Falta configurar\" na hora");
    out("(gatilho de reabertura — deixou de ser MEI, perto do limite, Sebrae/contador contra, ou a emissão não acompanha as vendas).");
    if (!(await confirm("Digite REVOGAR para revogar: ", "REVOGAR"))) { err("Cancelado — nada foi registrado."); return 1; }
    const rv = await revokeManualInvoice({ by: p.by, reason: p.reason, via, origem });
    out("Revogada (auditoria fiscal.manual_invoice.revoked). Apague FISCAL_MANUAL_INVOICE_DECLARED_AT e _BY do .env.production e reinicie o app.");
    await tellOwner("revoked", rv.registro, p.reason);
    return 0;
  }
  out([
    "DECLARAR a nota fiscal EMITIDA À MÃO (decisão do dono de 15/10/2026 — docs/07-lancamento/NF_EMITIDA_A_MAO.md):",
    "  - a nota é emitida à mão, quando o cliente pede e SEMPRE para comprador com CNPJ;",
    "  - a NF-e automática (Etapa 27) fica para depois do lançamento;",
    "  - o dono acompanha o limite de faturamento do MEI;",
    "  - é uma decisão do dono, ainda sem confirmação do Sebrae ou do contador.",
    `Responsável pela emissão à mão: ${p.by}`,
    "ATENÇÃO: isto LIBERA a trava fiscal do lançamento.",
  ].join("\n"));
  if (!(await confirm("Digite DECLARO para registrar esta declaração: ", "DECLARO"))) { err("Cancelado — nada foi registrado."); return 1; }
  const r = await declareManualInvoice({ by: p.by, via, origem });
  out(via === "terminal"
    ? "\nDeclaração registrada (auditoria fiscal.manual_invoice.declared). Ponha estas duas linhas no .env.production e reinicie o app:"
    : "\nENSAIO registrado (não libera a trava). As linhas abaixo NÃO valem na prontidão:");
  out(`FISCAL_MANUAL_INVOICE_DECLARED_AT=${r.declaredAt}`);
  out(`FISCAL_MANUAL_INVOICE_DECLARED_BY=${JSON.stringify(r.by)}`);
  await tellOwner("declared", r.registro);
  return 0;
}
