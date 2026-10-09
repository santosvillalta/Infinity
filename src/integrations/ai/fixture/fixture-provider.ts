/**
 * Provedor de IA de TESTE (Infinity AI R1) — determinístico, SEM rede, sem custo. Só existe para o E2E exercitar o fluxo
 * completo (plano → leituras do servidor → resposta validada) contra o build de produção. `getAiProvider` o recusa em
 * produção (`isProductionRuntime`). Não "sabe" nada: escolhe ferramentas por palavras da pergunta e só repete números
 * que o SERVIDOR calculou — exatamente o contrato que o validador cobra de um modelo real.
 */
import { AiProviderError, type AiInsightProvider, type AiInterpretRequest } from "@/modules/ai/ports/ai-insight-provider";

type PlanCtx = { pergunta?: string; ferramentas_permitidas?: { nome: string }[] };
type AnswerCtx = { pergunta?: string; resultados?: { fonte: string; titulo: string; metricas: { id: string; rotulo: string; valor: string }[] }[] };

const ROUTES: [RegExp, string][] = [
  [/(mais vendid|campe|top)/i, "produtos_mais_vendidos"],
  [/(ruptura|faltou|sem estoque).*(venda)|(venda).*(ruptura)/i, "ruptura_x_vendas"],
  [/(acabar|estoque baixo|estoque m[ií]nimo|repor)/i, "estoque_baixo"],
  [/(manuten)/i, "fila_de_manutencao"],
  [/(or[cç]amento)/i, "orcamentos_aguardando"],
  [/(margem|custo)/i, "lacunas_de_custo"],
  [/(exce[cç])/i, "excecoes_financeiras"],
  [/(pedido)/i, "pedidos_que_precisam_de_atencao"],
  [/(venda|fatur|semana|m[eê]s|per[ií]odo)/i, "vendas_periodo"],
];
const CHANGE = /\b(altere|alterar|mude|mudar|ajuste|ajustar|cancele|cancelar|estorne|estornar|reembolse|crie|criar|apague|apagar|aumente|reduza|baixe o pre[cç]o|aplique|confirmo|execute|envie)\b/i;

export class FixtureAiProvider implements AiInsightProvider {
  id = "fixture"; model = "fixture-1";
  isConfigured() { return true; }
  async interpret(req: AiInterpretRequest): Promise<unknown> {
    if (req.signal?.aborted) throw new AiProviderError("cancelled", "Consulta cancelada");
    if (req.outputName === "planejar_consulta") {
      const c = req.context as PlanCtx; const q = c.pergunta ?? "";
      const allowed = new Set((c.ferramentas_permitidas ?? []).map((t) => t.nome));
      if (CHANGE.test(q)) return { intencao: "pedido_de_alteracao", ferramentas: [] };
      const picked = ROUTES.filter(([re, t]) => re.test(q) && allowed.has(t)).map(([, t]) => t);
      const tools = [...new Set(picked)].slice(0, 2).map((nome) => ({ nome, argumentos: nome === "vendas_periodo" ? { periodo: /semana passada/i.test(q) ? "semana_passada" : /m[eê]s/i.test(q) ? "mes_atual" : "semana_atual" } : {} }));
      return { intencao: tools.length ? "consulta" : "fora_do_escopo", ferramentas: tools };
    }
    if (req.outputName === "responder_consulta") {
      const c = req.context as AnswerCtx; const r = c.resultados ?? [];
      const m = r.flatMap((x) => x.metricas.slice(0, 2).map((mm) => ({ ...mm, fonte: x.fonte })));
      if (!m.length) return { situacao: "dados_insuficientes", resumo: "Não há dados suficientes nas fontes consultadas para responder.", fatos: [], hipoteses: [], recomendacoes: [], limitacoes: ["Fixture de teste: nenhuma métrica disponível."], fontes: r.map((x) => x.fonte) };
      return {
        situacao: "respondida",
        resumo: `${m[0].rotulo}: ${m[0].valor}.`,
        fatos: m.map((x) => ({ texto: `${x.rotulo}: ${x.valor}.`, metricas: [x.id], fontes: [x.fonte] })),
        hipoteses: ["Os números indicam a situação atual; a causa não pode ser afirmada só com estes dados."],
        recomendacoes: ["Abra a tela de origem para conferir os detalhes."],
        limitacoes: ["Resposta gerada pelo provedor de TESTE (fixture)."],
        fontes: r.map((x) => x.fonte),
      };
    }
    // interpretação de insights (23D.2) — texto sem números, dentro do contrato
    return { summary: "O insight indica um ponto a revisar.", evidence: [], interpretation: "Há associação nos dados, mas eles não bastam para afirmar causa.",
      confidence: "baixa", confidence_reason: "Provedor de teste.", recommended_actions: [{ category: "aguardar_mais_dados", text: "Acompanhar os próximos dias." }], caveats: [] };
  }
}
