/**
 * B-10 (decisão do dono, 11/10): aviso de "orçamento pronto/atualizado" — e-mail automático no envio e mensagem pronta para
 * o WhatsApp do painel. Funções PURAS (sem banco). O aviso nunca leva valores nem token: o link leva à consulta, que pede o
 * código no mesmo e-mail (SEC-01B). Ver docs/03-funcionalidades/B-10_AVISO_ORCAMENTO_PRONTO.md.
 */
import { toCivilDate } from "@/lib/dates";

const esc = (v: string) => v.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const dateBR = (d: Date) => toCivilDate(d).split("-").reverse().join("/");

/** Link da consulta do orçamento pelo número (a página só abre com o código ou a conta com e-mail comprovado). */
export function quoteNoticeLink(siteUrl: string, number: string): string {
  return `${siteUrl.replace(/\/+$/, "")}/orcamento?numero=${encodeURIComponent(number)}`;
}

export function quoteNoticeEmail(n: { number: string; validUntil: Date | null; updated: boolean; link: string; storeName: string }) {
  const subject = n.updated ? `Seu orçamento ${n.number} foi atualizado` : `Seu orçamento ${n.number} está pronto`;
  const head = n.updated
    ? `O orçamento ${n.number} da ${n.storeName} foi atualizado pela nossa equipe. Valores ou condições podem ter mudado: confira a versão atual antes de aprovar.`
    : `O orçamento ${n.number} da ${n.storeName} está pronto.`;
  const validity = n.validUntil ? `Ele vale até ${dateBR(n.validUntil)}.` : "";
  const how = "Para ver os valores e aprovar ou recusar, acesse o link abaixo. Por segurança, a página pode pedir um código, que enviaremos para este mesmo e-mail.";
  const text = [head, ...(validity ? ["", validity] : []), "", how, "", n.link, "", "Se você não pediu este orçamento, ignore este e-mail."].join("\n");
  const html = `<p>${esc(head)}</p>${validity ? `<p>${esc(validity)}</p>` : ""}<p>${esc(how)}</p><p><a href="${esc(n.link)}">${esc(n.link)}</a></p><p>Se você não pediu este orçamento, ignore este e-mail.</p>`;
  return { subject, text, html };
}

/**
 * Telefone do cliente → dígitos do WhatsApp (55 + DDD + número) só quando é um número brasileiro: DDD de 11 a 99 sem zero,
 * celular com 9 dígitos começando em 9 ou fixo com 8 começando de 2 a 5. Número de outro país ou inválido → `null`.
 */
export function customerWhatsappDigits(phone: string): string | null {
  const raw = (phone ?? "").trim();
  let d = raw.replace(/\D/g, "");
  if (raw.startsWith("+") && !d.startsWith("55")) return null;
  if ((d.length === 12 || d.length === 13) && d.startsWith("55")) d = d.slice(2);
  if (d.length !== 10 && d.length !== 11) return null;
  const ddd = d.slice(0, 2); const rest = d.slice(2);
  if (!/^[1-9][1-9]$/.test(ddd)) return null;
  if (rest.length === 9 ? !rest.startsWith("9") : !/^[2-5]/.test(rest)) return null;
  return `55${d}`;
}

/**
 * E-mail mascarado para a mensagem do WhatsApp (decisão do dono, C1 — R-111): primeira letra, `***` e o domínio inteiro
 * (`j***@gmail.com`). O cliente nota um e-mail digitado errado sem o endereço completo ir na mensagem. Sem `@` válido → `null`.
 */
export function maskEmail(email: string): string | null {
  const m = /^([^@\s])[^@\s]*@([^@\s]+)$/.exec((email ?? "").trim());
  return m ? `${m[1]}***@${m[2]}` : null;
}

/** Mensagem pronta para a equipe mandar pelo WhatsApp dela (nada é enviado sozinho). `href` nulo → telefone não reconhecido. */
export function quoteWhatsappNotice(q: { name: string; phone: string; email: string; number: string; updated: boolean; link: string; storeName: string }) {
  const first = q.name.trim().split(/\s+/)[0] || "";
  const masked = maskEmail(q.email);
  const text = `Olá${first ? `, ${first}` : ""}! Seu orçamento nº ${q.number} da ${q.storeName} ${q.updated ? "foi atualizado" : "está pronto"}. Para ver os valores e aprovar, acesse ${q.link} e confirme com o código que enviaremos para o seu e-mail${masked ? ` (${masked})` : ""}.`;
  const digits = customerWhatsappDigits(q.phone);
  return { text, href: digits ? `https://wa.me/${digits}?text=${encodeURIComponent(text)}` : null };
}
