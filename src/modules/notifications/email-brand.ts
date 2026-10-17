/**
 * Marca do e-mail com os contatos de Empresa (WhatsApp e e-mail do painel). Lê as configurações pelo mesmo módulo que a loja
 * usa (`storeContact`); configurações fora do ar NÃO calam o e-mail — ele sai sem os contatos no rodapé.
 * `contacts: false` tira os contatos de propósito (e-mails do estorno — R-121): só a marca.
 */
import { storeContact } from "@/modules/settings/store-contact";
import { buildBrand, withoutContacts, type EmailBrand } from "./email-layout";

export async function loadEmailBrand(opts: { contacts?: boolean } = {}): Promise<EmailBrand> {
  const brand = buildBrand(await storeContact().catch(() => null));
  return opts.contacts === false ? withoutContacts(brand) : brand;
}
