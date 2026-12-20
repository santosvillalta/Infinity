import { cookies } from "next/headers";
import { partnersConfig } from "@config/partners";
import { resolvePartnerClick, type PartnerContext } from "./partners.service";

/** Parceiro do clique no link (cookie httpOnly), já conferido. O navegador nunca informa o parceiro por parâmetro de formulário. */
export async function currentPartner(): Promise<PartnerContext | null> {
  const raw = (await cookies()).get(partnersConfig.cookieName)?.value;
  if (!raw) return null;
  return resolvePartnerClick(raw).catch(() => null);          // banco fora do ar não derruba a loja: só fica sem o desconto
}
