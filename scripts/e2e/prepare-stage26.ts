/**
 * Prévia da ETAPA 26 (atendimento) — SÓ banco `_test`, nunca produção. Reaproveita as contas FICTÍCIAS existentes
 * (Fábio e Elisa — senhas em accounts.ts; admin do seed) e os pedidos da prévia da Etapa 25 (rode prepare-stage25 antes).
 * Tudo pelos SERVIÇOS reais (dono, texto simples, anexos verificados, avisos por e-mail na caixa de saída local).
 * Cenários (conta do Fábio, salvo K):
 *   A aberto sobre pedido · B aguardando equipe (conversa com várias mensagens) · C equipe respondeu (resposta NÃO lida) ·
 *   D aguardando cliente (resposta já lida) · E resolvido · F com anexos (imagem + PDF) · G sobre devolução ·
 *   H geral sem pedido · I com nota interna · J mensagem com caracteres especiais/XSS (fica como TEXTO) ·
 *   K atendimento da ELISA (para provar que o Fábio não abre).
 * Uso: `tsx scripts/e2e/prepare-stage26.ts` (idempotente) · `--json` (mapa) · `--fresh` (um atendimento NOVO aguardando a
 * equipe, para o E2E do painel operar sem depender de estado anterior) · `--replied` (um NOVO já respondido pela equipe e
 * ainda não lido, para o E2E do indicador) — ambos imprimem JSON.
 */
import { randomUUID } from "node:crypto";
import { deflateSync, crc32 } from "node:zlib";
import { db } from "@/lib/db";
import { roles } from "@config/roles";
import { assertNotProduction } from "@/lib/runtime-guard";
import type { SessionUser } from "@/modules/auth/rbac";
import { addCustomerMessage, addInternalNote, changeSupportStatus, createSupportCase, escalateSupportPriority, markCustomerRead, resetSupportLimitersForTests, staffReply } from "@/modules/support/support.service";

const FABIO = "fabio.teste@exemplo.com"; const ELISA = "elisa.teste@exemplo.com";

/** PNG REAL (64×64, cor sólida) — gerado aqui, sem arquivo externo; sem metadados. */
function png(r: number, g: number, b: number) {
  const chunk = (type: string, data: Buffer) => { const len = Buffer.alloc(4); len.writeUInt32BE(data.length); const td = Buffer.concat([Buffer.from(type, "latin1"), data]); const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(td) >>> 0); return Buffer.concat([len, td, crc]); };
  const w = 64, h = 64; const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 2;
  const raw = Buffer.alloc((w * 3 + 1) * h); for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const o = y * (w * 3 + 1) + 1 + x * 3; raw[o] = r; raw[o + 1] = (g + y) % 256; raw[o + 2] = b; }
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk("IHDR", ihdr), chunk("IDAT", deflateSync(raw)), chunk("IEND", Buffer.alloc(0))]);
}
/** PDF simples de UMA página ("DOCUMENTO DE TESTE"), sem conteúdo ativo. */
function pdf() {
  const text = "BT /F1 18 Tf 72 720 Td (DOCUMENTO DE TESTE - Infinity) Tj ET";
  const objs = ["<< /Type /Catalog /Pages 2 0 R >>", "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 5 0 R >> >> /Contents 4 0 R >>",
    `<< /Length ${text.length} >>\nstream\n${text}\nendstream`, "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>"];
  let body = "%PDF-1.4\n"; const offs: number[] = [];
  objs.forEach((o, i) => { offs.push(body.length); body += `${i + 1} 0 obj\n${o}\nendobj\n`; });
  const xref = body.length;
  body += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n${offs.map((o) => `${String(o).padStart(10, "0")} 00000 n \n`).join("")}trailer\n<< /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(body, "latin1");
}

