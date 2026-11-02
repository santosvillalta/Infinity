import { env } from "@config/env";
import { pickupExpressConfig } from "@config/pickup-express";
import { getSetting } from "@/modules/settings/settings.service";
import { usableSecret } from "./model";

/**
 * Estado da funcionalidade. Ligada só com a chave do painel E o segredo utilizável — sem segredo fica DESLIGADA mesmo com a chave ligada
 * (falha fechada; a prontidão mostra BLOCKED). Chave fora do formato = desligada.
 */
export async function pickupExpressStatus(): Promise<{ active: boolean; switchOn: boolean; secretOk: boolean }> {
  const switchOn = (await getSetting<unknown>(pickupExpressConfig.enabledKey, false)) === true;
  const secretOk = usableSecret(env.PICKUP_CODE_SECRET);
  return { active: switchOn && secretOk, switchOn, secretOk };
}
