/**
 * Registro de providers LOGÍSTICOS (Etapa 25). Um lugar só decide o que existe NESTE ambiente:
 *  - reais: declaram capacidades verdadeiras (hoje nenhum rastreia — ver melhorenvio-logistics.ts);
 *  - fixture: só com LOGISTICS_PROVIDER_MODE=fixture E fora de produção. Em produção a fixture é RECUSADA (erro), nunca
 *    usada em silêncio — um envio real jamais recebe evento fictício.
 */
import { env } from "@config/env";
import { logisticsConfig } from "@config/logistics";
import { isProductionRuntime } from "@/lib/runtime-guard";
import { FixtureLogisticsProvider } from "@/integrations/shipping/fixture/fixture-logistics";
import { MelhorEnvioLogistics } from "@/integrations/shipping/melhorenvio/melhorenvio-logistics";
import type { LogisticsProvider } from "./ports/logistics-provider";

let override: LogisticsProvider[] | null = null;
/** Só testes: substitui a lista de providers. */
export function setLogisticsProvidersForTests(list: LogisticsProvider[] | null) { override = list; }

export function fixtureLogisticsEnabled(e: Record<string, string | undefined> = process.env) {
  if (env.LOGISTICS_PROVIDER_MODE !== "fixture") return false;
  if (isProductionRuntime(e)) throw new Error("LOGISTICS_PROVIDER_MODE=fixture é só para teste e foi recusado em produção.");
  return true;
}

export function logisticsProviders(): LogisticsProvider[] {
  if (override) return override;
  return [new MelhorEnvioLogistics(), ...(fixtureLogisticsEnabled() ? [new FixtureLogisticsProvider()] : [])];
}
export function getLogisticsProvider(id: string | null | undefined): LogisticsProvider | null {
  return id ? logisticsProviders().find((p) => p.id === id) ?? null : null;
}
/** Opções de "rastreio automático" oferecidas no painel: só quem rastreia DE VERDADE e está configurado. */
export function selectableTrackingProviders() {
  return logisticsProviders().filter((p) => p.capabilities.track && p.isConfigured()).map((p) => ({ id: p.id, name: p.displayName, isFixture: p.isFixture }));
}
export function reverseLabelProviders() {
  return logisticsProviders().filter((p) => p.capabilities.reverseLabel && p.isConfigured()).map((p) => ({ id: p.id, name: p.displayName, isFixture: p.isFixture }));
}

/**
 * Link externo de rastreio: só HTTPS, sem credencial/porta estranha, e host na allowlist (config + host declarado pelo
 * PRÓPRIO provider que devolveu a URL). URL vinda do navegador nunca passa por aqui. Qualquer dúvida → null (só o código).
 */
export function safeTrackingUrl(raw: string | null | undefined, providerId: string | null | undefined): string | null {
  if (!raw) return null;
  let u: URL; try { u = new URL(raw); } catch { return null; }
  if (u.protocol !== "https:" || u.username || u.password || (u.port && u.port !== "443")) return null;
  const provider = getLogisticsProvider(providerId);
  const hosts = new Set([...logisticsConfig.trackingUrlHosts, ...(provider?.trackingUrlHosts ?? [])].map((h) => h.toLowerCase()));
  if (!hosts.has(u.hostname.toLowerCase())) return null;
  return u.toString().length <= 500 ? u.toString() : null;
}
