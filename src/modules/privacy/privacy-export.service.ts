/**
 * LGPD, PR-L1 — o arquivo "seus dados" do titular (docs/05-seguranca/R-08_LGPD_DIREITOS_DO_TITULAR.md §5 passo 4 e §13).
 *
 * Regra central (§5): o arquivo NUNCA é mais generoso que a visão da conta. Por isso ele não lê o banco por conta própria para o que
 * o cliente vê: reaproveita as funções que montam as telas (`getCustomerOrderDetail`, `getCustomerCase`, `listCustomerAddresses`,
 * `quotesForDataSubject`), que já aplicam o R-87 (pedido feito sem a conta sem endereço, observação e nota fiscal) e o R-72 (texto
 * do orçamento só depois de enviado). Acréscimos, todos do lado seguro (§13.3):
 *  - D-15 (notas internas: sim) e o texto livre do pós-venda SÓ nos registros feitos COM a conta (pedido com
 *    `placedWithoutAccount = false`; conversa da conta que nunca mudou de dono e não é de orçamento) — fora disso a nota pode
 *    falar de outra pessoa;
 *  - conversa de orçamento que mudou de dono: só as mensagens a partir da última troca para este cadastro;
 *  - sem segredo (hash de senha, token, código), sem ids internos, sem links e sem caminho de armazenamento: arquivos só listados.
 */
import { db } from "@/lib/db";
import { getCustomerOrderDetail, listCustomerAddresses } from "@/modules/customers/customer-account.service";
import { getCustomerCase, listCustomerCases } from "@/modules/support/support.service";
import { quotesForDataSubject } from "@/modules/quotes/quotes.service";
import { audit } from "@/modules/audit/audit.service";
import { questionsForExport } from "@/modules/product-feedback/questions.service";
import { reviewsForExport } from "@/modules/product-feedback/reviews.service";
import { auditEmailRef } from "@/modules/customers/customer-auth.service";
import { brand } from "@config/brand-text";

/** Campos de tela que não são dado do titular: ids internos, links, miniaturas, regras de botão. */
const SCREEN_KEYS = new Set(["id", "href", "labelHref", "url", "thumb", "valuesSeen", "canAddPhotos", "photoLimit", "eligibility", "moreItems",
  "isTestFixture", "hasOlder", "attachmentsLimit", "unread", "statusTone", "tone", "action", "fromCatalog", "textsVisible", "active", "returnInstructions", "steps"]);

/** Tira os campos de tela, recursivamente (datas viram texto ISO). */
export function stripScreenFields(v: unknown): unknown {
  if (v instanceof Date) return v.toISOString();
  if (typeof v === "bigint") return String(v);
  if (Array.isArray(v)) return v.map(stripScreenFields);
  if (v && typeof v === "object") {
    const out: Record<string, unknown> = {};
    for (const [k, x] of Object.entries(v as Record<string, unknown>)) if (!SCREEN_KEYS.has(k) && x !== undefined) out[k] = stripScreenFields(x);
    return out;
  }
  return v;
}

/** Referência do e-mail na auditoria (HMAC com o segredo do servidor; ver `auditEmailRef`). */
export const emailRef = (email: string) => auditEmailRef("privacy_export", email);

export type PrivacyExport = {
  geradoEm: string;
  avisos: string[];
  cadastro: Record<string, unknown> | null;
  enderecos: unknown[];
  consentimentos: unknown[];
  pedidos: unknown[];
  orcamentos: unknown[];
  conversas: unknown[];
  /** perguntas públicas feitas na página dos produtos (PR 2) */
  perguntas: unknown[];
  /** avaliações dos produtos comprados (PR 3) */
  avaliacoes: unknown[];
};

