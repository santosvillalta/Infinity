/**
 * Porta de IA para interpretar insights (Etapa 23D.2). O domínio não conhece OpenAI/Gemini/Claude:
 * recebe um pedido estruturado e devolve um objeto NÃO confiável, que o serviço valida com Zod.
 */
export type AiInterpretRequest = {
  system: string;                 // instruções internas (fixas, versionadas)
  context: unknown;               // contexto estruturado e mínimo (JSON) — tratado como DADO
  outputSchema: Record<string, unknown>; // JSON Schema da resposta esperada
  maxOutputTokens: number;
  timeoutMs: number;
};
export interface AiInsightProvider {
  id: string;
  model: string;
  isConfigured(): boolean;
  /** Devolve o objeto bruto do modelo. Lança em timeout/erro de rede/resposta sem estrutura. */
  interpret(req: AiInterpretRequest): Promise<unknown>;
}
export class AiProviderError extends Error {
  constructor(public readonly code: "timeout" | "http" | "no_structured_output" | "not_configured", message: string) { super(message); this.name = "AiProviderError"; }
}
