/**
 * Provedor de IA de TESTE — determinístico, SEM rede, sem custo. Só existe para o E2E exercitar o fluxo completo
 * (plano → leituras do servidor → resposta validada) contra o build de produção; `getAiProvider` o recusa em produção.
 * NÃO é um modelo: reconhece um conjunto FECHADO de perguntas (períodos, canal, follow-ups, bruto/estornos, filas) e
 * recusa o resto como "fora do escopo" — não finge entender. A tela mostra um aviso permanente de "modo de teste".
 * As respostas seguem o contrato real: nenhum algarismo, só referências {F1.chave} às métricas que o SERVIDOR calculou.
 */
import { AiProviderError, type AiInsightProvider, type AiInterpretRequest } from "@/modules/ai/ports/ai-insight-provider";

type Hist = { pergunta: string; consultas: { ferramenta: string; argumentos: Record<string, unknown> }[] }[];
type PlanCtx = { pergunta?: string; mes_atual?: string; conversa_anterior?: Hist; ferramentas_permitidas?: { nome: string }[] };
type Metric = { id: string; rotulo: string; valor: string };
type AnswerCtx = { pergunta?: string; resultados?: { fonte: string; titulo: string; metricas: Metric[] }[] };

const CHANGE = /\b(altere|alterar|mude|mudar|ajuste|ajustar|cancele|cancelar|estorne|estornar|reembolse|crie|criar|apague|apagar|aumente|reduza|baixe o pre[cç]o|aplique|confirmo|execute|envie)\b/i;
const norm = (s: string) => s.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");
const prevMonth = (key: string) => { const y = Number(key.slice(0, 4)); const m = Number(key.slice(5, 7)); return m === 1 ? `${y - 1}-12` : `${y}-${String(m - 1).padStart(2, "0")}`; };

function periodFrom(q: string, cur: string, last: Record<string, unknown> | undefined): Record<string, unknown> | null {
  if (/mes (passado|anterior ao atual)/.test(q)) return { periodo: "mes_passado" };
  if (/(este|esse|neste|nesse) mes|mes atual/.test(q)) return { periodo: "mes_atual" };
  if (/(mes anterior|mes antes)/.test(q) && last) {                // follow-up: o mês ANTES do que foi consultado por último
    const lastMonth = last.periodo === "mes_passado" ? prevMonth(cur) : last.periodo === "mes_atual" ? cur : last.periodo === "mes_especifico" ? String(last.mes) : null;
    return lastMonth ? { periodo: "mes_especifico", mes: prevMonth(lastMonth) } : null;
  }
  if (/semana passada/.test(q)) return { periodo: "semana_passada" };
  if (/(esta|nesta|essa) semana|semana atual/.test(q)) return { periodo: "semana_atual" };
  if (/hoje/.test(q)) return { periodo: "hoje" };
  return null;
}
const channelFrom = (q: string) => (/mercado livre|\bml\b/.test(q) ? "mercado_livre" : /\bsite\b/.test(q) ? "site" : /todos os canais/.test(q) ? "all" : null);

export class FixtureAiProvider implements AiInsightProvider {
  id = "fixture"; model = "fixture-2";
  isConfigured() { return true; }
  async interpret(req: AiInterpretRequest): Promise<unknown> {
    if (req.signal?.aborted) throw new AiProviderError("cancelled", "Consulta cancelada");
    if (req.outputName === "planejar_consulta") return this.plan(req.context as PlanCtx);
    if (req.outputName === "responder_consulta") return this.answer(req.context as AnswerCtx);
    // interpretação de insights (23D.2) — texto sem números, dentro do contrato
    return { summary: "O insight indica um ponto a revisar.", evidence: [], interpretation: "Há associação nos dados, mas eles não bastam para afirmar causa.",
      confidence: "baixa", confidence_reason: "Provedor de teste.", recommended_actions: [{ category: "aguardar_mais_dados", text: "Acompanhar os próximos dias." }], caveats: [] };
  }