const NOTES = [
  "Este arquivo traz o que a sua conta mostra no site, mais as anotações internas da equipe sobre o que você fez com a conta (pedidos, pós-venda e conversas).",
  "Pedidos feitos sem entrar na conta aparecem sem endereço, observação e nota fiscal, porque quem tem o e-mail pode não ser quem comprou.",
  "Orçamentos mostram o texto de quem pediu só depois que a loja enviou o orçamento.",
  "Fotos, notas fiscais em PDF e etiquetas são listadas aqui; os arquivos podem ser pedidos pelo mesmo canal.",
  "Senha, códigos de acesso e chaves de sessão nunca entram: a loja guarda só uma versão embaralhada da senha, que não serve para lê-la.",
  // baixa 8 da revisão do #94: o que o arquivo corta e o que fica de fora
  "O arquivo segue os mesmos limites das telas da conta (por exemplo: até 20 endereços, 20 pedidos de pós-venda por pedido e 20 eventos de rastreio). Não traz o IP do consentimento, os e-mails enviados pela loja nem o carrinho.",
];
/** O arquivo da CONTA (PR-L3, ALTA-1 da revisão do #103): o que ele não traz e onde pedir o completo. */
const ACCOUNT_NOTES = [
  "Este arquivo traz o que a sua conta mostra no site: cadastro, endereços, pedidos, orçamentos e conversas.",
  "O CPF/CNPJ aparece só com o final. O arquivo completo (com o documento inteiro, a razão social e as anotações da equipe sobre os seus pedidos e conversas) é pedido pelo atendimento, que o confere antes de enviar.",
  ...NOTES.slice(1),
];
/** CPF/CNPJ só com os 4 últimos dígitos (o resto vira •). */
export function maskDocument(doc: string | null): string | null {
  if (!doc) return null;
  const d = doc.replace(/\D/g, "");
  return d.length < 5 ? "•".repeat(d.length) : `${"•".repeat(d.length - 4)}${d.slice(-4)}`;
}
/** A-1 da revisão do #94: a linha de visitante guarda os dados de QUEM COMPROU, que pode não ser o dono do e-mail (R-104). */
export const GUEST_NOTICE = "Cadastro de visitante: nome, telefone e documento omitidos, porque podem ser de quem comprou ou pediu orçamento com este e-mail.";

async function allCases(customerId: string) {
  const first = await listCustomerCases(customerId, 1);
  const pages = [first, ...await Promise.all(Array.from({ length: first.pages - 1 }, (_, i) => listCustomerCases(customerId, i + 2)))];
  return pages.flatMap((p) => p.items);
}

/** Conversas da conta, com o filtro de troca de dono e as mensagens internas onde a D-15 vale (§13.3). */
async function conversations(customerId: string, account = false) {
  const out: unknown[] = [];
  for (const s of await allCases(customerId)) {
    const c = await getCustomerCase(customerId, s.number, { all: true });
    if (!c) continue;
    const meta = await db.supportCase.findUnique({ where: { id: c.id }, select: { quoteId: true, order: { select: { placedWithoutAccount: true } } } });
    const relinks = await db.auditLog.findMany({ where: { action: "support.case.customer_relinked", entityType: "support_case", entityId: c.id },
      orderBy: { createdAt: "desc" }, select: { createdAt: true, after: true } });
    const lastToMe = relinks.find((r) => (r.after as { customerId?: string } | null)?.customerId === customerId);
    // baixa 2 da revisão do #94: houve troca de dono, mas nenhuma PARA este cadastro (dado inconsistente) → nada sai (lado seguro)
    if (relinks.length > 0 && !lastToMe) continue;
    // `desde` (gravado pela troca, relógio do app, o mesmo das mensagens) vale mais que o createdAt da auditoria (relógio do banco)
    const cut = (lastToMe?.after ?? {}) as { desde?: unknown; desdeMensagem?: unknown; anterioresAte?: unknown };
    const date = (v: unknown) => (typeof v === "string" && !Number.isNaN(Date.parse(v)) ? new Date(v) : null);
    const from = date(cut.desde) ?? lastToMe?.createdAt ?? null;
    // B-1 do #94 (PR-L2 §14.8): a troca gravada SOB a trava diz qual mensagem a causou e até quando iam as do dono anterior — só as
    // posteriores a essas (mais a própria) são do titular, mesmo que uma do dono anterior tenha relógio depois de `desde`
    const priorUntil = date(cut.anterioresAte); const causeId = typeof cut.desdeMensagem === "string" ? cut.desdeMensagem : null;
    const mine = (m: { id: string; at: Date }) => (causeId ? m.id === causeId || (m.at >= from! && (!priorUntil || m.at > priorUntil)) : !from || m.at >= from);
    const own = relinks.length === 0 && !meta?.quoteId && meta?.order?.placedWithoutAccount !== true;
    const messages = c.messages.filter(mine).map((m) => ({ de: m.authorLabel, em: m.at, texto: m.body,
      anexos: m.attachments.map((a) => ({ arquivo: a.fileName, tipo: a.contentType, bytes: a.sizeBytes })) }));
    const internas = own && !account ? (await db.supportMessage.findMany({ where: { caseId: c.id, visibility: { not: "public" } }, orderBy: { createdAt: "asc" },
      select: { body: true, createdAt: true } })).map((m) => ({ de: `Equipe ${brand.name} (anotação interna)`, em: m.createdAt, texto: m.body })) : [];
    // baixa 1 da revisão do #94: a mesma limpeza das outras partes (datas viram texto e chegam ao .txt)
    out.push(stripScreenFields({ numero: c.number, assunto: c.subject, categoria: c.categoryLabel, tipo: c.intentLabel, situacao: c.statusLabel, abertaEm: c.createdAt,
      pedido: c.orderNumber, sobreDevolucao: c.aboutReturn, ...(from ? { mostradaDesde: from } : {}), mensagens: messages, ...(internas.length ? { anotacoesInternas: internas } : {}) }));
  }
  return out;
}

