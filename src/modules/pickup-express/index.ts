/**
 * Retirada expressa por app — ÚNICA porta de entrada do módulo (docs/03-funcionalidades/RETIRADA_EXPRESSA_PLANO.md §7.6, §10.12): o resto da loja
 * importa só daqui. Tirar a funcionalidade = desligar a chave (na hora) e, se quiser, apagar o módulo. PR A: só regras e estado, sem tela.
 */
import { env } from "@config/env";
import { pickupExpressConfig } from "@config/pickup-express";
import { getSetting } from "@/modules/settings/settings.service";
import { usableSecret } from "./model";

export { canRevealPickup, codeMatches, eligibility, fitsMotorcycle, isSpCapitalZip, pickupCode, pickupWindow, usableSecret } from "./model";
export type { IneligibleReason, PickupPackage } from "./model";

/**
 * Estado da funcionalidade. Ligada só com a chave do painel E o segredo utilizável — sem segredo fica DESLIGADA mesmo com a chave ligada
 * (falha fechada; a prontidão mostra BLOCKED). Chave fora do formato = desligada.
 */
export async function pickupExpressStatus(): Promise<{ active: boolean; switchOn: boolean; secretOk: boolean }> {
  const switchOn = (await getSetting<unknown>(pickupExpressConfig.enabledKey, false)) === true;
  const secretOk = usableSecret(env.PICKUP_CODE_SECRET);
  return { active: switchOn && secretOk, switchOn, secretOk };
}
