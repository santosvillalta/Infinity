/**
 * PR-L2 da LGPD — conferência do delta 2 do #99 (Revisor 2, `ce228cb`), escrito ANTES das correções (R-08 §14.14):
 *  M-1  a igualdade "sem diferenciar maiúsculas" do Prisma vira ILIKE, e o `_` do e-mail é curinga: a anonimização de `a_b@…` não pode tocar
 *       orçamento, código ou sessão de consulta de `axb@…`. O MESMO padrão estava no que a CONTA vê das conversas da loja
 *       (`accountCaseWhere`, também usado pelo arquivo do PR-L1): a conta `a_b@…` não pode ver a conversa de um orçamento de `axb@…`.
 *  Baixas  40P01 de consulta de MODELO do Prisma (`P2034`) também vira a mensagem amigável; `CONFIRMO_AUSENTES=0` não confirma.
 */
import { randomUUID } from "node:crypto";
import { readFileSync, rmSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { db, truncateAll } from "./setup";
import { customer, orderFor, setupStore } from "./helpers/stage25";
import * as S from "@/modules/support/support.service";
import { buildPrivacyExport } from "@/modules/privacy/privacy-export.service";

type Out = { out?: (s: string) => void; err?: (s: string) => void };
const anonymizeCli = async () => (await import("../../scripts/ops/privacy-anonymize-cli")) as unknown as {
  runPrivacyAnonymize: (argv: string[], io?: { interactive?: boolean }, deps?: Out) => Promise<number>; isConcurrencyAbort?: (e: unknown) => boolean };
const collect = () => { const lines: string[] = []; return { lines, out: (s: string) => lines.push(s), err: (s: string) => lines.push(s) }; };
const backupDir = mkdtempSync(path.join(tmpdir(), "privacy-review3-destino-"));
const TITULAR = "a_b.l2@exemplo.com";   // `_` é curinga do LIKE/ILIKE
const OUTRA = "axb.l2@exemplo.com";      // casa com `a_b.l2@…` num ILIKE sem escape

beforeAll(async () => {
  await truncateAll(); await setupStore();
  process.env.BACKUP_TARGET = "dir"; process.env.BACKUP_DIR_PATH = backupDir;
  process.env.PRIVACY_ANONYMIZE_CONFIRM = "ANONIMIZAR";
}, 120_000);
afterAll(async () => {
  delete process.env.PRIVACY_ANONYMIZE_CONFIRM; delete process.env.BACKUP_TARGET; delete process.env.BACKUP_DIR_PATH;
  rmSync(backupDir, { recursive: true, force: true }); await truncateAll(); await db.$disconnect();
});

describe("M-1 — `_` no e-mail nunca casa com o e-mail de OUTRA pessoa", () => {
  it("o que a CONTA vê (e o arquivo do PR-L1): a conversa da loja sobre o orçamento de OUTRA pessoa não aparece", async () => {
    const a = await customer(TITULAR);
    const q = await db.quote.create({ data: { name: "Outra Pessoa", email: OUTRA, phone: "11900000000" } });
    // a conversa ainda está com a conta do titular (o e-mail do orçamento foi corrigido para o da outra pessoa e a equipe ainda não escreveu)
    const c = await db.supportCase.create({ data: { customerId: a, category: "other", subject: "Seu orçamento", origin: "staff", quoteId: q.id, status: "waiting_customer" } });
    await db.supportMessage.create({ data: { caseId: c.id, authorType: "staff", body: "MENSAGEM-DO-ORCAMENTO-DA-OUTRA-PESSOA" } });
    const list = await S.listCustomerCases(a, 1);
    expect(list.items.map((i) => i.number)).not.toContain(String(c.number));
    const e = await buildPrivacyExport(TITULAR);
    expect(JSON.stringify(e?.arquivo ?? {})).not.toContain("MENSAGEM-DO-ORCAMENTO-DA-OUTRA-PESSOA");
    await db.supportMessage.deleteMany({ where: { caseId: c.id } }).catch(() => undefined);
  }, 60_000);

  it("a anonimização de `a_b@…` não toca orçamento, código de acesso nem sessão de consulta de `axb@…`", async () => {
    const t = "a_c.l2@exemplo.com"; const o = "axc.l2@exemplo.com";
    const c = await customer(t); await orderFor(c, t, "awaiting_payment");
    await db.order.updateMany({ where: { customerId: c }, data: { placedAt: new Date(Date.now() - 3 * 86_400_000) } });
    const other = await db.quote.create({ data: { name: "Pessoa Que Não Pediu", email: o, phone: "11977776666", message: "ORCAMENTO-DE-OUTRA-PESSOA" } });
    await db.customerAccessCode.create({ data: { email: o, purpose: "quote_list", codeHash: "c".repeat(64), expiresAt: new Date(Date.now() + 600_000) } });
    await db.quoteViewerSession.create({ data: { email: o, tokenHash: "d".repeat(64), expiresAt: new Date(Date.now() + 600_000) } });
    const { runPrivacyAnonymize } = await anonymizeCli();
    const io = collect();
    expect(await runPrivacyAnonymize(["--email", t, "--operador", "Eduardo (dono)", "--pedido", "registro M-1", "--identidade", "resposta-do-email-cadastrado"],
      { interactive: false }, io), io.lines.join(" | ")).toBe(0);
    expect(io.lines.join("\n")).not.toContain(`#${other.number}`);   // o número do orçamento da outra pessoa nem aparece para conferir
    const after = await db.quote.findUniqueOrThrow({ where: { id: other.id } });
    expect(after).toMatchObject({ email: o, name: "Pessoa Que Não Pediu", message: "ORCAMENTO-DE-OUTRA-PESSOA" });
    expect(await db.customerAccessCode.count({ where: { email: o } })).toBe(1);
    expect(await db.quoteViewerSession.count({ where: { email: o } })).toBe(1);
  }, 60_000);
});

describe("baixas da conferência do delta 2", () => {
  it("40P01 numa consulta de MODELO do Prisma (`P2034`, ou `meta.code`) também é reconhecido como concorrência", async () => {
    const { isConcurrencyAbort } = await anonymizeCli();
    expect(typeof isConcurrencyAbort).toBe("function");
    expect(isConcurrencyAbort!(Object.assign(new Error("Transaction failed due to a write conflict or a deadlock"), { code: "P2034" }))).toBe(true);
    expect(isConcurrencyAbort!(Object.assign(new Error("x"), { meta: { code: "40P01" } }))).toBe(true);
    expect(isConcurrencyAbort!(new Error("ERROR: deadlock detected"))).toBe(true);
    expect(isConcurrencyAbort!(new Error("violates check constraint"))).toBe(false);
  });

  it("restore.sh: só CONFIRMO_AUSENTES=1 confirma (0 não)", () => {
    const code = readFileSync(path.resolve(__dirname, "../../scripts/ops/restore.sh"), "utf8").split(/\r?\n/).filter((l) => !/^\s*#/.test(l)).join("\n");
    expect(code.includes("${CONFIRMO_AUSENTES:+--confirmo-ausentes}"), "não pode confirmar com qualquer valor").toBe(false);
    expect(code.includes('[ "${CONFIRMO_AUSENTES:-0}" = "1" ]'), "confirma só com 1").toBe(true);
  });
});

void randomUUID;
