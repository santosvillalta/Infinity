/**
 * Adapter Anthropic (Messages API). Saída estruturada por tool use com `tool_choice` forçado
 * (https://docs.claude.com/en/docs/agents-and-tools/tool-use/implement-tool-use).
 * A chave vem só do ambiente do servidor; nunca é logada nem devolvida em erro.
 */
import { AiProviderError, type AiInsightProvider, type AiInterpretRequest } from "@/modules/ai/ports/ai-insight-provider";

const ENDPOINT = "https://api.anthropic.com/v1/messages";
const TOOL = "registrar_analise";

export class AnthropicInsightProvider implements AiInsightProvider {
  id = "anthropic";
  constructor(private readonly apiKey: string | undefined, public readonly model: string, private readonly fetchImpl: typeof fetch = fetch) {}
  isConfigured() { return !!this.apiKey && !!this.model; }

  async interpret(req: AiInterpretRequest): Promise<unknown> {
    if (!this.isConfigured()) throw new AiProviderError("not_configured", "IA não configurada");
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), req.timeoutMs);
    try {
      const res = await this.fetchImpl(ENDPOINT, {
        method: "POST", signal: ctrl.signal,
        headers: { "content-type": "application/json", "x-api-key": this.apiKey!, "anthropic-version": "2023-06-01" },
        body: JSON.stringify({
          model: this.model, max_tokens: req.maxOutputTokens, system: req.system,
          tools: [{ name: TOOL, description: "Registra a análise estruturada do insight.", input_schema: req.outputSchema }],
          tool_choice: { type: "tool", name: TOOL },
          // o contexto vai como DADO delimitado, nunca misturado às instruções
          messages: [{ role: "user", content: `<dados_da_loja>\n${JSON.stringify(req.context)}\n</dados_da_loja>\nAnalise somente os dados acima e registre a análise.` }],
        }),
      });
      if (!res.ok) throw new AiProviderError("http", `Provedor respondeu ${res.status}`);   // sem corpo: pode ecoar dados
      const body = (await res.json()) as { content?: { type: string; name?: string; input?: unknown }[] };
      const call = body.content?.find((c) => c.type === "tool_use" && c.name === TOOL);
      if (!call) throw new AiProviderError("no_structured_output", "Resposta sem saída estruturada");
      return call.input;
    } catch (e) {
      if (e instanceof AiProviderError) throw e;
      if ((e as Error).name === "AbortError") throw new AiProviderError("timeout", "Tempo esgotado ao consultar a IA");
      throw new AiProviderError("http", "Falha de comunicação com o provedor");
    } finally { clearTimeout(timer); }
  }
}
