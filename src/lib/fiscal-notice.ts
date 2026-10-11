/**
 * Nota fiscal SOB PEDIDO (pedido do dono, 10/10/2026): o dono é MEI e vende a consumidor pessoa física — dispensado de emitir
 * para PF (LC 123/2006 art. 26 §1º; Resolução CGSN 140/2018 art. 106) e obrigado para CNPJ; quando o cliente pede, emite à mão.
 * Texto ÚNICO (checkout, página do pedido, e-mail, atendimento), que nunca promete nota automática. Sem WhatsApp configurado,
 * cita só a página de Atendimento — nunca um link vazio. Ver docs/03-funcionalidades/NOTA_FISCAL_SOB_PEDIDO.md.
 */
export const SUPPORT_PAGE_PATH = "/institucional/contato";

type Channels = { whatsappUrl: string | null | undefined; supportUrl: string };
const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

export const fiscalNotice = {
  lead: "Nota fiscal:",
  body: "emitimos quando você solicitar.",
  ask: "Precisa? Peça",
  tail: "informando o número do pedido.",
  /** Versão texto (e-mail): os links por extenso. */
  text({ whatsappUrl, supportUrl }: Channels) {
    return `Nota fiscal: emitimos quando você solicitar. Precisa? Peça ${whatsappUrl ? `pelo WhatsApp (${whatsappUrl}) ou ` : ""}na página de Atendimento (${supportUrl}), informando o número do pedido.`;
  },
  /** Versão HTML (e-mail). */
  html({ whatsappUrl, supportUrl }: Channels) {
    const wa = whatsappUrl ? `pelo <a href="${esc(whatsappUrl)}">WhatsApp</a> ou ` : "";
    return `<b>Nota fiscal:</b> emitimos quando você solicitar. Precisa? Peça ${wa}na <a href="${esc(supportUrl)}">página de Atendimento</a>, informando o número do pedido.`;
  },
};
