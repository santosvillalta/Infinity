/**
 * Contato público da loja (WhatsApp, e-mail, dados legais) — sempre das configurações, nunca hard-coded (item 11).
 * Módulo pequeno (só `settings`): o e-mail de pedido e o catálogo usam a MESMA fonte sem puxar a cadeia do catálogo.
 */
import { storeDefaults } from "@config/store";
import { getSetting } from "./settings.service";
import { formatBrPhone } from "./phone-format";

export async function storeContact() {
  const [name, whatsapp, email, legalName, cnpj, address] = await Promise.all([getSetting("store.name", storeDefaults.name), getSetting<string>("store.whatsapp_number", ""), getSetting<string>("store.email", ""),
    getSetting<string>("store.legal_name", ""), getSetting<string>("store.cnpj", ""), getSetting<string>("store.address", "")]);
  const configured = (v: string) => !!v && !v.startsWith("[CONFIGURAR");
  const digits = configured(whatsapp) ? whatsapp.replace(/\D/g, "") : null;
  // dados legais só aparecem quando preenchidos no painel (Etapa 23B) — nunca um valor inventado
  const phone = formatBrPhone(digits);   // telefone por extenso + tel: (mesmo número do WhatsApp cadastrado no painel; nada fixo no código)
  return { name, phoneDisplay: phone?.display ?? null, phoneTel: phone?.tel ?? null, whatsappDigits: digits, whatsappUrl: digits ? `https://wa.me/${digits.length <= 11 ? `55${digits}` : digits}` : null, email: configured(email) ? email : null,
    legalName: configured(legalName) ? legalName : null, cnpj: configured(cnpj) ? cnpj : null, address: configured(address) ? address : null };
}