/** Pedidos do cadastro pela visão da conta + a D-15 só nos feitos com a conta. */
async function orders(customerId: string, account = false) {
  const rows = await db.order.findMany({ where: { customerId }, orderBy: { placedAt: "desc" }, select: { number: true, placedWithoutAccount: true, notesInternal: true, id: true } });
  const out: unknown[] = [];
  for (const r of rows) {
    const d = await getCustomerOrderDetail(customerId, String(r.number));
    if (!d) continue;
    const extras = r.placedWithoutAccount || account ? null : await db.afterSalesRequest.findMany({ where: { orderId: r.id, customerId }, select: { id: true, details: true, internalNote: true } });
    const afterSales = d.afterSalesRequests.map((a) => {
      const x = extras?.find((e) => e.id === a.id);
      return { ...a, fotos: a.photos.length, photos: undefined, ...(x?.details ? { textoDoCliente: x.details } : {}), ...(x?.internalNote ? { anotacaoInterna: x.internalNote } : {}) };
    });
    out.push({ ...(stripScreenFields({ ...d, afterSalesRequests: afterSales }) as object), feitoComAConta: !r.placedWithoutAccount,
      ...(!account && !r.placedWithoutAccount && r.notesInternal ? { anotacaoInterna: r.notesInternal } : {}) });
  }
  return out;
}

/** O arquivo do titular (e o id do cadastro, só para a auditoria), ou `null` se não há cadastro nem orçamento com o e-mail. Só leitura. */
/**
 * `view: "account"` (PR-L3, ALTA-1 da revisão do #103): o arquivo que a CONTA baixa sozinha, sem leitura humana — só o que a conta mostra:
 * CPF/CNPJ só com o final, sem razão social, sem anotação interna (pedido, pós-venda, conversa) e sem o texto livre do pós-venda. O arquivo
 * completo (o padrão, `view: "operator"`) continua só pelo `ops:privacy-export`, que a equipe lê antes de enviar (política, D-15).
 */
