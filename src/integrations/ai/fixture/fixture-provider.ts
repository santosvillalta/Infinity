/**
 * Provedor de IA de TESTE — determinístico, SEM rede, sem custo. Só existe para o E2E exercitar o fluxo completo
 * (plano → leituras do servidor → resposta validada) contra o build de produção; `getAiProvider` o recusa em produção.
 * NÃO é um modelo: reconhece um conjunto FECHADO de perguntas (períodos, canal, follow-ups, bruto/estornos, filas) e
 * recusa o resto como "fora do escopo" — não finge entender. A tela mostra um aviso permanente de "modo de teste".
 * As respostas seguem o contrato real: nenhum algarismo, só referências {F1.chave} às métricas que o SERVIDOR calculou.
 * Bloco 1: reconhece pedidos de PROPOSTA (rascunho de produto, entrada de estoque, promoção) e só COPIA o que está escrito
 * (SKU, quantidade, motivo, percentual, datas dd/mm/aaaa hh:mm) — nunca calcula prazos; o servidor valida tudo.
 */
import { AiProviderError, type AiInsightProvider, type AiInterpretRequest } from "@/modules/ai/ports/ai-insight-provider";

type Proposal = { ferramenta: string; argumentos: Record<string, unknown> };
type Hist = { pergunta: string; consultas: { ferramenta: string; argumentos: Record<string, unknown> }[]; proposta?: Proposal }[];
type PlanCtx = { pergunta?: string; mes_atual?: string; conversa_anterior?: Hist; ferramentas_permitidas?: { nome: string }[]; propostas_permitidas?: { nome: string }[]; contexto_da_tela?: { tipo: string; rotulo: string } };
/** AI-03: a pergunta aponta para o item da tela? (o servidor confere de novo; aqui só decide o argumento) */
const DEICTIC = /\b(d?es[st][ea]|aqui|deste|desse|neste|nesse)\b/;
type Metric = { id: string; rotulo: string; valor: string };
type AnswerCtx = { pergunta?: string; resultados?: { fonte: string; titulo: string; metricas: Metric[] }[] };

const CHANGE = /\b(altere|alterar|mude|mudar|ajuste|ajustar|cancele|cancelar|estorne|estornar|reembolse|crie|criar|apague|apagar|aumente|reduza|baixe o pre[cç]o|aplique|confirmo|execute|envie|retire|retirar|remova|publique|pode fazer)\b/i;

