/**
 * Adapter Anthropic (Messages API). Saída estruturada por tool use com `tool_choice` forçado
 * (https://docs.claude.com/en/docs/agents-and-tools/tool-use/implement-tool-use).
 * A chave vem só do ambiente do servidor; nunca é logada nem devolvida em erro.
 * Infinity AI R1: cancelamento do chamador (AbortSignal) propagado ao fetch, uso de tokens (`usage`) informado e
 * códigos de erro distintos para credencial inválida (401/403), limite externo (429) e indisponibilidade (5xx/529).
 * Uma única tentativa por chamada: retry automático poderia multiplicar cobrança.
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
    if (req.signal?.aborted) throw new AiProviderError("cancelled", "Consulta cancelada");
    const ctrl = new AbortController();
    let cancelled = false;
    const onAbort = () => { cancelled = true; ctrl.abort(); };
    req.signal?.addEventListener("abort", onAbort, { once: true });
    const timer = setTimeout(() => ctrl.abort(), req.timeoutMs);
    const tool = req.outputName ?? TOOL;
    try {
      const res = await this.fetchImpl(ENDPOINT, {
        method: "POST", signal: ctrl.signal, redirect: "error",
        headers: { "content-type": "application/json", "x-api-key": this.apiKey!, "anthropic-version": "2023-06-01" },
        body: JSON.stringify({
          model: this.model, max_tokens: req.maxOutputTokens, system: req.system,
          tools: [{ name: tool, description: req.outputDescription ?? "Registra a análise estruturada do insight.", input_schema: req.outputSchema }],
          tool_choice: { type: "tool", name: tool },
          // o contexto vai como DADO delimitado, nunca misturado às instruções
          messages: [{ role: "user", content: `<dados_da_loja>\n${JSON.stringify(req.context)}\n</dados_da_loja>\n${req.instruction ?? "Analise somente os dados acima e registre a análise."}` }],
        }),
      });
      if (!res.ok) {                                                             // sem corpo: pode ecoar dados
        if (res.status === 401 || res.status === 403) throw new AiProviderError("auth", "Credencial do provedor recusada");
        if (res.status === 429) throw new AiProviderError("rate_limited", "Limite do provedor atingido");
        if (res.status >= 500) throw new AiProviderError("unavailable", "Provedor indisponível");
        throw new AiProviderError("http", `Provedor respondeu ${res.status}`);
      }
      const body = (await res.json()) as { content?: { type: string; name?: string; input?: unknown }[]; usage?: { input_tokens?: number; output_tokens?: number } };
      if (body.usage && req.onUsage) req.onUsage({ inputTokens: Number(body.usage.input_tokens ?? 0), outputTokens: Number(body.usage.output_tokens ?? 0) });
      const call = body.content?.find((c) => c.type === "tool_use" && c.name === tool);
      if (!call) throw new AiProviderError("no_structured_output", "Resposta sem saída estruturada");
      return call.input;
    } catch (e) {
      if (e instanceof AiProviderError) throw e;
      if ((e as Error).name === "AbortError") throw cancelled ? new AiProviderError("cancelled", "Consulta cancelada") : new AiProviderError("timeout", "Tempo esgotado ao consultar a IA");
      throw new AiProviderError("http", "Falha de comunicação com o provedor");
    } finally { clearTimeout(timer); req.signal?.removeEventListener("abort", onAbort); }
  }
}
