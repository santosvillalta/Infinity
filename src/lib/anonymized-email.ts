/**
 * LGPD, PR-L2 (docs/05-seguranca/R-08_LGPD_DIREITOS_DO_TITULAR.md §14.4 e G-20): o e-mail de quem foi anonimizado. Aleatório (nunca
 * o id: quem soubesse o id ocuparia o endereço por um checkout sem conta e a anonimização falharia) e num domínio reservado que não
 * entrega nada (`.invalid`, RFC 2606). Toda entrada de e-mail recusa esse domínio (`notAnonymized`); no banco, um CHECK em
 * `customers` só o aceita num cadastro excluído e no formato do token.
 */
import { randomBytes } from "node:crypto";

export const ANONYMIZED_DOMAIN = "anonimizado.invalid";
export const ANONYMIZED_EMAIL_RE = /^removido-[0-9a-f]{24}@anonimizado\.invalid$/;
/** O texto livre do titular (pós-venda, conversa) vira isto — o trigger de `support_messages` só aceita exatamente este texto. */
export const REMOVED_TEXT = "[removido a pedido do titular]";
export const REMOVED_NAME = "Cliente removido";

/** O e-mail (com espaços ou maiúsculas) é do domínio anonimizado? */
export const isAnonymizedEmail = (email: unknown) => typeof email === "string" && email.trim().toLowerCase().endsWith(`@${ANONYMIZED_DOMAIN}`);

export const newAnonymizedEmail = () => `removido-${randomBytes(12).toString("hex")}@${ANONYMIZED_DOMAIN}`;

/** Para `z.string().email().refine(notAnonymized, …)`: nenhuma entrada aceita o domínio anonimizado. */
export const notAnonymized = (email: string) => !isAnonymizedEmail(email);
