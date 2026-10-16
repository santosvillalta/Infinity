/**
 * Marca do e-mail com os contatos de Empresa (WhatsApp e e-mail do painel). Lê as configurações pelo mesmo módulo que a loja
 * usa (`storeContact`); configurações fora do ar NÃO calam o e-mail — ele sai sem os contatos no rodapé.
 */
import { storeContact } from "@/modules/settings/store-contact";
import { buildBrand, type EmailBrand } from "./email-layout";

export async function loadEmailBrand(): Promise<EmailBrand> {
  return buildBrand(await storeContact().catch(() => null));
}
