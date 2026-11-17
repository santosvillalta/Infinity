"use server";
import { cookies } from "next/headers";
import { CONSENT_COOKIE, CONSENT_MAX_AGE_SECONDS } from "@/modules/conversion-measurement/consent";
import { GOOGLE_COOKIE_NAME_RE } from "@/modules/conversion-measurement/config";

/**
 * "Aceitar" (`granted`) e "Recusar" (`denied`) os cookies de anúncios — R-220, docs/03-funcionalidades/MEDICAO_ANUNCIOS_GOOGLE.md.
 * Só os dois valores da lista valem; qualquer outro é ignorado sem criar cookie. O cookie só guarda a escolha (não identifica ninguém):
 * 6 meses, `httpOnly`, `SameSite=Lax`. Recusar também apaga, aqui no servidor, os cookies do Google "só deste endereço" que chegaram na
 * requisição. Os que o Google grava no domínio-pai (`.dominio.com.br`: `_gcl_au`, `_ga`…) o servidor NÃO consegue apagar sem saber o domínio:
 * quem apaga é o navegador, no clique (`revokeGoogleAds`/`clearGoogleCookies`, que tentam o domínio e os domínios-pai). Sem JavaScript esses
 * cookies ficam até vencer, mas sem a etiqueta carregada o Google não os lê nem os atualiza (a página seguinte já não tem o script).
 * Funciona como formulário comum (sem JavaScript) e é idempotente (clique duplo).
 */
export async function setCookieConsentAction(formData: FormData): Promise<void> {
  const raw = formData.get("choice");
  const choice = raw === "granted" || raw === "denied" ? raw : null;
  if (!choice) return;
  const jar = await cookies();
  jar.set(CONSENT_COOKIE, choice, { httpOnly: true, sameSite: "lax", path: "/", maxAge: CONSENT_MAX_AGE_SECONDS,
    secure: process.env.NODE_ENV === "production" && process.env.APP_ENV !== "e2e" });
  if (choice === "denied") for (const c of jar.getAll()) if (GOOGLE_COOKIE_NAME_RE.test(c.name)) jar.delete(c.name);
}
