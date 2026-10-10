/**
 * Porta de IA para interpretar insights (Etapa 23D.2). O domínio não conhece OpenAI/Gemini/Claude:
 * recebe um pedido estruturado e devolve um objeto NÃO confiável, que o serviço valida com Zod.
 * Infinity AI R1: extensão COMPATÍVEL (todos os campos novos são opcionais) — cancelamento, nome/descrição da saída
 * estruturada, instrução final e relatório de uso de tokens. Nenhuma ferramenta EXECUTÁVEL passa por aqui: o provedor
 * só preenche UM objeto estruturado (tool use forçado); quem decide e executa leituras é o servidor.
 */
export type AiInterpretRequest = {
  system: string;                 // instruções internas (fixas, versionadas)
  context: unknown;               // contexto estruturado e mínimo (JSON) — tratado como DADO
  outputSchema: Record<string, unknown>; // JSON Schema da resposta esperada
  maxOutputTokens: number;
  timeoutMs: number;
  /** cancelamento do chamador (ex.: o administrador cancelou ou a requisição HTTP caiu) — propagado ao fetch */
  signal?: AbortSignal;
  /** nome/descrição da saída estruturada (padrão: os da interpretação de insights) */
  outputName?: string;
  outputDescription?: string;
  /** frase final da mensagem, depois dos dados (padrão: a da interpretação de insights) */
  instruction?: string;
  /** uso informado pelo provedor (quando houver) */
  onUsage?: (u: { inputTokens: number; outputTokens: number }) => void;
};
export interface AiInsightProvider {
  id: string;
  model: string;
  isConfigured(): boolean;
  /** Devolve o objeto bruto do modelo. Lança em timeout/erro de rede/resposta sem estrutura. */
  interpret(req: AiInterpretRequest): Promise<unknown>;
}
export type AiProviderErrorCode = "timeout" | "http" | "no_structured_output" | "not_configured" | "auth" | "rate_limited" | "unavailable" | "cancelled";
export class AiProviderError extends Error {
  constructor(public readonly code: AiProviderErrorCode, message: string) { super(message); this.name = "AiProviderError"; }
}
