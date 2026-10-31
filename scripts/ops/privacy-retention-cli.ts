/**
 * `pnpm ops:privacy-retention [--ensaio] [--lote <n>]` (LGPD, PR-L4; docs/05-seguranca/R-08_L4_GUARDA_E_REGISTRO.md §2). A MESMA rodada do
 * worker (`privacy-retention`), com a MESMA trava: se o worker estiver rodando, o comando pula.
 *  - `--ensaio`: só conta o que SERIA limpo; não muda nenhuma linha nem arquivo (é o primeiro passo antes de deixar o automático trabalhar);
 *  - `--lote <n>` (1 a 1000): no máximo n itens por categoria nesta rodada — o ensaio de verdade em lote pequeno;
 *  - de verdade (sem `--ensaio`) exige `PRIVACY_RETENTION=on` e pede a palavra LIMPAR, digitada num terminal. Sem terminal, só num banco `_test`
 *    (`PRIVACY_RETENTION_CONFIRM=LIMPAR`), nunca em produção. A limpeza é IRREVERSÍVEL.
 *  - opções numa lista fechada (lição do `ops:fiscal-declare`); o terminal mostra só contagens.
 * Separado do ponto de entrada para ser testado (tests/db/privacy-retention.test.ts).
 */
import { db } from "@/lib/db";
import { isProductionRuntime } from "@/lib/runtime-env";
import { privacyRetentionMode } from "@/lib/privacy-retention-mode";
import { runRetention, CATEGORIES, type Category, type RetentionResult } from "@/modules/privacy/privacy-retention.service";
import { termSafe } from "@/modules/ops/security-audit";
import { runWithLock } from "@/jobs/runner";
import { PRIVACY_RETENTION_LOCK } from "@/jobs/privacy-retention";
import { confirmWord, isInteractive } from "./backup-tty";
import { isTestDatabaseName } from "./fiscal-declare-cli";

export const USAGE = "Uso: pnpm ops:privacy-retention [--ensaio] [--lote <1 a 1000>] [--confirmo-ausentes]";
const WORD = "LIMPAR";
const LABEL: Record<Category, string> = {
  guests: "compradores sem conta (6 meses)", quotes: "orçamentos que não fecharam (12 meses depois de vencer)",
  conversations: "conversas encerradas (2 anos)", afterSales: "pós-vendas encerrados (2 anos)",
  fiscalOrders: "pedidos fora da guarda fiscal (fim do 5º ano)", panelIp: "IP do login do painel (6 meses + 30 dias)",
  loginIp: "IP do login de cliente (6 meses)", auditTo: "e-mail completo antigo na auditoria (vira máscara)",
  productQuestions: "texto de perguntas públicas recusadas, tiradas da loja, particulares ou apagadas (90 dias)",
  reviewHiddenText: "texto de avaliações ocultado pela equipe (24 meses; a nota fica) e vínculo de avaliações apagadas pelo cliente (90 dias)",
};

export function parsePrivacyRetentionArgs(argv: string[]): { dryRun: boolean; batch: number | undefined; confirmAbsent: boolean } | { error: string } {
  let dryRun = false; let batch: number | undefined; let confirmAbsent = false; const seen = new Set<string>();
  for (let i = 0; i < argv.length; i++) {
    const tok = argv[i]!;
    if (tok !== "--ensaio" && tok !== "--lote" && tok !== "--confirmo-ausentes") return { error: tok.startsWith("-") ? `opção desconhecida: ${termSafe(tok, 40)}` : `argumento solto: ${termSafe(tok, 40)}` };
    if (seen.has(tok)) return { error: `opção repetida: ${tok}` };
    seen.add(tok);
    if (tok === "--ensaio") { dryRun = true; continue; }
    // ALTA-1 da conferência do #102: o técnico conferiu a pasta privada e os arquivos que o banco conhece já não existem nela
    if (tok === "--confirmo-ausentes") { confirmAbsent = true; continue; }
    const v = argv[i + 1]; i++;
    if (v === undefined || !/^\d{1,4}$/.test(v) || Number(v) < 1 || Number(v) > 1000) return { error: "--lote é um número de 1 a 1000" };
    batch = Number(v);
  }
  if (confirmAbsent && dryRun) return { error: "--confirmo-ausentes só vale na limpeza de verdade (o ensaio só avisa da pasta; não apaga nada)" };
  return { dryRun, batch, confirmAbsent };
}