// ---- Bloco 1: extração LITERAL do que o usuário escreveu (o "modelo" de teste não calcula nada). `q` = sem acentos.
const DT = /\b(\d{1,2})\/(\d{1,2})\/(\d{4})\s*(?:às|as)?\s*(\d{1,2}):(\d{2})\b/gi;
const dates = (raw: string) => [...raw.matchAll(DT)].map((m) => `${m[3]}-${m[2].padStart(2, "0")}-${m[1].padStart(2, "0")}T${m[4].padStart(2, "0")}:${m[5]}`);
function skuList(raw: string): string[] {
  const m = /\bskus?\s*:?\s*([A-Za-z0-9][A-Za-z0-9-]*(?:\s*(?:,|\be\b)\s*[A-Za-z0-9][A-Za-z0-9-]*)*)/i.exec(raw);
  return m ? m[1].split(/\s*(?:,|\be\b)\s*/).filter(Boolean) : [];
}
function proposalFrom(raw: string, q: string, allowed: Set<string>, last?: Proposal): Proposal | null {
  const d = dates(raw);
  if (allowed.has("entrada_estoque") && /(adicion|acrescent|entrada|repor)/.test(q) && /(unidade|peca|estoque)/.test(q)) {
    const a: Record<string, unknown> = {}; const sku = skuList(raw)[0]; if (sku) a.sku = sku;
    const qty = /(-?\d+(?:[.,]\d+)?)\s*(?:unidades?|peças?|pecas?|un\b)/i.exec(raw); if (qty) a.quantidade = /^-?\d+$/.test(qty[1]) ? Number(qty[1]) : qty[1];
    const why = /motivo\s*:?\s*(.+)$/i.exec(raw); if (why) a.motivo = why[1].trim();
    return { ferramenta: "entrada_estoque", argumentos: a };
  }
  if (allowed.has("promocao") && /promoc/.test(q)) {
    const a: Record<string, unknown> = {}; const pct = /(\d+)\s*%/.exec(raw); if (pct) a.percentual = Number(pct[1]);
    const skus = skuList(raw); if (skus.length) a.skus = skus; else if (/\bn?(est|ess)[ea]s produtos\b/.test(q)) a.usar_produtos_da_conversa = true;
    if (d.length >= 2) { a.inicio = d[0]; a.fim = d[1]; }
    const mm = /margem m[ií]nima de (\d+)\s*%/i.exec(raw); if (mm) a.margem_minima = Number(mm[1]);
    return { ferramenta: "promocao", argumentos: a };
  }
  // AI-07: pedido / orçamento (número escrito ou "este pedido/orçamento" — o servidor confere a tela)
  const pedidoN = /pedido\s*#?\s*(\d{1,12})/.exec(q); const orcN = /orcamento\s*#?\s*(\d{1,12})/.exec(q);
  const deic = /\b(d?es[st][ea]|aqui|deste|desse|neste|nesse)\b/.test(q);
  if (allowed.has("cancelar_pedido") && /\bcancel/.test(q) && /pedido/.test(q))
    return { ferramenta: "cancelar_pedido", argumentos: pedidoN ? { numero: Number(pedidoN[1]) } : deic ? { usar_pedido_da_tela: true } : {} };
  if (allowed.has("status_pedido") && /pedido/.test(q) && /(prepar|envi|expedi|despach)/.test(q) && /(marqu|coloqu|mud|pass|atualiz)/.test(q))
    return { ferramenta: "status_pedido", argumentos: { ...(pedidoN ? { numero: Number(pedidoN[1]) } : deic ? { usar_pedido_da_tela: true } : {}), ...(/prepar/.test(q) ? { situacao: "em_preparacao" } : /(envi|expedi|despach)/.test(q) ? { situacao: "enviado" } : {}) } };
  if (allowed.has("etapa_orcamento") && /orcamento/.test(q) && /(analis|recus)/.test(q) && /(marqu|coloqu|mud|pass|atualiz)/.test(q))
    return { ferramenta: "etapa_orcamento", argumentos: { ...(orcN ? { numero: Number(orcN[1]) } : deic ? { usar_orcamento_da_tela: true } : {}), ...(/recus/.test(q) ? { etapa: "recusado" } : { etapa: "em_analise" }) } };
  // AI-06: troca de PREÇO — copia o valor escrito ("R$ 49,90"); nunca calcula
  if (allowed.has("preco_canal") && /(troqu|mud|alter|atualiz|pass)/.test(q) && /\bpreco\b/.test(q) && /R\$\s*\d/.test(raw)) {
    const a: Record<string, unknown> = {}; const sku = skuList(raw)[0]; if (sku) a.sku = sku;
    const price = /R\$\s*(\d{1,3}(?:\.\d{3})*(?:,\d{1,2})?|\d+(?:,\d{1,2})?)/.exec(raw); if (price) a.preco = `R$ ${price[1]}`;
    const offer = /op[cç][aã]o\s+"([^"]+)"/i.exec(raw); if (offer) a.oferta = offer[1];
    return { ferramenta: "preco_canal", argumentos: a };
  }
  // AI-05: troca de NOME / DESCRIÇÃO CURTA — copia literalmente o texto entre aspas
  if (allowed.has("editar_texto_produto") && /(troqu|mud|alter|atualiz)/.test(q) && /(\bnome\b|descri[cç][aã]o)/.test(q) && /"[^"]+"/.test(raw)) {
    const a: Record<string, unknown> = {}; const sku = skuList(raw)[0]; if (sku) a.sku = sku;
    const nome = /\bnome\b[^"]*"([^"]+)"/i.exec(raw); if (nome) a.nome = nome[1];
    const desc = /descri[cç][aã]o(?:\s+curta)?[^"]*"([^"]+)"/i.exec(raw); if (desc) a.descricao_curta = desc[1];
    return { ferramenta: "editar_texto_produto", argumentos: a };
  }
  if (allowed.has("rascunho_produto") && /(cadastro|rascunho)/.test(q) && /produto/.test(q)) {
    const a: Record<string, unknown> = {}; const name = /(?:produto|chamado|nome)\s*:?\s*"([^"]+)"/i.exec(raw); if (name) a.nome = name[1];
    const sku = skuList(raw)[0]; if (sku) a.sku = sku;
    const cat = /categoria\s*:?\s*"([^"]+)"/i.exec(raw); if (cat) a.categoria = cat[1];
    const br = /marca\s*:?\s*"([^"]+)"/i.exec(raw); if (br) a.marca = br[1];
    const desc = /descri[cç][aã]o\s*:?\s*"([^"]+)"/i.exec(raw); if (desc) a.descricao_curta = desc[1];
    return { ferramenta: "rascunho_produto", argumentos: a };
  }
  // follow-up de uma proposta incompleta: repete a anterior e só acrescenta o que a nova mensagem traz
  if (last && allowed.has(last.ferramenta)) {
    const a = { ...last.argumentos };
    if (last.ferramenta === "promocao" && d.length >= 2) { a.inicio = d[0]; a.fim = d[1]; return { ferramenta: last.ferramenta, argumentos: a }; }
    if (last.ferramenta === "entrada_estoque") {
      const qty = /(-?\d+)\s*(?:unidades?|peças?|pecas?)/i.exec(raw); if (qty) a.quantidade = Number(qty[1]);
      const why = /motivo\s*:?\s*(.+)$/i.exec(raw); if (why) a.motivo = why[1].trim();
      if (qty || why) return { ferramenta: last.ferramenta, argumentos: a };
    }
  }
  return null;
}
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
    const proposals = new Set((c.propostas_permitidas ?? []).map((t) => t.nome));
    const outside = q.replace(/"[^"]*"/g, " ");                     // texto entre aspas (nome, descrição) é DADO
    const screen = c.contexto_da_tela?.tipo ?? null; const deictic = DEICTIC.test(q);
    if (proposals.size && !/\b(confirmo|execute|pode fazer|sim)\b/.test(outside)) {
      const p = proposalFrom(c.pergunta ?? "", q, proposals, CHANGE.test(outside) ? undefined : c.conversa_anterior?.at(-1)?.proposta);
      // AI-03: "deste produto" com produto na tela → o servidor substitui pelo alvo resolvido
      if (p && screen === "produto" && deictic && !/\best[ea]s produtos\b/.test(q) && !p.argumentos.sku && !(p.argumentos.skus as unknown[] | undefined)?.length) p.argumentos.usar_produto_da_tela = true;
      if (p) return { intencao: "propor_acao", ferramentas: [], proposta: p };
    }
    if (CHANGE.test(q)) return { intencao: "pedido_de_alteracao", ferramentas: [] };
    // AI-03 — leituras com alvo: código/número escrito ou item da tela (só quando a pergunta aponta para ele)
    const raw = c.pergunta ?? "";
    if (allowed.has("analise_produto") && /(analis|resum)/.test(q) && /(produto|sku|\besse\b|\beste\b)/.test(q)) {
      const sku = skuList(raw)[0];
      return { intencao: "consulta", ferramentas: [{ nome: "analise_produto", argumentos: sku ? { sku } : screen === "produto" && deictic ? { usar_contexto: true } : {} }] };
    }
    const pedidoN = /pedido\s*#?\s*(\d{1,12})/.exec(q); const orcN = /orcamento\s*#?\s*(\d{1,12})/.exec(q);
    if (allowed.has("situacao_pedido") && (pedidoN || (screen === "pedido" && deictic && /pedido/.test(q))))
      return { intencao: "consulta", ferramentas: [{ nome: "situacao_pedido", argumentos: pedidoN ? { numero: Number(pedidoN[1]) } : { usar_contexto: true } }] };
    if (allowed.has("situacao_orcamento") && (orcN || (screen === "orçamento" && deictic && /orcamento/.test(q))))
      return { intencao: "consulta", ferramentas: [{ nome: "situacao_orcamento", argumentos: orcN ? { numero: Number(orcN[1]) } : { usar_contexto: true } }] };
    const last = c.conversa_anterior?.at(-1)?.consultas?.[0];
    const cur = c.mes_atual ?? "";
    const tool = /brut|estorn|sem contar|descont/.test(q) ? "faturamento_bruto_e_estornos"
      // AI-02 — análise cruzada (antes das regras genéricas de "vend"/"margem")
      : /convers|funil/.test(q) ? "funil_de_conversao"
      : /(procura|interesse|visualiz)/.test(q) && /(pouca venda|vende pouco|vendem pouco|pouca|pouco)/.test(q) ? "procura_sem_venda"
      : /margem (piorou|caiu|diminuiu|baixou|mudou)|onde a margem|margem por produto|piorou a margem/.test(q) ? "variacao_de_margem"
      : /\bbusca|pesquis|termos? (mais )?buscad/.test(q) ? "demanda_de_busca"
      : /insight|merece atencao|sinais|o que esta acontecendo/.test(q) ? "insights_do_periodo"
      : /saude|integrac|pronta para vender|pronto para vender|status da loja/.test(q) ? "saude_integracoes"
      : /sem estoque|ruptura|esgotad/.test(q) && /vend/.test(q) ? "ruptura_x_vendas"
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
    if (!["vendas_periodo", "faturamento_bruto_e_estornos", "produtos_mais_vendidos", "lacunas_de_custo", "funil_de_conversao", "procura_sem_venda", "variacao_de_margem", "demanda_de_busca", "insights_do_periodo"].includes(tool)) for (const k of Object.keys(args)) delete args[k];
    if (["lacunas_de_custo", "produtos_mais_vendidos", "funil_de_conversao", "procura_sem_venda", "demanda_de_busca", "insights_do_periodo"].includes(tool)) delete args.canal;
    // períodos aceitos pelas ferramentas com lista fechada (o resto volta ao padrão da ferramenta)
    const closed: Record<string, string[]> = { demanda_de_busca: ["7d", "30d", "mes_atual", "mes_passado"], insights_do_periodo: ["7d", "30d", "mes_atual"] };
    if (closed[tool] && !closed[tool].includes(String(args.periodo))) { delete args.periodo; delete args.mes; }
    return { intencao: "consulta", ferramentas: [{ nome: tool, argumentos: args }] };
  }

  private answer(c: AnswerCtx) {
    const q = norm(c.pergunta ?? ""); const r = c.resultados ?? [];
    if (!r.length || !r[0].metricas.length) return { situacao: "dados_insuficientes", resposta: "Não há dados suficientes nas fontes consultadas para responder.", avisos: [], faltou: [], fontes: r.map((x) => x.fonte) };
    const src = r[0]; const has = (k: string) => src.metricas.find((m) => m.id === `${src.fonte}.${k}`);
    const pick: string[] = [];
    const want = (k: string) => { if (has(k) && !pick.includes(k)) pick.push(k); };
    // AI-03 — leituras com alvo (pelo título que o servidor deu ao resultado)
    if (/^Análise do produto/.test(src.titulo)) { want("produto"); want("disponivel"); want("conversao"); want("unidades_vendidas"); }
    if (/^Situação do pedido/.test(src.titulo)) { want("pedido"); want("situacao"); want("pagamento"); want("envio"); }
    if (/^Situação do orçamento/.test(src.titulo)) { want("orcamento"); want("situacao"); want("itens_sem_preco"); }
    if (/brut|estorn|sem contar|descont/.test(q)) { want("bruto_total"); want("bruto_site"); want("apos_estornos_site"); if (/sem contar|exclu|sem os/.test(q)) want("sem_pedidos_estornados_site"); want("bruto_ml"); }
    // AI-02
    if (/convers|funil/.test(q)) { want("conversao"); want("conversao_anterior"); want("etapa_que_mais_piorou"); }
    if (/procura|interesse/.test(q)) { want("produtos"); want("conversao_site"); }
    if (/margem/.test(q)) { want("variacao_margem"); want("maior_piora"); want("produtos_com_piora"); }
    if (/\bbusca|pesquis/.test(q)) { want("buscas"); want("taxa_sem_resultado"); want("termo_sem_resultado_mais_frequente"); }
    if (/insight|merece atencao|sinais/.test(q)) { want("total"); want("importantes"); }
    if (/saude|integrac|pronta para vender|pronto para vender|status da loja/.test(q)) { want("situacao_geral"); want("faltando"); want("provedor_ia"); }
    if (/pedido/.test(q)) { want("pedidos"); want("pedidos_pagos_site"); want("atrasados"); want("a_preparar"); }
    if (/mais vend|campe/.test(q)) { want("produto_1"); want("produtos_com_venda"); }
    if (/vend|fatur|quanto/.test(q) && !pick.length) want("faturamento");
    if (/manuten|orcament/.test(q)) { want("em_aberto"); want("aguardando_loja"); want("aguardando_cliente"); want("aceitos"); }
    if (!pick.length) pick.push(src.metricas[0].id.split(".")[1]);
    // rótulo com número (ex.: "1º: Placa P3.9") não vai ao texto — a resposta só cita número por referência
    const label = (k: string) => { const l = has(k)!.rotulo.toLowerCase(); return /\d/.test(l) ? "destaque" : l; };
    const parts = pick.slice(0, 4).map((k) => `${label(k)}: {${src.fonte}.${k}}`);
    const resposta = `${parts[0].charAt(0).toUpperCase()}${parts[0].slice(1)}${parts.length > 1 ? `; ${parts.slice(1).join("; ")}` : ""}.`;
    return { situacao: "respondida", resposta, avisos: [], faltou: [], fontes: [src.fonte] };
  }
}