export async function buildPrivacyExport(rawEmail: string, now = new Date(), o: { view?: "operator" | "account" } = {}): Promise<{ arquivo: PrivacyExport; customerId: string | null; operador: string[] } | null> {
  const account = o.view === "account";
  const email = rawEmail.trim().toLowerCase();
  const c = await db.customer.findUnique({ where: { email }, select: { id: true, name: true, email: true, phone: true, document: true, documentType: true,
    companyName: true, isGuest: true, emailVerifiedAt: true, createdAt: true, passwordChangedAt: true, deletedAt: true } });
  const quotes = (await quotesForDataSubject(email)).map(stripScreenFields);
  if (!c && quotes.length === 0) return null;
  // A-1: visitante, ou e-mail nunca confirmado → o cadastro, os endereços e os consentimentos podem ser de outra pessoa
  const restricted = !!c && (c.isGuest || !c.emailVerifiedAt);
  const operador: string[] = [];
  if (restricted) operador.push(GUEST_NOTICE);
  if (c?.deletedAt) operador.push(`Atenção: este cadastro está marcado como excluído em ${c.deletedAt.toISOString().slice(0, 10)}.`);
  const [addresses, consents, sessions, orderList, cases] = c ? await Promise.all([
    listCustomerAddresses(c.id),
    db.consent.findMany({ where: { customerId: c.id }, orderBy: { acceptedAt: "asc" }, select: { kind: true, version: true, acceptedAt: true } }),
    db.customerSession.count({ where: { customerId: c.id, revokedAt: null, expiresAt: { gt: now } } }),
    orders(c.id, account),
    conversations(c.id, account),
  ]) : [[], [], 0, [], []];
  const arquivo: PrivacyExport = {
    geradoEm: now.toISOString(),
    avisos: account ? (restricted ? [GUEST_NOTICE, ...ACCOUNT_NOTES] : ACCOUNT_NOTES) : restricted ? [GUEST_NOTICE, ...NOTES] : NOTES,
    cadastro: !c ? null : restricted
      ? stripScreenFields({ email: c.email, comConta: false, criadoEm: c.createdAt }) as Record<string, unknown>
      : stripScreenFields({ nome: c.name, email: c.email, telefone: c.phone, documento: account ? maskDocument(c.document) : c.document, tipoDocumento: c.documentType, ...(account ? {} : { razaoSocial: c.companyName }),
        comConta: !c.isGuest, emailConfirmadoEm: c.emailVerifiedAt, criadoEm: c.createdAt, senhaTrocadaEm: c.passwordChangedAt, excluidoEm: c.deletedAt,
        sessoesAtivas: sessions }) as Record<string, unknown>,
    enderecos: restricted ? [] : (addresses as unknown[]).map(stripScreenFields),
    consentimentos: restricted ? [] : (consents as unknown[]).map(stripScreenFields),
    pedidos: orderList as unknown[],
    orcamentos: quotes,
    conversas: cases as unknown[],
    perguntas: c && !restricted ? await questionsForExport(c.id) : [],
    avaliacoes: c && !restricted ? await reviewsForExport(c.id) : [],
  };
  return { arquivo, customerId: c?.id ?? null, operador };
}

const brl = (cents: unknown) => (typeof cents === "number" ? (cents / 100).toLocaleString("pt-BR", { style: "currency", currency: "BRL" }) : "—");
const dt = (v: unknown) => (typeof v === "string" && v ? new Date(v).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo" }) : "—");
/** Texto para o .txt: quebras de linha do conteúdo viram " ⏎ " e caractere de controle/invisível vira espaço (baixa 6 do #94). */
const txtSafe = (v: string) => v.replace(/\r\n|\r|\n/g, " ⏎ ").replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/gu, " ");
const s = (v: unknown) => (v === null || v === undefined || v === "" ? "—" : txtSafe(String(v)));

