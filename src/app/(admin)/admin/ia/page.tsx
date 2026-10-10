import { requireCurrentUser } from "@/lib/auth";
import { env } from "@config/env";
import { AI_CHAT } from "@config/ai";
import { NotFoundError } from "@/lib/errors";
import { hasPermission, requirePermission } from "@/modules/auth/rbac";
import { getSetting } from "@/modules/settings/settings.service";
import { getAiProvider } from "@/modules/ai/provider";
import { aiUsageSnapshot } from "@/modules/ai/budget";
import { toolsFor } from "@/modules/ai/agent/read-tools";
import { getConversation, listConversations, type ChatMessage } from "@/modules/ai/agent/chat.service";
import { proposalToolsFor } from "@/modules/ai/agent/proposal-tools";
import { proposalsEnabled } from "@/modules/ai/agent/proposals.service";
import { fmtDateTime } from "@/modules/ai/agent/periods";
import { parseContextParam, publicContext, resolveScreenContext, type ScreenType } from "@/modules/ai/agent/screen-context";
import { PageHeader, Feedback, Card, Button } from "@/components/admin/ui";
import { PageFeedback } from "@/components/admin/page-feedback";
import { AiChat } from "@/components/admin/ai-chat";
import { toggleAiActionPausedAction, toggleAiActionsAction, toggleAiChatAction, toggleAiProposalsAction } from "./actions";
import { ACTION_POLICY, actionsState, canExecuteTool } from "@/modules/ai/actions/policy";
import { getProposalTool } from "@/modules/ai/agent/proposal-tools";
import { proactiveAlerts } from "@/modules/ai/proactive/alerts";
import { normalizeQuestion } from "@/modules/ai/agent/privacy";
import { AiAlerts } from "@/components/admin/ai-alerts";
import { executionStats } from "@/modules/ai/actions/stats";
import { STATUS_LABEL as PROPOSAL_STATUS_LABEL } from "@/modules/ai/agent/proposals.service";

export const dynamic = "force-dynamic";
export const metadata = { title: "Infinity AI" };

/** Exemplos mostrados só quando o usuário tem a permissão do dado correspondente. */
const EXAMPLES: { q: string; tool: string }[] = [
  { q: "Quanto vendi no mês passado?", tool: "vendas_periodo" },
  { q: "No mês passado quanto faturei bruto e quanto ficou sem contar os pedidos estornados?", tool: "faturamento_bruto_e_estornos" },
  { q: "Como foram as vendas nesta semana?", tool: "vendas_periodo" },
  { q: "Quais pedidos precisam de atenção?", tool: "pedidos_que_precisam_de_atencao" },
  { q: "Como está a fila de manutenção?", tool: "fila_de_manutencao" },
  { q: "Quais produtos estão perto de acabar?", tool: "estoque_baixo" },
  { q: "Por que a conversão do site mudou nos últimos 30 dias?", tool: "funil_de_conversao" },
  { q: "Quais produtos têm boa procura e pouca venda?", tool: "procura_sem_venda" },
  { q: "Onde a margem piorou no mês passado?", tool: "variacao_de_margem" },
];
/** AI-03: sugestões quando há um item da tela como contexto (só com a ferramenta correspondente liberada). */
const CONTEXT_EXAMPLES: Record<ScreenType, { q: string; tool: string }[]> = {
  produto: [{ q: "Analise este produto.", tool: "analise_produto" }, { q: "Analise este produto nos últimos 7 dias.", tool: "analise_produto" }],
  pedido: [{ q: "Como está este pedido?", tool: "situacao_pedido" }],
  orcamento: [{ q: "Como está este orçamento?", tool: "situacao_orcamento" }],
};

/**
 * Infinity AI — chat SOMENTE LEITURA com histórico de 7 dias. Tudo o que esta página mostra vem do BANCO (nenhuma
 * chamada à IA ao abrir/recarregar); datas são formatadas no servidor e passadas como texto (sem divergência de hidratação).
 */