async function main() {
  assertNotProduction("scripts/e2e/prepare-stage26.ts");
  const dbName = new URL((process.env.DATABASE_URL ?? "").replace(/^postgres(ql)?:/, "http:")).pathname.slice(1);
  if (!dbName.endsWith("_test")) throw new Error(`Recusado: "${dbName}" não é um banco _test.`);
  const marker = await db.auditLog.findFirst({ where: { action: "fixture.stage26.scenarios" }, orderBy: { createdAt: "desc" } });
  if (process.argv.includes("--json")) { console.log(JSON.stringify(marker?.after ?? null)); return db.$disconnect(); }
  const u = await db.user.findFirstOrThrow({ where: { email: "admin@infinity.local" }, select: { id: true, name: true } });
  const staff: SessionUser = { id: u.id, email: "admin@infinity.local", name: u.name, roles: ["admin"], permissions: [...roles.admin] };
  const fabio = await db.customer.findUnique({ where: { email: FABIO }, select: { id: true } });
  if (!fabio) throw new Error("Rode antes scripts/e2e/prepare-stage25.ts (cria o Fábio e os pedidos).");
  const s25 = (await db.auditLog.findFirst({ where: { action: "fixture.stage25.scenarios" }, orderBy: { createdAt: "desc" } }))?.after as Record<string, string> | null;
  if (!s25?.A) throw new Error("Mapa da Etapa 25 ausente: rode scripts/e2e/prepare-stage25.ts.");
  const f = fabio.id;
  // limites REAIS (abrir 5/h, mensagens 30/10 min) valem no site; aqui é fixture num processo próprio
  const open = (input: Record<string, unknown>, files: { bytes: Buffer; name: string; declaredType: string }[] = [], who = f) => { resetSupportLimitersForTests(who); return createSupportCase(who, { createKey: randomUUID(), intent: "question", ...input }, files); };
  const say = (n: string, message: string) => { resetSupportLimitersForTests(f); return addCustomerMessage(f, { caseNumber: n, message, clientKey: randomUUID() }); };
  const idOf = async (n: string) => (await db.supportCase.findUniqueOrThrow({ where: { number: BigInt(n) }, select: { id: true, version: true } }));
  const reply = async (n: string, message: string, resolve = false) => { resetSupportLimitersForTests(staff.id); return staffReply(staff, { caseId: (await idOf(n)).id, message, k: randomUUID(), ...(resolve ? { resolve: "1" } : {}) }); };

  if (process.argv.includes("--replied")) {                                   // atendimento NOVO com resposta da equipe NÃO lida
    const r = await open({ category: "payment", orderNumber: s25.D, message: `Dúvida de pagamento (E2E ${new Date().toISOString().slice(11, 19)}). (teste)` });
    await reply(r.number, "Olá! Confirmamos o pagamento. Qualquer dúvida, responda aqui. (teste)");
    console.log(JSON.stringify({ number: r.number }));
    return db.$disconnect();
  }
  if (process.argv.includes("--fresh")) {
    const r = await open({ category: "delivery", orderNumber: s25.M, message: `Atendimento NOVO de teste (E2E ${new Date().toISOString().slice(11, 19)}): o rastreio parou de atualizar.` });
    console.log(JSON.stringify({ number: r.number, orderNumber: s25.M }));
    return db.$disconnect();
  }
  if (process.argv.includes("--26a")) return stage26a(open, reply, idOf, staff);
  if (marker) { console.log("cenários da Etapa 26 já existem — nada a fazer"); return db.$disconnect(); }
  const out: Record<string, string> = {};

  out.A = (await open({ category: "delivery", orderNumber: s25.A, message: "Olá! O rastreio mostra que saiu para entrega. Até que horas costuma chegar? (teste)" })).number;
  { const n = (await open({ category: "product", orderNumber: s25.I, message: "Recebi o módulo, mas tenho dúvida sobre a compatibilidade com meu painel P3.9 indoor. (teste)" })).number;
    await reply(n, "Olá, Fábio! Pode nos dizer o modelo da receiving card do seu painel? Assim confirmamos.");
    await say(n, "É uma Novastar, modelo MRV208. Obrigado! (teste)"); out.B = n; }
  { const n = (await open({ category: "payment", orderNumber: s25.D, message: "O pagamento aparece como aprovado no meu banco. Está tudo certo? (teste)" })).number;
    await reply(n, "Tudo certo, Fábio: o pagamento foi confirmado e o pedido está no fluxo normal. Qualquer dúvida, é só responder aqui."); out.C = n; }
  { const n = (await open({ category: "documents", orderNumber: s25.L, message: "Podem me enviar a nota fiscal deste pedido? (teste)" })).number;
    await reply(n, "Olá! A nota fiscal fica disponível na página do pedido quando emitida. Você prefere receber também por e-mail?");
    await markCustomerRead(f, (await idOf(n)).id, new Date(Date.now() + 1000)); out.D = n; }
  { const n = (await open({ category: "other", message: "Vocês atendem aos sábados? (teste)" })).number;
    await reply(n, "Atendemos de segunda a sexta. Se precisar, deixe a mensagem aqui que respondemos no próximo dia útil.");
    const c = await idOf(n); await changeSupportStatus(staff, { caseId: c.id, to: "resolved", version: c.version }); out.E = n; }
  out.F = (await open({ category: "product", orderNumber: s25.J, message: "Seguem a foto do defeito e o comprovante em PDF. (teste)" },
    [{ bytes: png(40, 120, 200), name: "foto-do-defeito-no-modulo-com-nome-de-arquivo-bem-comprido-para-testar-quebra.png", declaredType: "image/png" }, { bytes: pdf(), name: "comprovante-teste.pdf", declaredType: "application/pdf" }])).number;
  out.G = (await open({ category: "return", orderNumber: s25.E, aboutReturn: "1", message: "Tenho uma dúvida sobre minha devolução: posso usar outra caixa para enviar? (teste)" })).number;
  out.H = (await open({ category: "product", message: "Vocês vendem fonte 5V 40A? Não achei no catálogo. (teste)" })).number;
  { const n = (await open({ category: "cancel", orderNumber: s25.B, message: "Quero cancelar e receber meu dinheiro de volta! (teste)" })).number;
    resetSupportLimitersForTests(staff.id);
    await addInternalNote(staff, { caseId: (await idOf(n)).id, note: "NOTA INTERNA (teste): há solicitação de cancelamento em análise no pós-venda — decidir lá, não por aqui.", k: randomUUID() });
    out.I = n; }
  out.J = (await open({ category: "other", message: "Teste de caracteres: <script>alert('xss')</script> <img src=x onerror=alert(1)> javascript:alert(2) & \"aspas\" 'simples' — acentuação: ção, ã, é, ü. (teste)" })).number;
  { const elisa = await db.customer.findUnique({ where: { email: ELISA }, select: { id: true } });
    if (elisa) out.K = (await open({ category: "other", message: "Atendimento da Elisa (teste) — o Fábio NÃO pode abrir." }, [], elisa.id)).number; }

  await db.auditLog.create({ data: { actorType: "system", action: "fixture.stage26.scenarios", entityType: "fixture", entityId: "stage26", after: out } });
  console.log(`Etapa 26 pronta em ${dbName}: ${Object.entries(out).map(([k, v]) => `${k}=${v}`).join(" ")}`);
  await db.$disconnect();
}
/**
 * Etapa 26A — cenários de TIPO e PRIORIDADE (idempotente; marcador `fixture.stage26a.scenarios`). Espera SIMULADA: só
 * `waiting_since` recua (mensagens são imutáveis por trigger — a hora exibida da mensagem continua a real).
 *   Q dúvida recente (normal) · P problema recente (normal) · R reclamação recente (Atenção pelo tipo) ·
 *   W problema de entrega esperando 30 h (Alta pela espera) · U reclamação de reembolso esperando 80 h (Urgente) ·
 *   M dúvida elevada manualmente para Alta (com motivo) · T conversa com ida e volta (cliente → equipe → cliente).
 */
