/** A mensagem e o endereço do WhatsApp: usados na tela do servidor (lista) e no navegador. */

/** Texto aprovado pelo dono (29/12); ele pode mudar antes de enviar. */
export const SHARE_MESSAGE = "Olá! Separei estes produtos para você. É só abrir o link, conferir e finalizar a compra:";
/** Só abre o WhatsApp com a mensagem pronta: quem escolhe o contato e envia é o dono. */
export const whatsappHref = (link: string, message = SHARE_MESSAGE) => `https://wa.me/?text=${encodeURIComponent(`${message.trim()} ${link}`)}`;