export default async function InfinityAiPage({ searchParams }: { searchParams: Promise<{ c?: string; ctx?: string; q?: string; msg?: string; erro?: string; ok?: string; aviso?: string }> }) {
  const user = await requireCurrentUser();
  requirePermission(user, "ai.query");
  const sp = await searchParams;
  const switchOn = (await getSetting<unknown>("ai.chat.enabled", false)) === true;
  const proposalsSwitchOn = (await getSetting<unknown>("ai.proposals.enabled", false)) === true;
  // AI-05: interruptor da execução e ações pausadas (a tela só mostra; quem decide é o servidor a cada confirmação)
  const actionsSwitchOn = (await getSetting<unknown>("ai.actions.enabled", false)) === true;
  const actions = await actionsState();
  const executableTools = Object.entries(ACTION_POLICY).filter(([, p]) => p.executable).map(([name, p]) => ({ name, risk: p.risk, label: getProposalTool(name)?.label ?? name }));
  // AI-10: observabilidade das execuções (só para quem opera a loja)
  const stats = hasPermission(user, "settings.write") && env.AI_PROPOSALS_ENABLED ? await executionStats(user).catch(() => null) : null;
  const enabled = env.AI_CHAT_ENABLED && switchOn;
  const provider = getAiProvider();
  const tools = new Set(toolsFor(user).map((t) => t.name));
  // AI-03: item da tela (`?ctx=produto:<id>`) relido no servidor com a permissão do usuário; inválido/sem acesso ⇒ ignorado com aviso
  const ctxIn = parseContextParam(sp.ctx);
  const screenRaw = ctxIn ? await resolveScreenContext(user, ctxIn) : null;
  const screen = screenRaw ? { ...publicContext(screenRaw)!, id: screenRaw.id } : null;
  const ctxIgnored = !!sp.ctx && !screen;
  const examples = (screen ? CONTEXT_EXAMPLES[screen.tipo] : EXAMPLES).filter((e) => tools.has(e.tool)).map((e) => e.q);
  // AI-09: alertas proativos (determinísticos, sem IA) e pergunta sugerida vinda de um alerta (`?q=`; só pré-preenche)
  const alerts = enabled && !sp.c && !screen ? await proactiveAlerts(user).catch(() => []) : [];
  const suggested = typeof sp.q === "string" ? normalizeQuestion(sp.q).slice(0, AI_CHAT.maxQuestionChars) : "";
  // Bloco 1: preparar propostas (prévia; sem execução) — flag + interruptor + permissão do domínio
  const proposalsOn = (await proposalsEnabled()) && proposalToolsFor(user).length > 0;
  const usage = await aiUsageSnapshot(user.id).catch(() => null);
  const canSwitch = hasPermission(user, "settings.write");
  const conversations = await listConversations(user);
  let current: { id: string; title: string; messages: (ChatMessage & { askedLabel: string })[] } | null = null; let missing = false;
  if (sp.c) {
    try { const c = await getConversation(user, sp.c); current = { ...c, messages: c.messages.map((m) => ({ ...m, askedLabel: fmtDateTime(new Date(m.askedAt)) })) }; }
    catch (e) { if (!(e instanceof NotFoundError)) throw e; missing = true; }
  }

  return (<div>
    <PageHeader title="Infinity AI" description="Pergunte sobre a loja. As respostas usam dados reais do painel, dentro das suas permissões." />
    <PageFeedback sp={sp} />
    {provider?.id === "fixture" && <p role="note" className="mb-3 rounded-lg border border-dashed border-ad-line-strong px-3 py-2 text-xs text-ad-muted">
      <b>Modo de teste:</b> as respostas vêm de um simulador determinístico que reconhece só perguntas conhecidas — não do modelo de IA real. Os números são reais (calculados pelo servidor).</p>}
    {!env.AI_CHAT_ENABLED && <Feedback kind="warning">A consulta por IA está desligada neste ambiente (flag de implantação).</Feedback>}
    {env.AI_CHAT_ENABLED && !switchOn && <Feedback kind="warning">A consulta por IA está pausada pela administração.</Feedback>}
    {enabled && !provider && <Feedback kind="warning"><b>IA não configurada.</b> Nenhum provedor de IA está configurado no servidor. Os relatórios do painel continuam disponíveis.</Feedback>}
    {enabled && provider && examples.length === 0 && !proposalsOn && <Feedback kind="warning">Seu acesso não inclui nenhum dado que a consulta por IA possa ler. Peça a um administrador as permissões dos dados (vendas, estoque, pedidos, orçamentos…).</Feedback>}
    {missing && <Feedback kind="warning">Essa conversa não existe mais (foi excluída ou passou de {AI_CHAT.resultTtlHours / 24} dias).</Feedback>}
    {ctxIgnored && <Feedback kind="warning">O item da tela não pôde ser usado como contexto (não existe mais ou seu acesso não inclui esse tipo de dado). Pergunte informando o SKU ou o número.</Feedback>}

    {alerts.length > 0 && <AiAlerts alerts={alerts} />}
    {enabled && provider && (examples.length > 0 || proposalsOn || !!screen) && <AiChat key={`${current?.id ?? "nova"}:${screen?.id ?? ""}`} examples={examples} maxChars={AI_CHAT.maxQuestionChars} initialQuestion={suggested}
      conversations={conversations} conversation={current} retentionDays={AI_CHAT.resultTtlHours / 24} proposalsOn={proposalsOn} actionsOn={proposalsOn && actions.enabled && executableTools.some((t) => canExecuteTool(user, t.name))} screen={screen} />}

    <div className="mt-6 grid gap-3 md:grid-cols-2">
      <Card className="p-4 text-sm">
        <h2 className="mb-1 font-semibold">Uso e limites</h2>
        {usage ? (<ul className="space-y-0.5 text-ad-ink-2">
          <li>Suas chamadas de IA hoje: <b className="tabular-nums">{usage.mine}</b> de {usage.limits.perUser}</li>
          <li>Chamadas da loja hoje: <b className="tabular-nums">{usage.total}</b> de {usage.limits.total} · no mês: <span className="tabular-nums">{usage.month}</span> de {usage.limits.month}</li>
          <li>Suas perguntas na última hora: <b className="tabular-nums">{usage.questionsLastHour}</b> de {AI_CHAT.maxQuestionsPerUserPerHour}</li>
        </ul>) : <p className="text-ad-muted">Uso indisponível no momento.</p>}
        <p className="mt-2 text-xs text-ad-muted">Cada pergunta usa até {AI_CHAT.maxProviderCallsPerQuestion} chamadas. Abrir ou recarregar o histórico não consome nada. O limite é compartilhado com a análise de insights.</p>
      </Card>
      {canSwitch && <Card className="p-4 text-sm">
        <h2 className="mb-1 font-semibold">Interruptor operacional</h2>
        <p className="mb-3 text-ad-ink-2">{switchOn ? "Consultas habilitadas para quem tem acesso." : "Consultas pausadas para toda a equipe."} Vale na hora, sem novo deploy.</p>
        <form action={toggleAiChatAction}><input type="hidden" name="enable" value={switchOn ? "0" : "1"} />
          <Button type="submit" size="sm" variant={switchOn ? "secondary" : "primary"}>{switchOn ? "Pausar consultas por IA" : "Reativar consultas por IA"}</Button></form>
        {env.AI_PROPOSALS_ENABLED && <div className="mt-4 border-t border-ad-line pt-3">
          <p className="mb-3 text-ad-ink-2">Propostas (prévia): {proposalsSwitchOn ? "preparação habilitada." : "preparação pausada."}</p>
          <form action={toggleAiProposalsAction}><input type="hidden" name="enable" value={proposalsSwitchOn ? "0" : "1"} />
            <Button type="submit" size="sm" variant="secondary">{proposalsSwitchOn ? "Pausar preparação de propostas" : "Reativar preparação de propostas"}</Button></form></div>}
        {env.AI_PROPOSALS_ENABLED && env.AI_ACTIONS_ENABLED && <div className="mt-4 border-t border-ad-line pt-3">
          <p className="mb-3 text-ad-ink-2">Execução de propostas confirmadas: {actionsSwitchOn ? "habilitada (sempre com confirmação por botão)." : "pausada."} Desligar não desfaz nada já executado.</p>
          <form action={toggleAiActionsAction}><input type="hidden" name="enable" value={actionsSwitchOn ? "0" : "1"} />
            <Button type="submit" size="sm" variant="secondary">{actionsSwitchOn ? "Pausar execução pelo assistente" : "Reativar execução pelo assistente"}</Button></form>
          <ul className="mt-3 grid gap-2" aria-label="Ações executáveis">{executableTools.map((t) => <li key={t.name} className="flex flex-wrap items-center justify-between gap-2">
            <span>{t.label} <span className="text-xs text-ad-muted">— risco {t.risk === "B" ? "baixo" : t.risk === "M" ? "médio" : "alto"}{actions.paused.has(t.name) ? " · pausada" : ""}</span></span>
            <form action={toggleAiActionPausedAction}><input type="hidden" name="tool" value={t.name} /><input type="hidden" name="pause" value={actions.paused.has(t.name) ? "0" : "1"} />
              <Button type="submit" size="sm" variant="secondary" className="min-h-11 sm:min-h-8">{actions.paused.has(t.name) ? "Reativar" : "Pausar"}</Button></form></li>)}</ul></div>}
      </Card>}
      {stats && <Card className="p-4 text-sm md:col-span-2">
        <h2 className="mb-1 font-semibold">Propostas e execuções — últimos {stats.windowDays} dias</h2>
        <p className="mb-2 text-xs text-ad-muted">Sem texto de conversa nem dado de cliente: só ação, situação e motivo. Evidência de execução não expira.</p>
        <dl className="grid gap-x-6 gap-y-1 sm:grid-cols-2 lg:grid-cols-4">
          {stats.byStatus.length === 0 ? <div className="text-ad-muted">Nenhuma proposta no período.</div> : stats.byStatus.map((s) => <div key={s.status} className="flex justify-between gap-2">
            <dt className="text-ad-muted">{PROPOSAL_STATUS_LABEL[s.status as keyof typeof PROPOSAL_STATUS_LABEL] ?? s.status}</dt><dd className="font-medium tabular-nums">{s.count}</dd></div>)}
        </dl>
        {(stats.stuckExecuting > 0 || stats.needsReview.length > 0) && <p role="status" className="mt-2 rounded-lg bg-ad-danger-bg px-3 py-2 text-ad-ink">
          {stats.needsReview.length > 0 && <>Precisam de revisão humana: <b>{stats.needsReview.length}</b>. </>}{stats.stuckExecuting > 0 && <>Em execução além do prazo (a reconciliação encerra): <b>{stats.stuckExecuting}</b>.</>}</p>}
        {stats.failures.length > 0 && <p className="mt-2 text-xs text-ad-ink-2">Falhas por motivo: {stats.failures.map((f) => `${f.code} (${f.count})`).join(" · ")}</p>}
        <p className="mt-2 text-xs text-ad-muted">Chamadas ao provedor no período: <span className="tabular-nums">{stats.usage.calls}</span> ({stats.usage.failed} sem sucesso){stats.usage.inputTokens + stats.usage.outputTokens > 0 ? ` · tokens: ${stats.usage.inputTokens} entrada / ${stats.usage.outputTokens} saída` : ""}. Executar não chama a IA.</p>
      </Card>}
    </div>
  </div>);
}
