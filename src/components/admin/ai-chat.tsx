"use client";
import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Loader2, Send, Square, ExternalLink, Plus, Trash2, MessageSquare, X, Crosshair } from "lucide-react";
import { Button, Textarea, DataTable, THead, TH, TBody, TR, TD } from "./ui";
import { cn } from "./ui/cn";
import { ProposalCard, type ProposalViewProps } from "./ai-proposal-card";

/**
 * Infinity AI — chat SOMENTE LEITURA.
 *  - Sequência cronológica de perguntas e respostas; uma pergunta nova NÃO apaga as anteriores.
 *  - O histórico vem do SERVIDOR (7 dias); recarregar/reabrir não chama a IA. Uma pergunta em andamento ao recarregar é
 *    retomada com a MESMA chave (o servidor devolve a resposta guardada ou "em andamento").
 *  - Números aparecem com o que significam (indicador · período · canal) — vêm do servidor, nunca do texto do modelo.
 *  - Tudo é TEXTO (React escapa). Fontes e detalhes ficam num bloco expansível; limitações que mudam o número, à vista.
 *  - Bloco 1: um pedido de rascunho de produto, entrada de estoque ou promoção vira um CARTÃO DE PROPOSTA (prévia do
 *    servidor; nada é alterado; não há botão de executar) ou uma pergunta de esclarecimento.
 */
type Segment = { t: "text"; v: string } | { t: "ref"; source: string; key: string; value: string; label: string; period?: string; channel?: string };
type Metric = { key: string; label: string; value: string; period?: string; channel?: string };
type Result = { source: string; title: string; period: { label: string; comparison?: string } | null; metrics: Metric[]; table: { columns: string[]; rows: string[][]; total: number; shown: number } | null; notes: string[]; href: string | null };
type Rendered = { situacao: "respondida" | "parcial" | "dados_insuficientes"; resposta: Segment[]; avisos: Segment[][]; faltou: string[] };
/** AI-03: item da tela usado como alvo (resolvido pelo servidor). `id` só existe no chip ativo (vem da página). */
type ScreenCtx = { tipo: "produto" | "pedido" | "orcamento"; label: string; href: string };
type ActiveCtx = ScreenCtx & { id: string };
type Res =
  | { status: "answered"; requestId: string; conversationId?: string | null; question: string; answer: Rendered; results: Result[]; caveats: string[]; dataAsOf: string; context?: ScreenCtx | null }
  | { status: "proposal"; requestId: string; conversationId?: string | null; question: string; proposalId: string; proposal: ProposalViewProps | null }
  | { status: "clarify"; requestId: string; conversationId?: string | null; question: string; message: string; missing: string[]; kind?: "proposal" | "query"; context?: ScreenCtx | null }
  | { status: "refused" | "unavailable" | "error" | "busy" | "in_progress"; message: string; requestId?: string; conversationId?: string | null; reason?: string };
type Msg = { id: string; key?: string; question: string; askedLabel: string; result: Res | null };
type Conv = { id: string; title: string; lastMessageLabel: string };
type Pending = { requestKey: string; question: string; conversationId: string | null; context?: { tipo: ActiveCtx["tipo"]; id: string } | null };

const PENDING = "infinity-ai:pending";
const nowLabel = () => new Date().toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo", dateStyle: "short", timeStyle: "short" });
const safeHref = (h: string | null | undefined) => (h && /^\/admin(\/[\w\-/?=&.%]*)?$/.test(h) ? h : null);
function readPending(): Pending | null { try { const v = sessionStorage.getItem(PENDING); return v ? JSON.parse(v) : null; } catch { return null; } }
function writePending(v: Pending | null) { try { if (v) sessionStorage.setItem(PENDING, JSON.stringify(v)); else sessionStorage.removeItem(PENDING); } catch { /* sem storage */ } }
const CTX_NOUN: Record<ActiveCtx["tipo"], string> = { produto: "este produto", pedido: "este pedido", orcamento: "este orçamento" };
const pageUrl = (conv: string | null, ctx: ActiveCtx | null) => {
  const qs = [conv ? `c=${conv}` : "", ctx ? `ctx=${ctx.tipo}:${ctx.id}` : ""].filter(Boolean).join("&");
  return qs ? `/admin/ia?${qs}` : "/admin/ia";
};