type Deps = { out?: (s: string) => void; err?: (s: string) => void; interactive?: boolean; databaseName?: () => Promise<string> };

async function currentDatabaseName() {
  const [row] = await db.$queryRaw<{ name: string }[]>`SELECT current_database()::text AS name`;
  return row?.name ?? "";
}

/** 0 = rodada feita (ou ensaio); 1 = recusada, pulada (outra rodada) ou cancelada; 2 = uso errado. */
export async function runPrivacyRetention(argv: string[], deps: Deps = {}): Promise<number> {
  const out = deps.out ?? ((s: string) => console.log(s)); const err = deps.err ?? ((s: string) => console.error(s));
  const a = parsePrivacyRetentionArgs(argv);
  if ("error" in a) { err(`Recusado: ${a.error}. Nada foi mudado.`); err(USAGE); return 2; }
  if (!a.dryRun) {
    // M-3 da revisão do #102: apagar de verdade só com a chave ligada de propósito (o padrão é ensaio)
    if (privacyRetentionMode() !== "on") { err("Recusado: a limpeza de verdade está DESLIGADA. Rode com --ensaio, confira as contagens e, só então, ponha PRIVACY_RETENTION=on no ambiente do servidor. Nada foi mudado."); return 1; }
    const terminal = deps.interactive ?? isInteractive();
    if (!terminal) {
      if (isProductionRuntime()) { err("Sem terminal interativo em produção: a confirmação só vale digitada num terminal. Nada foi mudado."); return 1; }
      if (!isTestDatabaseName(await (deps.databaseName ?? currentDatabaseName)())) { err("Sem terminal, só num banco de teste (nome terminado em _test). Nada foi mudado."); return 1; }
    }
    out(`LIMPEZA POR PRAZO (LGPD) — IRREVERSÍVEL. Rode antes com --ensaio para ver as contagens.${a.batch ? ` Lote: ${a.batch} por categoria.` : ""}`);
    if (!(await confirmWord(`Digite ${WORD} para limpar: `, WORD, { interactive: terminal, envVar: "PRIVACY_RETENTION_CONFIRM" }))) { err("Cancelado — nada foi mudado."); return 1; }
  }
  let result: RetentionResult | undefined;
  const r = await runWithLock({ name: "privacy-retention (comando)", lockKey: PRIVACY_RETENTION_LOCK, everySeconds: 0,
    run: async () => { result = await runRetention({ dryRun: a.dryRun, batch: a.batch, confirmAbsent: a.confirmAbsent }); return result.status; } });
  if (r.status === "skipped") { err("Outra rodada da limpeza está em andamento (o worker ou outro terminal). Nada foi mudado; tente depois."); return 1; }
  if (r.status === "error" || !result) { err(`A rodada parou com erro (${termSafe(r.error ?? "erro", 160)}). O que já foi feito ficou feito; o resto sai na próxima rodada.`); return 1; }
  if (result.status === "refused") { err(`Recusado: ${result.reason}.`); return 1; }
  out(result.dryRun ? "ENSAIO — nada foi mudado. Seria limpo agora:" : "Limpeza feita:");
  for (const k of CATEGORIES) {
    const c = result.counts[k];
    out(`  ${LABEL[k]}: ${c.done}${c.deferred ? ` · adiados ${c.deferred} (pagamento/estorno em dúvida, pendência aberta ou arquivo preso)` : ""}${c.remaining ? ` · restam ${c.remaining} para as próximas rodadas` : ""}`);
  }
  // item 2 da conferência de cd142b2: a pasta inalcançável não para mais tudo — mas nunca passa calada
  if (result.folder) err(`ATENÇÃO: ${result.folder}. ${result.dryRun ? "Na limpeza de verdade, fotos, anexos e documentos ficariam de fora" : "Fotos, anexos e documentos ficaram de fora; IP e e-mail na auditoria foram limpos"} — a Prontidão mostra até a pasta voltar.`);
  if (result.listExported === false) err("ATENÇÃO: a lista de lápides NÃO foi gravada no destino do backup. Rode `pnpm ops:privacy-tombstones --exportar` — a prontidão fica bloqueada até lá.");
  return result.status === "partial" ? 1 : 0;
}
