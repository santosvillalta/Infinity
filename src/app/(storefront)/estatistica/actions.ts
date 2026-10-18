"use server";
import { cookies } from "next/headers";
import { SESSION_COOKIE } from "@/modules/analytics/collect";
import { STATS_COOKIE, STATS_COOKIE_MAX_AGE_SECONDS } from "@/modules/analytics/stats-choice";

/**
 * "Recusar estatística" (`off`), "Entendi" (`seen`) e "Permitir estatística de novo" (`on` → `seen`) — LGPD parte 1 (R-08 §12, D-7).
 * Só os valores da lista são aceitos; qualquer outro é ignorado sem criar cookie. Recusar também apaga o cookie de sessão de
 * estatística (`infinity_sid`). O cookie só guarda a escolha (não identifica ninguém): 1 ano, `httpOnly`, `SameSite=Lax`.
 * Funciona como formulário comum (sem JavaScript) e é idempotente (clique duplo). A tela é atualizada pelo cliente (router.refresh); sem JavaScript, a resposta do próprio envio já traz a página nova.
 */
export async function setStatsChoiceAction(formData: FormData): Promise<void> {
  const raw = formData.get("choice");
  const choice = raw === "off" ? "off" : raw === "seen" || raw === "on" ? "seen" : null;
  if (!choice) return;
  const jar = await cookies();
  jar.set(STATS_COOKIE, choice, { httpOnly: true, sameSite: "lax", path: "/", maxAge: STATS_COOKIE_MAX_AGE_SECONDS,
    secure: process.env.NODE_ENV === "production" && process.env.APP_ENV !== "e2e" });
  if (choice === "off") jar.delete(SESSION_COOKIE);
}