export function AiChat({ examples, maxChars, conversations: initialConversations, conversation, retentionDays, proposalsOn = false, actionsOn = false, screen = null, initialQuestion = "" }: {
  examples: string[]; maxChars: number; retentionDays: number; proposalsOn?: boolean; actionsOn?: boolean; screen?: ActiveCtx | null;
  /** AI-09: pergunta sugerida por um alerta (só pré-preenche; nada é enviado sem o clique) */
  initialQuestion?: string;
  conversations: Conv[]; conversation: { id: string; title: string; messages: { id: string; question: string; askedLabel: string; result: Res }[] } | null;
}) {
  const router = useRouter();
  const [ctx, setCtx] = useState<ActiveCtx | null>(screen);
  const [convId, setConvId] = useState<string | null>(conversation?.id ?? null);
  const [conversations, setConversations] = useState<Conv[]>(initialConversations);
  const [messages, setMessages] = useState<Msg[]>(() => (conversation?.messages ?? []).map((m) => ({ id: m.id, question: m.question, askedLabel: m.askedLabel, result: m.result })));
  const [question, setQuestion] = useState(initialQuestion);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const ctrl = useRef<AbortController | null>(null);
  const keyRef = useRef<string | null>(null);
  const inFlight = useRef(false);
  const endRef = useRef<HTMLDivElement>(null);
  const focusInput = () => (document.getElementById("ia-pergunta") as HTMLTextAreaElement | null)?.focus();

  const patch = (key: string, m: Partial<Msg>) => setMessages((list) => list.map((x) => (x.key === key || (m.id && x.id === m.id) ? { ...x, ...m } : x)));

  async function send(requestKey: string, q: string, conversationId: string | null, context: Pending["context"], attempt = 0): Promise<Res> {
    const c = new AbortController(); ctrl.current = c;
    try {
      const r = await fetch("/admin/ia/consultar", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ question: q, requestKey, conversationId, context: context ?? null }), signal: c.signal, redirect: "manual" });
      if (r.type === "opaqueredirect" || r.status === 401) return { status: "error", message: "Sua sessão expirou. Entre novamente — sua pergunta continua no campo." };
      const body = (await r.json().catch(() => null)) as (Res & { error?: string }) | null;
      if (!r.ok || !body) return { status: "error", message: body?.error ?? "Não foi possível concluir a consulta agora." };
      if (body.status === "in_progress" && attempt < 20) { await new Promise((ok) => setTimeout(ok, 3000)); if (!c.signal.aborted) return send(requestKey, q, conversationId, context, attempt + 1); }
      return body;
    } catch (e) {
      return (e as Error).name === "AbortError" ? { status: "error", reason: "cancelled", message: "Consulta cancelada." } : { status: "error", message: "Sem conexão com o servidor. Tente de novo." };
    }
  }

  async function run(q: string, requestKey: string, resume = false) {
    if (inFlight.current) return;                       // trava contra clique duplo/Enter repetido
    inFlight.current = true; keyRef.current = requestKey; setBusy(true); setNotice(null);
    const pending = resume ? readPending() : null;
    const conversationId = resume ? pending?.conversationId ?? convId : convId;
    // a mesma pergunta retomada leva o MESMO contexto com que foi enviada (o servidor devolve a resposta guardada)
    const context = resume ? pending?.context ?? null : ctx ? { tipo: ctx.tipo, id: ctx.id } : null;
    if (!resume) setMessages((list) => [...list, { id: requestKey, key: requestKey, question: q, askedLabel: nowLabel(), result: null }]);
    else setMessages((list) => (list.some((m) => m.result?.status === "in_progress" || m.key === requestKey) ? list.map((m) => (m.result?.status === "in_progress" ? { ...m, key: requestKey } : m)) : [...list, { id: requestKey, key: requestKey, question: q, askedLabel: nowLabel(), result: null }]));
    writePending({ requestKey, question: q, conversationId, context });
    try {
      const res = await send(requestKey, q, conversationId, context);
      if (res.status !== "in_progress") writePending(null);
      patch(requestKey, { result: res, id: res.requestId ?? requestKey });
      if (res.conversationId && res.conversationId !== convId) {
        const id = res.conversationId; setConvId(id);
        setConversations((list) => (list.some((c) => c.id === id) ? list : [{ id, title: q.slice(0, 80), lastMessageLabel: nowLabel() }, ...list]));
        window.history.replaceState(null, "", pageUrl(id, ctx));
      }
      if (res.status !== "error" || res.reason === "cancelled") setQuestion((cur) => (cur.trim() === q ? "" : cur));
    } finally {
      inFlight.current = false; setBusy(false); ctrl.current = null;
      setTimeout(() => { endRef.current?.scrollIntoView({ block: "end" }); focusInput(); }, 0);
    }
  }

  useEffect(() => {                                     // retomada após recarregar: mesma chave → sem nova chamada à IA
    const p = readPending();
    if (p && (p.conversationId ?? null) === (conversation?.id ?? null)) void run(p.question, p.requestKey, true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function submit() { const q = question.trim(); if (!q || busy) return; void run(q, crypto.randomUUID()); }
  /** AI-03: tirar o contexto vale para as PRÓXIMAS perguntas; respostas anteriores continuam dizendo sobre o que foram. */
  function dropContext() {
    setCtx(null);
    window.history.replaceState(null, "", pageUrl(convId, null));
    setTimeout(focusInput, 0);
  }
  async function cancel() {
    const k = keyRef.current; ctrl.current?.abort(); writePending(null);
    if (k) await fetch("/admin/ia/cancelar", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ requestKey: k }) }).catch(() => undefined);
  }
  async function remove() {
    if (!convId || busy) return;
    if (!window.confirm("Excluir esta conversa? As perguntas e respostas serão apagadas. O consumo de IA já registrado continua contando.")) return;
    const r = await fetch("/admin/ia/conversas/excluir", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ conversationId: convId }) }).catch(() => null);
    if (r?.ok) { writePending(null); router.push("/admin/ia"); router.refresh(); } else setNotice("Não foi possível excluir a conversa agora.");
  }

  return (<div className="grid gap-4 lg:grid-cols-[16rem_minmax(0,1fr)]">
    <nav aria-label="Conversas" className="min-w-0 rounded-xl border border-ad-line bg-ad-raised p-3 lg:self-start">
      <Link href="/admin/ia" className="mb-3 flex min-h-11 items-center justify-center gap-2 rounded-lg border border-ad-line-strong text-sm font-medium hover:bg-ad-subtle sm:min-h-9"><Plus aria-hidden="true" className="h-4 w-4" />Nova conversa</Link>
      {conversations.length === 0 ? <p className="text-xs text-ad-muted">Nenhuma conversa nos últimos {retentionDays} dias.</p> : (
        <ul className="grid max-h-56 gap-1 overflow-y-auto overflow-x-hidden lg:max-h-[28rem]">
          {conversations.map((c) => <li key={c.id} className="min-w-0"><Link href={`/admin/ia?c=${c.id}`} aria-current={c.id === convId ? "page" : undefined}
            className={cn("flex min-h-11 min-w-0 flex-col justify-center rounded-lg px-2 py-1 text-sm hover:bg-ad-subtle sm:min-h-9", c.id === convId && "bg-ad-subtle font-medium")}>
            <span className="truncate">{c.title}</span><span className="text-[11px] text-ad-muted">{c.lastMessageLabel}</span></Link></li>)}
        </ul>)}
      <p className="mt-3 text-[11px] leading-snug text-ad-muted">O histórico fica guardado por {retentionDays} dias a partir de cada pergunta e é apagado automaticamente.</p>
    </nav>

    <section aria-label="Conversa com o Infinity AI" className="flex min-w-0 flex-col rounded-xl border border-ad-line bg-ad-raised">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-ad-line px-4 py-2">
        <h2 className="flex min-w-0 items-center gap-2 text-sm font-semibold"><MessageSquare aria-hidden="true" className="h-4 w-4 shrink-0 text-ad-muted" /><span className="truncate">{conversation?.title ?? (messages[0]?.question ?? "Nova conversa")}</span></h2>
        {convId && <Button type="button" size="sm" variant="secondary" onClick={remove} disabled={busy} className="min-h-11 sm:min-h-8"><Trash2 aria-hidden="true" className="h-4 w-4" />Excluir conversa</Button>}
      </div>
      <ol aria-label="Mensagens" aria-live="polite" className="grid min-w-0 gap-4 px-4 py-4">
        {messages.length === 0 && <li className="text-sm text-ad-muted">
          {ctx && <p className="mb-2">Você abriu o assistente a partir de <b>{ctx.label}</b>. Perguntas sobre {CTX_NOUN[ctx.tipo]} usam esse item como alvo, e cada resposta mostra sobre o que foi.</p>}
          <p className="mb-2">Pergunte sobre vendas, estoque, pedidos, orçamentos ou manutenção. {proposalsOn && actionsOn
            ? <>O assistente <b>consulta, analisa e prepara propostas</b>. Nada muda até você conferir a prévia e clicar em <b>“Confirmar e executar”</b> no cartão — escrever “sim” no chat não executa nada.</>
            : proposalsOn
            ? <>O assistente <b>consulta, analisa e prepara propostas</b> de rascunho de produto, texto do produto, preço no site, entrada de estoque, promoção, situação do pedido e etapa do orçamento —<b>a execução pelo assistente não está disponível</b>: nada é alterado.</>
            : <>Esta versão <b>apenas consulta e analisa</b> — não altera nada.</>}</p>
          <ul className="flex flex-wrap gap-2" aria-label="Perguntas de exemplo">{examples.map((x) => <li key={x}><button type="button" disabled={busy} onClick={() => { setQuestion(x); focusInput(); }}
            className="min-h-11 rounded-full border border-ad-line px-3 text-left text-sm text-ad-ink-2 hover:border-ad-line-strong hover:text-ad-ink disabled:opacity-60 sm:min-h-9">{x}</button></li>)}</ul></li>}
        {messages.map((m) => <li key={m.id} className="grid min-w-0 gap-2">
          <div className="ml-auto min-w-0 max-w-[85%] rounded-2xl rounded-br-sm bg-ad-subtle px-3 py-2 text-sm">
            <p className="sr-only">Você perguntou:</p><p className="whitespace-pre-line break-words">{m.question}</p>
            <p className="mt-1 text-right text-[11px] text-ad-muted">{m.askedLabel}</p></div>
          <Answer m={m} busy={busy} onCancel={cancel} />
        </li>)}
      </ol>
      <div ref={endRef} />
      <form onSubmit={(e) => { e.preventDefault(); submit(); }} className="mt-auto grid gap-2 border-t border-ad-line p-3">
        {ctx && <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 rounded-lg border border-ad-info/40 bg-ad-info-bg px-2 py-1 text-xs" aria-label="Contexto da tela">
          <span className="text-ad-muted">Contexto da tela:</span>
          <Link href={ctx.href} className="min-w-0 break-words font-medium underline underline-offset-2">{ctx.label}</Link>
          <button type="button" onClick={dropContext} disabled={busy} aria-label={`Remover o contexto: ${ctx.label}`}
            className="ml-auto inline-flex min-h-11 items-center gap-1 rounded-md px-2 text-ad-ink-2 hover:bg-ad-subtle disabled:opacity-60 sm:min-h-8"><X aria-hidden="true" className="h-3.5 w-3.5" />Remover</button>
        </div>}
        <label htmlFor="ia-pergunta" className="sr-only">Sua pergunta</label>
        <Textarea id="ia-pergunta" name="question" rows={2} maxLength={maxChars} value={question} disabled={busy}
          onChange={(e) => setQuestion(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); submit(); } }}
          aria-describedby="ia-ajuda" placeholder="Pergunte sobre a loja… (Enter envia, Shift+Enter quebra linha)" />
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p id="ia-ajuda" className="text-[11px] text-ad-muted">{question.length}/{maxChars} · Não inclua CPF, e-mail, telefone ou outros dados pessoais.</p>
          <Button type="submit" size="sm" disabled={busy || !question.trim()} className="min-h-11 sm:min-h-9">
            {busy ? <Loader2 aria-hidden="true" className="h-4 w-4 animate-spin" /> : <Send aria-hidden="true" className="h-4 w-4" />}{busy ? "Consultando…" : "Perguntar"}</Button>
        </div>
        {notice && <p role="alert" className="text-sm text-ad-danger">{notice}</p>}
      </form>
    </section>
  </div>);
}