  private plan(c: PlanCtx) {
    const q = norm(c.pergunta ?? ""); const allowed = new Set((c.ferramentas_permitidas ?? []).map((t) => t.nome));
    if (CHANGE.test(q)) return { intencao: "pedido_de_alteracao", ferramentas: [] };
    const last = c.conversa_anterior?.at(-1)?.consultas?.[0];
    const cur = c.mes_atual ?? "";
    const tool = /brut|estorn|sem contar|descont/.test(q) ? "faturamento_bruto_e_estornos"
      : /mais vend|campe/.test(q) ? "produtos_mais_vendidos"
      : /manuten/.test(q) ? "fila_de_manutencao"
      : /orcament/.test(q) ? "orcamentos_aguardando"
      : /acabar|estoque baixo|estoque minimo|repor/.test(q) ? "estoque_baixo"
      : /margem|custo/.test(q) ? "lacunas_de_custo"
      : /excec/.test(q) ? "excecoes_financeiras"
      : /precisam de atencao|atrasad/.test(q) ? "pedidos_que_precisam_de_atencao"
      : /vend|fatur/.test(q) ? "vendas_periodo"
      : last && (periodFrom(q, cur, last.argumentos) || channelFrom(q) || /pedidos|quant/.test(q)) ? last.ferramenta   // follow-up curto
      : null;
    if (!tool || !allowed.has(tool)) return { intencao: "fora_do_escopo", ferramentas: [] };
    const base = last && last.ferramenta === tool ? { ...last.argumentos } : {};
    const args: Record<string, unknown> = { ...base };
    const per = periodFrom(q, cur, last?.argumentos);
    if (per) { delete args.mes; Object.assign(args, per); }
    const ch = channelFrom(q); if (ch) args.canal = ch;
    if (!["vendas_periodo", "faturamento_bruto_e_estornos", "produtos_mais_vendidos", "lacunas_de_custo"].includes(tool)) for (const k of Object.keys(args)) delete args[k];
    if (tool === "lacunas_de_custo" || tool === "produtos_mais_vendidos") delete args.canal;
    return { intencao: "consulta", ferramentas: [{ nome: tool, argumentos: args }] };
  }

  private answer(c: AnswerCtx) {
    const q = norm(c.pergunta ?? ""); const r = c.resultados ?? [];
    if (!r.length || !r[0].metricas.length) return { situacao: "dados_insuficientes", resposta: "Não há dados suficientes nas fontes consultadas para responder.", avisos: [], faltou: [], fontes: r.map((x) => x.fonte) };
    const src = r[0]; const has = (k: string) => src.metricas.find((m) => m.id === `${src.fonte}.${k}`);
    const pick: string[] = [];
    const want = (k: string) => { if (has(k) && !pick.includes(k)) pick.push(k); };
    if (/brut|estorn|sem contar|descont/.test(q)) { want("bruto_total"); want("bruto_site"); want("apos_estornos_site"); if (/sem contar|exclu|sem os/.test(q)) want("sem_pedidos_estornados_site"); want("bruto_ml"); }
    if (/pedido/.test(q)) { want("pedidos"); want("pedidos_pagos_site"); want("atrasados"); want("a_preparar"); }
    if (/vend|fatur|quanto/.test(q) && !pick.length) want("faturamento");
    if (/manuten|orcament/.test(q)) { want("em_aberto"); want("aguardando_loja"); want("aguardando_cliente"); want("aceitos"); }
    if (!pick.length) pick.push(src.metricas[0].id.split(".")[1]);
    const label = (k: string) => has(k)!.rotulo.toLowerCase();
    const parts = pick.slice(0, 4).map((k) => `${label(k)}: {${src.fonte}.${k}}`);
    const resposta = `${parts[0].charAt(0).toUpperCase()}${parts[0].slice(1)}${parts.length > 1 ? `; ${parts.slice(1).join("; ")}` : ""}.`;
    return { situacao: "respondida", resposta, avisos: [], faltou: [], fontes: [src.fonte] };
  }
}
