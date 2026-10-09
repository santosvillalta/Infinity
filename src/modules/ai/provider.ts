import { env } from "@config/env";
import { isProductionRuntime } from "@/lib/runtime-guard";
import type { AiInsightProvider } from "./ports/ai-insight-provider";
import { AnthropicInsightProvider } from "@/integrations/ai/anthropic/anthropic-provider";
import { FixtureAiProvider } from "@/integrations/ai/fixture/fixture-provider";

let override: AiInsightProvider | null | undefined;
/**
 * Provedor configurado por ambiente (AI_PROVIDER/AI_MODEL/credencial). "none" → null (IA desativada).
 * "fixture" (TESTE, sem rede) só fora da produção real — em produção vira null, nunca uma resposta fictícia.
 */
export function getAiProvider(): AiInsightProvider | null {
  if (override !== undefined) return override;
  if (env.AI_PROVIDER === "anthropic") { const p = new AnthropicInsightProvider(env.ANTHROPIC_API_KEY, env.AI_MODEL ?? ""); return p.isConfigured() ? p : null; }
  if (env.AI_PROVIDER === "fixture") return isProductionRuntime() ? null : new FixtureAiProvider();
  return null;
}
export function setAiProviderForTests(p: AiInsightProvider | null | undefined) { override = p; }