function Ref({ s, said, prev }: { s: Extract<Segment, { t: "ref" }>; said: string; prev: { period?: string; channel?: string } | null }) {
  if (s.key === "periodo" || s.key === "canal") return <span className="font-medium">{s.value}</span>;
  const norm = (x: string) => x.toLowerCase().replace(/\s+/g, " ");
  const label = norm(said).includes(norm(s.label)) ? null : s.label;                // rótulo já escrito no texto: não repete
  const scope = prev && prev.period === s.period && prev.channel === s.channel ? [] : [s.period, s.channel];
  const meta = [label, ...scope].filter(Boolean).join(" · ");
  // número curto não quebra ("R$ 1.234,56"); texto longo (nome de produto, situação) quebra para não vazar no celular
  const valueCls = s.value.length <= 24 ? "whitespace-nowrap tabular-nums" : "break-words";
  if (!meta) return <b className={valueCls}>{s.value}</b>;
  return <span><b className={valueCls}>{s.value}</b> <span className="break-words text-xs font-normal text-ad-muted">({meta})</span></span>;
}
function Text({ segs }: { segs: Segment[] }) {
  let said = ""; let prev: { period?: string; channel?: string } | null = null;
  return <>{segs.map((s, i) => {
    if (s.t === "text") { said += s.v; return <span key={i}>{s.v}</span>; }
    const el = <Ref key={i} s={s} said={said.slice(-120)} prev={prev} />;
    if (s.key !== "periodo" && s.key !== "canal") { prev = { period: s.period, channel: s.channel }; said = ""; }
    return el;
  })}</>;
}