async function stage26a(open: (i: Record<string, unknown>) => Promise<{ number: string }>, reply: (n: string, m: string) => Promise<unknown>,
  idOf: (n: string) => Promise<{ id: string }>, staff: SessionUser) {
  const done = await db.auditLog.findFirst({ where: { action: "fixture.stage26a.scenarios" }, orderBy: { createdAt: "desc" } });
  if (process.argv.includes("--json")) { console.log(JSON.stringify(done?.after ?? null)); return db.$disconnect(); }
  if (done) { console.log(JSON.stringify(done.after)); return db.$disconnect(); }
  const s25 = (await db.auditLog.findFirst({ where: { action: "fixture.stage25.scenarios" }, orderBy: { createdAt: "desc" } }))!.after as Record<string, string>;
  const back = async (n: string, hours: number) => { await db.$executeRaw`UPDATE support_cases SET waiting_since = ${new Date(Date.now() - hours * 3_600_000)} WHERE number = ${BigInt(n)} AND status = 'waiting_staff'`; };
  const out: Record<string, string> = {};
  out.Q = (await open({ intent: "question", category: "product", message: "Dúvida (26A): este módulo serve em painel indoor e outdoor? (teste)" })).number;
  out.P = (await open({ intent: "problem", category: "product", orderNumber: s25.I, message: "Problema (26A): uma linha do módulo pisca de vez em quando. (teste)" })).number;
  out.R = (await open({ intent: "complaint", category: "delivery", orderNumber: s25.A, message: "Reclamação (26A): a entrega atrasou e ninguém me avisou. (teste)" })).number;
  out.W = (await open({ intent: "problem", category: "delivery", orderNumber: s25.M, message: "Problema (26A): o rastreio não atualiza há dias. (teste)" })).number; await back(out.W, 30);
  out.U = (await open({ intent: "complaint", category: "refund", orderNumber: s25.E, message: "Reclamação (26A): ainda não recebi o reembolso da devolução. (teste)" })).number; await back(out.U, 80);
  out.M = (await open({ intent: "question", category: "other", message: "Dúvida (26A): vocês emitem boleto para empresa? (teste)" })).number;
  await escalateSupportPriority(staff, { caseId: (await idOf(out.M)).id, level: "high", reason: "Cliente empresa com compra grande em andamento (teste)" });
  { const n = (await open({ intent: "question", category: "payment", orderNumber: s25.D, message: "Conversa (26A): posso pagar parte no PIX e parte no cartão? (teste)" })).number;
    await reply(n, "Olá! Hoje cada pedido usa um meio de pagamento só. Quer que eu explique como dividir em dois pedidos?");
    resetSupportLimitersForTests((await db.supportCase.findUniqueOrThrow({ where: { number: BigInt(n) }, select: { customerId: true } })).customerId);
    await addCustomerMessage((await db.supportCase.findUniqueOrThrow({ where: { number: BigInt(n) }, select: { customerId: true } })).customerId, { caseNumber: n, message: "Quero sim, obrigado! (teste)", clientKey: randomUUID() });
    out.T = n; }
  await db.auditLog.create({ data: { actorType: "system", action: "fixture.stage26a.scenarios", entityType: "fixture", entityId: "stage26a", after: out } });
  console.log(JSON.stringify(out));
  return db.$disconnect();
}

main().catch(async (e) => { console.error(e); await db.$disconnect(); process.exit(1); });