/** Resumo legível (pt-BR) do mesmo conteúdo; o detalhe completo fica no .json. */
export function privacyExportText(e: PrivacyExport): string {
  const L: string[] = [`SEUS DADOS NA INFINITY TECHNOLOGY — gerado em ${dt(e.geradoEm)}`, "", ...e.avisos.map((a) => `• ${a}`), ""];
  const c = e.cadastro as Record<string, unknown> | null;
  L.push("CADASTRO");
  if (c && c.comConta === false && !("nome" in c)) L.push(`E-mail: ${s(c.email)}`, "Com conta: não", `Cadastro criado em: ${dt(c.criadoEm)}`);
  else if (c) L.push(`Nome: ${s(c.nome)}`, `E-mail: ${s(c.email)}`, `Telefone: ${s(c.telefone)}`, `CPF/CNPJ: ${s(c.documento)}`, `Razão social: ${s(c.razaoSocial)}`,
    `Com conta: ${c.comConta ? "sim" : "não"}`, `E-mail confirmado em: ${dt(c.emailConfirmadoEm)}`, `Cadastro criado em: ${dt(c.criadoEm)}`, `Sessões abertas agora: ${s(c.sessoesAtivas)}`);
  else L.push("Sem cadastro (só orçamentos com este e-mail).");
  L.push("", `ENDEREÇOS SALVOS (${e.enderecos.length})`);
  for (const a of e.enderecos as Record<string, unknown>[]) L.push(`- ${s(a.recipient)}: ${s(a.street)}, ${s(a.number)}${a.complement ? ` — ${a.complement}` : ""}, ${s(a.district)}, ${s(a.city)}/${s(a.state)}, CEP ${s(a.zip)}`);
  L.push("", `PEDIDOS (${e.pedidos.length})`);
  for (const p of e.pedidos as Record<string, unknown>[]) {
    const v = (p.values ?? {}) as Record<string, unknown>;
    L.push(`- Pedido ${s(p.number)} · ${dt(p.placedAt)} · ${s((p.headline as { label?: string } | undefined)?.label ?? p.orderStatus)} · total ${brl(v.totalCents)}${p.feitoComAConta ? "" : " · feito sem entrar na conta"}`);
    for (const i of (p.items ?? []) as Record<string, unknown>[]) L.push(`    ${s(i.quantity)} × ${s(i.name)} (${brl(i.unitPriceCents)})`);
    const a = p.address as Record<string, unknown> | null;
    if (a) L.push(`    Entrega: ${s(a.recipient)}, ${s(a.street)}, ${s(a.number)}, ${s(a.district)}, ${s(a.city)}/${s(a.state)}, CEP ${s(a.zip)}`);
    if (p.notes) L.push(`    Sua observação: ${s(p.notes)}`);
    if (p.anotacaoInterna) L.push(`    Anotação interna da equipe: ${s(p.anotacaoInterna)}`);
    for (const r of (p.afterSalesRequests ?? []) as Record<string, unknown>[]) {
      L.push(`    Pós-venda: ${s(r.typeLabel)} · ${s(r.statusLabel)} · ${s(r.reasonLabel)}`);
      if (r.textoDoCliente) L.push(`      Seu texto: ${s(r.textoDoCliente)}`);
      if (r.anotacaoInterna) L.push(`      Anotação interna da equipe: ${s(r.anotacaoInterna)}`);
    }
  }
  L.push("", `ORÇAMENTOS (${e.orcamentos.length})`);
  for (const q of e.orcamentos as Record<string, unknown>[]) {
    L.push(`- Orçamento ${s(q.number)} · ${dt(q.createdAt)} · ${s(q.status)} · total ${brl(q.totalCents)}`);
    if (q.message) L.push(`    Mensagem: ${s(q.message)}`);
  }
  L.push("", `CONVERSAS (${e.conversas.length})`);
  for (const cv of e.conversas as Record<string, unknown>[]) {
    L.push(`- Conversa ${s(cv.numero)} · ${s(cv.assunto)} · ${s(cv.situacao)}${cv.mostradaDesde ? ` · mostrada desde ${dt(cv.mostradaDesde)} (antes era de outro cadastro)` : ""}`);
    for (const m of (cv.mensagens ?? []) as Record<string, unknown>[]) L.push(`    [${dt(m.em)}] ${s(m.de)}: ${s(m.texto)}`);
    for (const m of (cv.anotacoesInternas ?? []) as Record<string, unknown>[]) L.push(`    [${dt(m.em)}] ${s(m.de)}: ${s(m.texto)}`);
  }
  L.push("", `PERGUNTAS NA PÁGINA DOS PRODUTOS (${(e.perguntas ?? []).length})`);
  for (const q of (e.perguntas ?? []) as Record<string, unknown>[]) {
    L.push(`- Pergunta ${s(q.numero)} · ${s(q.produto)} · ${s(q.situacao)} · ${dt(q.criadaEm)}`, `    Sua pergunta: ${s(q.pergunta)}`);
    if (q.resposta) L.push(`    Resposta ${brand.of}: ${s(q.resposta)}`);
  }
  L.push("", `AVALIAÇÕES DOS PRODUTOS (${(e.avaliacoes ?? []).length})`);
  for (const r of (e.avaliacoes ?? []) as Record<string, unknown>[]) {
    L.push(`- Avaliação ${s(r.numero)} · ${s(r.produto)} · nota ${s(r.nota)} · ${s(r.situacao)} · como "${s(r.nomeMostrado)}" · ${dt(r.criadaEm)}`);
    if (r.texto) L.push(`    Seu texto: ${s(r.texto)}`);
    if (r.respostaDaInfinity) L.push(`    Resposta ${brand.of}: ${s(r.respostaDaInfinity)}`);
  }
  L.push("", "O arquivo .json que acompanha este traz os mesmos dados, completos e em formato aberto (portabilidade).");
  return L.join("\n") + "\n";
}

/** Auditoria da exportação, SEM o e-mail (G-16): operador, se achou, contagens e a referência do e-mail (HMAC com a chave do servidor). */
export async function recordPrivacyExport(i: { operador: string; email: string; customerId: string | null; encontrado: boolean; contagens?: Record<string, number> }) {
  await audit({ actorType: "system", action: "privacy.export", entityType: "customer", entityId: i.customerId,
    after: { by: i.operador, encontrado: i.encontrado, emailRef: emailRef(i.email), ...(i.contagens ? { contagens: i.contagens } : {}) } });
}