/** AI-03: o item da tela que estava ativo nesta pergunta — o alvo efetivo de cada leitura aparece nas limitações. */
function About({ ctx }: { ctx?: ScreenCtx | null }) {
  if (!ctx) return null;
  const href = safeHref(ctx.href);
  return <p className="mb-1 flex min-w-0 flex-wrap items-center gap-1 text-xs text-ad-muted"><Crosshair aria-hidden="true" className="h-3.5 w-3.5 shrink-0" />
    <span>Contexto da tela nesta pergunta:</span>{href ? <Link href={href} className="min-w-0 break-words underline underline-offset-2">{ctx.label}</Link> : <span className="break-words">{ctx.label}</span>}</p>;
}

function Answer({ m, busy, onCancel }: { m: Msg; busy: boolean; onCancel: () => void }) {
  const r = m.result;
  const box = "min-w-0 max-w-[95%] break-words rounded-2xl rounded-bl-sm border border-ad-line px-3 py-2 text-sm";
  if (!r || r.status === "in_progress") return <div className={box}><p className="sr-only">Infinity AI:</p>
    <p className="flex items-center gap-2 text-ad-muted"><Loader2 aria-hidden="true" className="h-4 w-4 animate-spin" />Consultando os dados…</p>
    {busy && <Button type="button" size="sm" variant="secondary" onClick={onCancel} className="mt-2 min-h-11 sm:min-h-8"><Square aria-hidden="true" className="h-4 w-4" />Cancelar</Button>}</div>;
  if (r.status === "proposal") return r.proposal ? <div className="min-w-0 max-w-[95%]"><p className="sr-only">Infinity AI preparou uma proposta:</p><ProposalCard initial={r.proposal} /></div>
    : <div className={box}><p className="sr-only">Infinity AI:</p><p>Esta proposta não existe mais (o prazo de guarda terminou).</p></div>;
  if (r.status === "clarify") return <div className={cn(box, "border-ad-info/40")}><p className="sr-only">Infinity AI pergunta:</p>
    <About ctx={r.context} />
    <p className="font-medium">{r.kind === "query" ? "Preciso de mais informações." : "Preciso de mais informações — nenhuma proposta foi preparada ainda."}</p><p className="mt-1">{r.message}</p>
    <p className="mt-1 text-xs text-ad-muted">Responda nesta conversa com o que falta.</p></div>;
  if (r.status !== "answered") return <div className={cn(box, r.status === "error" && r.reason !== "cancelled" ? "border-ad-danger/40" : "border-ad-warning/40")}><p className="sr-only">Infinity AI:</p><p>{r.message}</p></div>;
  const a = r.answer;
  return <div className={box}><p className="sr-only">Infinity AI respondeu:</p>
    <About ctx={r.context} />
    <p className="leading-relaxed"><Text segs={a.resposta} /></p>
    {a.faltou.length > 0 && <ul className="mt-2 list-disc pl-5 text-ad-ink-2">{a.faltou.map((x, i) => <li key={i}>Sem dados para: {x}</li>)}</ul>}
    {(r.caveats.length > 0 || a.avisos.length > 0) && <ul className="mt-2 grid gap-1 rounded-lg bg-ad-warning-bg px-3 py-2 text-xs text-ad-ink-2" aria-label="Limitações">
      {r.caveats.map((c, i) => <li key={`c${i}`}>{c}</li>)}{a.avisos.map((s, i) => <li key={`a${i}`}><Text segs={s} /></li>)}</ul>}
    <details className="mt-2 text-xs">
      <summary className="inline-flex min-h-11 cursor-pointer items-center text-ad-muted underline-offset-2 hover:underline sm:min-h-0">Fontes e detalhes</summary>
      <div className="mt-2 grid gap-3">
        <p className="text-ad-muted">Dados consultados em {new Date(r.dataAsOf).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo", dateStyle: "short", timeStyle: "short" })} (horário de São Paulo). Esta resposta não é atualizada sozinha: pergunte de novo para dados atuais.</p>
        {r.results.map((x) => <section key={x.source} aria-label={`${x.source} ${x.title}`} className="rounded-lg border border-ad-line p-2">
          <div className="flex flex-wrap items-baseline justify-between gap-2"><p className="font-semibold"><span className="mr-1 text-ad-muted">{x.source}</span>{x.title}</p>
            {safeHref(x.href) && <Link href={safeHref(x.href)!} className="inline-flex min-h-11 items-center gap-1 underline sm:min-h-0">Abrir no painel<ExternalLink aria-hidden="true" className="h-3 w-3" /></Link>}</div>
          {x.period && <p className="text-ad-muted">Período: {x.period.label}{x.period.comparison ? ` · comparação: ${x.period.comparison}` : ""}</p>}
          <dl className="mt-1 grid gap-x-4 gap-y-0.5 sm:grid-cols-2">{x.metrics.map((mm) => <div key={mm.key} className="flex justify-between gap-2"><dt className="text-ad-muted">{mm.label}</dt><dd className="text-right font-medium tabular-nums">{mm.value}</dd></div>)}</dl>
          {x.table && x.table.rows.length > 0 && <div className="mt-2"><DataTable caption={`${x.title}: ${x.table.shown} de ${x.table.total}`}>
            <THead>{x.table.columns.map((c) => <TH key={c}>{c}</TH>)}</THead>
            <TBody>{x.table.rows.map((row, i) => <TR key={i}>{row.map((cell, j) => <TD key={j} label={x.table!.columns[j]}>{cell}</TD>)}</TR>)}</TBody></DataTable></div>}
          {x.notes.length > 0 && <ul className="mt-1 list-disc pl-4 text-ad-muted">{x.notes.map((n, i) => <li key={i}>{n}</li>)}</ul>}
        </section>)}
      </div>
    </details>
  </div>;
}
