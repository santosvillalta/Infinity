import { currentUser } from "@/lib/auth";
import { env } from "@config/env";
import { AI_CHAT } from "@config/ai";
import { hasPermission, requirePermission } from "@/modules/auth/rbac";
import { getSetting } from "@/modules/settings/settings.service";
import { getAiProvider } from "@/modules/ai/provider";
import { aiUsageSnapshot } from "@/modules/ai/budget";
import { toolsFor } from "@/modules/ai/agent/read-tools";
import { PageHeader, Feedback, Card, Button } from "@/components/admin/ui";
import { PageFeedback } from "@/components/admin/page-feedback";
import { AiChat } from "@/components/admin/ai-chat";
import { toggleAiChatAction } from "./actions";

export const dynamic = "force-dynamic";
export const metadata = { title: "Infinity AI" };

/** Exemplos mostrados só quando o usuário tem a permissão do dado correspondente. */
const EXAMPLES: { q: string; tool: string }[] = [
  { q: "Como foram as vendas nesta semana?", tool: "vendas_periodo" },
  { q: "Como o mês atual se compara ao anterior?", tool: "vendas_periodo" },
  { q: "Quais produtos estão perto de acabar?", tool: "estoque_baixo" },
  { q: "Quais pedidos precisam de atenção?", tool: "pedidos_que_precisam_de_atencao" },
  { q: "Quais orçamentos aguardam uma ação?", tool: "orcamentos_aguardando" },
  { q: "Como está a fila de manutenção?", tool: "fila_de_manutencao" },
  { q: "Quais produtos tiveram mais vendas no mês?", tool: "produtos_mais_vendidos" },
  { q: "Onde temos dados insuficientes para avaliar margem?", tool: "lacunas_de_custo" },
  { q: "Existe relação entre ruptura de estoque e vendas?", tool: "ruptura_x_vendas" },
  { q: "Quais exceções financeiras precisam de atenção?", tool: "excecoes_financeiras" },
];

export default async function InfinityAiPage({ searchParams }: { searchParams: Promise<{ msg?: string; erro?: string; ok?: string; aviso?: string }> }) {
  const user = (await currentUser())!;
  requirePermission(user, "ai.query");
  const sp = await searchParams;
  const switchOn = (await getSetting<unknown>("ai.chat.enabled", false)) === true;
  const enabled = env.AI_CHAT_ENABLED && switchOn;
  const configured = !!getAiProvider();
  const tools = new Set(toolsFor(user).map((t) => t.name));
  const examples = EXAMPLES.filter((e) => tools.has(e.tool)).map((e) => e.q);
  const usage = await aiUsageSnapshot(user.id).catch(() => null);
  const canSwitch = hasPermission(user, "settings.write");

  return (<div>
    <PageHeader title="Infinity AI" description="Pergunte sobre a loja em linguagem natural. As respostas usam dados reais do painel, dentro das suas permissões." />
    <PageFeedback sp={sp} />
    <Feedback kind="info" className="mb-4"><b>Esta versão apenas consulta e analisa.</b> Ela não altera produtos, preços, estoque, pedidos, orçamentos ou pagamentos — e não executa nada mesmo que a pergunta peça ou “confirme”.</Feedback>
    {!env.AI_CHAT_ENABLED && <Feedback kind="warning">A consulta por IA está desligada neste ambiente (flag de implantação).</Feedback>}
    {env.AI_CHAT_ENABLED && !switchOn && <Feedback kind="warning">A consulta por IA está pausada pela administração.</Feedback>}
    {enabled && !configured && <Feedback kind="warning"><b>IA não configurada.</b> Nenhum provedor de IA está configurado no servidor. Os relatórios do painel continuam disponíveis.</Feedback>}
    {enabled && configured && examples.length === 0 && <Feedback kind="warning">Seu acesso não inclui nenhum dado que a consulta por IA possa ler. Peça a um administrador as permissões dos dados (vendas, estoque, pedidos, orçamentos…).</Feedback>}

    {enabled && configured && examples.length > 0 && <AiChat examples={examples} maxChars={AI_CHAT.maxQuestionChars} />}

    <div className="mt-6 grid gap-3 md:grid-cols-2">
      <Card className="p-4 text-sm">
        <h2 className="mb-1 font-semibold">Uso e limites</h2>
        {usage ? (<ul className="space-y-0.5 text-ad-ink-2">
          <li>Suas chamadas de IA hoje: <b className="tabular-nums">{usage.mine}</b> de {usage.limits.perUser}</li>
          <li>Chamadas da loja hoje: <b className="tabular-nums">{usage.total}</b> de {usage.limits.total} · no mês: <span className="tabular-nums">{usage.month}</span> de {usage.limits.month}</li>
          <li>Suas perguntas na última hora: <b className="tabular-nums">{usage.questionsLastHour}</b> de {AI_CHAT.maxQuestionsPerUserPerHour}</li>
        </ul>) : <p className="text-ad-muted">Uso indisponível no momento.</p>}
        <p className="mt-2 text-xs text-ad-muted">Cada pergunta usa até {AI_CHAT.maxProviderCallsPerQuestion} chamadas (planejar e responder). O limite é compartilhado com a análise de insights. Custo em reais não é exibido: o provedor não informa preço por chamada aqui.</p>
      </Card>
      {canSwitch && <Card className="p-4 text-sm">
        <h2 className="mb-1 font-semibold">Interruptor operacional</h2>
        <p className="mb-3 text-ad-ink-2">{switchOn ? "Consultas habilitadas para quem tem acesso." : "Consultas pausadas para toda a equipe."} Vale na hora, sem novo deploy.</p>
        <form action={toggleAiChatAction}><input type="hidden" name="enable" value={switchOn ? "0" : "1"} />
          <Button type="submit" size="sm" variant={switchOn ? "secondary" : "primary"}>{switchOn ? "Pausar consultas por IA" : "Reativar consultas por IA"}</Button></form>
      </Card>}
    </div>
  </div>);
}
