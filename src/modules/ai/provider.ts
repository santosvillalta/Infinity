import { env } from "@config/env";
import type { AiInsightProvider } from "./ports/ai-insight-provider";
import { AnthropicInsightProvider } from "@/integrations/ai/anthropic/anthropic-provider";

let override: AiInsightProvider | null | undefined;
/** Provedor configurado por ambiente (AI_PROVIDER/AI_MODEL/credencial). "none" → null (IA desativada). */
export function getAiProvider(): AiInsightProvider | null {
  if (override !== undefined) return override;
  if (env.AI_PROVIDER === "anthropic") { const p = new AnthropicInsightProvider(env.ANTHROPIC_API_KEY, env.AI_MODEL ?? ""); return p.isConfigured() ? p : null; }
  return null;
}
export function setAiProviderForTests(p: AiInsightProvider | null | undefined) { override = p; }
