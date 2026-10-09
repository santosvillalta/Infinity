"use client";
import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { Loader2, Send, Square, ExternalLink } from "lucide-react";
import { Button, Card, Feedback, Textarea, DataTable, THead, TH, TBody, TR, TD } from "./ui";

/**
 * Infinity AI R1 — interface da consulta (somente leitura).
 *  - Um `requestKey` por ENVIO; enquanto há consulta em andamento o botão fica travado (sem clique duplo).
 *  - Recarregar a página com consulta pendente reenvia a MESMA chave: o servidor devolve a resposta guardada ou
 *    "em andamento" — nunca chama a IA de novo (sessionStorage guarda só a chave e a pergunta, nesta aba).
 *  - Tudo é renderizado como TEXTO (React escapa); números/links exibidos vêm do SERVIDOR (resultados das ferramentas).
 *  - Datas formatadas só no cliente, depois da resposta (nada instável no HTML do servidor).
 */
type Metric = { key: string; label: string; value: string };
type Result = { source: string; title: string; period: { label: string; comparison?: string; note?: string } | null; metrics: Metric[]; table: { columns: string[]; rows: string[][]; total: number; shown: number } | null; notes: string[]; href: string | null };
type Answer = { situacao: "respondida" | "dados_insuficientes"; resumo: string; fatos: { texto: string; metricas: string[]; fontes: string[] }[]; hipoteses: string[]; recomendacoes: string[]; limitacoes: string[]; fontes: string[] };
type Res =
  | { status: "answered"; requestId: string; question: string; answer: Answer; results: Result[]; dataAsOf: string }
  | { status: "refused" | "unavailable" | "error" | "busy" | "in_progress"; message: string; requestId?: string };

const KEY = "infinity-ai:pending";
const fmt = (iso: string) => new Date(iso).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo", dateStyle: "short", timeStyle: "short" });
const safeHref = (h: string | null) => (h && /^\/admin(\/[\w\-/?=&.%]*)?$/.test(h) ? h : null);

function readPending(): { requestKey: string; question: string } | null {
  try { const v = sessionStorage.getItem(KEY); return v ? JSON.parse(v) : null; } catch { return null; }
}
function writePending(v: { requestKey: string; question: string } | null) {
  try { if (v) sessionStorage.setItem(KEY, JSON.stringify(v)); else sessionStorage.removeItem(KEY); } catch { /* sem storage: segue */ }
}

export function AiChat({ examples, maxChars }: { examples: string[]; maxChars: number }) {
  const [question, setQuestion] = useState("");
  const [busy, setBusy] = useState(false);
  const [res, setRes] = useState<Res | null>(null);
  const [asked, setAsked] = useState<string | null>(null);
  const ctrl = useRef<AbortController | null>(null);
  const keyRef = useRef<string | null>(null);
  const inFlight = useRef(false);
  const resultRef = useRef<HTMLDivElement>(null);

  async function send(requestKey: string, q: string, attempt = 0): Promise<void> {
    const c = new AbortController(); ctrl.current = c;
    try {
      const r = await fetch("/admin/ia/consultar", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ question: q, requestKey }), signal: c.signal, redirect: "manual" });
      if (r.type === "opaqueredirect" || r.status === 401) { setRes({ status: "error", message: "Sua sessão expirou. Entre novamente — sua pergunta continua aqui." }); return; }
      const body = (await r.json().catch(() => null)) as (Res & { error?: string }) | null;
      if (!r.ok || !body) { setRes({ status: "error", message: body?.error ?? "Não foi possível concluir a consulta agora." }); return; }
      if (body.status === "in_progress" && attempt < 20) { await new Promise((ok) => setTimeout(ok, 3000)); if (!c.signal.aborted) return send(requestKey, q, attempt + 1); return; }
      setRes(body);
      if (body.status !== "in_progress") writePending(null);
    } catch (e) {
      if ((e as Error).name === "AbortError") setRes({ status: "error", message: "Consulta cancelada." });
      else setRes({ status: "error", message: "Sem conexão com o servidor. Tente de novo." });
    }
  }

  async function run(q: string, requestKey: string) {
    if (inFlight.current) return;                     // trava contra clique duplo/Enter repetido
    inFlight.current = true; keyRef.current = requestKey;
    setBusy(true); setRes(null); setAsked(q);
    writePending({ requestKey, question: q });
    try { await send(requestKey, q); }
    finally { inFlight.current = false; setBusy(false); ctrl.current = null; setTimeout(() => resultRef.current?.focus(), 0); }
  }

  useEffect(() => {                                   // retomada após recarregar: mesma chave → sem nova chamada à IA
    const p = readPending();
    if (p) { setQuestion(p.question); void run(p.question, p.requestKey); }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function onSubmit(e: React.FormEvent) { e.preventDefault(); submit(); }
  function submit() {
    const q = question.trim();
    if (!q || busy) return;
    void run(q, crypto.randomUUID());
  }
  async function cancel() {
    const k = keyRef.current;
    ctrl.current?.abort();
    writePending(null);
    if (k) await fetch("/admin/ia/cancelar", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ requestKey: k }) }).catch(() => undefined);
  }

  return (<div className="grid gap-4">
    <Card className="p-4">
      <form onSubmit={onSubmit} className="grid gap-3" aria-describedby="ia-ajuda">
        <label htmlFor="ia-pergunta" className="text-sm font-medium">Sua pergunta</label>
        <Textarea id="ia-pergunta" name="question" rows={3} maxLength={maxChars} value={question} disabled={busy}
          onChange={(e) => setQuestion(e.target.value)}
          onKeyDown={(e) => { if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) { e.preventDefault(); submit(); } }}
          placeholder="Ex.: Como foram as vendas nesta semana?" />
        <p id="ia-ajuda" className="text-xs text-ad-muted">{question.length}/{maxChars} caracteres. Não inclua CPF, e-mail, telefone ou outros dados pessoais — perguntas com esses dados não são enviadas. Ctrl+Enter envia.</p>
        <div className="flex flex-wrap items-center gap-2">
          <Button type="submit" size="sm" disabled={busy || !question.trim()} className="min-h-11 sm:min-h-9">
            {busy ? <Loader2 aria-hidden="true" className="h-4 w-4 animate-spin" /> : <Send aria-hidden="true" className="h-4 w-4" />}{busy ? "Consultando…" : "Perguntar"}</Button>
          {busy && <Button type="button" size="sm" variant="secondary" onClick={cancel} className="min-h-11 sm:min-h-9"><Square aria-hidden="true" className="h-4 w-4" />Cancelar</Button>}
        </div>
      </form>
      {examples.length > 0 && <div className="mt-4">
        <p className="mb-2 text-xs font-medium text-ad-muted">Exemplos (de acordo com o seu acesso)</p>
        <ul className="flex flex-wrap gap-2" aria-label="Perguntas de exemplo">
          {examples.map((x) => <li key={x}><button type="button" disabled={busy} onClick={() => setQuestion(x)}
            className="min-h-11 rounded-full border border-ad-line px-3 text-left text-sm text-ad-ink-2 hover:border-ad-line-strong hover:text-ad-ink disabled:opacity-60 sm:min-h-9">{x}</button></li>)}
        </ul>
      </div>}
    </Card>

    <div ref={resultRef} tabIndex={-1} aria-live="polite" className="outline-none">
      {busy && <p className="flex items-center gap-2 text-sm text-ad-muted"><Loader2 aria-hidden="true" className="h-4 w-4 animate-spin" />Consultando os dados e preparando a análise…</p>}
      {!busy && res && res.status !== "answered" && <Feedback kind={res.status === "refused" || res.status === "unavailable" || res.status === "busy" ? "warning" : "error"}>{res.message}</Feedback>}
      {!busy && res?.status === "answered" && <AnswerView res={res} asked={asked ?? res.question} />}
    </div>
  </div>);
}

function AnswerView({ res, asked }: { res: Extract<Res, { status: "answered" }>; asked: string }) {
  const a = res.answer;
  return (<article className="grid gap-4" aria-label="Resposta do Infinity AI">
    <Card className="p-4">
      <p className="text-xs text-ad-muted">Pergunta: <span className="text-ad-ink-2">{asked}</span></p>
      <h2 className="mt-2 text-base font-semibold">{a.situacao === "dados_insuficientes" ? "Dados insuficientes" : "Resposta"}</h2>
      <p className="mt-1 whitespace-pre-line text-sm leading-relaxed">{a.resumo}</p>
      {a.fatos.length > 0 && <><h3 className="mt-4 text-sm font-semibold">Fatos observados</h3>
        <ul className="mt-1 list-disc space-y-1 pl-5 text-sm">{a.fatos.map((f, i) => <li key={i}>{f.texto} <span className="text-xs text-ad-muted">({f.fontes.join(", ")})</span></li>)}</ul></>}
      {a.hipoteses.length > 0 && <><h3 className="mt-4 text-sm font-semibold">Hipóteses (não comprovadas)</h3><ul className="mt-1 list-disc space-y-1 pl-5 text-sm">{a.hipoteses.map((x, i) => <li key={i}>{x}</li>)}</ul></>}
      {a.recomendacoes.length > 0 && <><h3 className="mt-4 text-sm font-semibold">O que conferir</h3><ul className="mt-1 list-disc space-y-1 pl-5 text-sm">{a.recomendacoes.map((x, i) => <li key={i}>{x}</li>)}</ul></>}
      {a.limitacoes.length > 0 && <><h3 className="mt-4 text-sm font-semibold">Limitações</h3><ul className="mt-1 list-disc space-y-1 pl-5 text-sm text-ad-ink-2">{a.limitacoes.map((x, i) => <li key={i}>{x}</li>)}</ul></>}
      <p className="mt-4 text-xs text-ad-muted">Dados consultados em {fmt(res.dataAsOf)} (horário de São Paulo). Texto gerado por IA a partir dos números abaixo — confira na tela de origem antes de decidir.</p>
    </Card>
    {res.results.map((r) => (<section key={r.source} aria-labelledby={`fonte-${r.source}`} className="rounded-xl border border-ad-line bg-ad-raised p-4">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h3 id={`fonte-${r.source}`} className="text-sm font-semibold"><span className="mr-1 text-ad-muted">{r.source}</span>{r.title}</h3>
        {safeHref(r.href) && <Link href={safeHref(r.href)!} className="inline-flex min-h-11 items-center gap-1 text-sm underline sm:min-h-0">Abrir no painel<ExternalLink aria-hidden="true" className="h-3.5 w-3.5" /></Link>}
      </div>
      {r.period && <p className="mt-1 text-xs text-ad-muted">Período: {r.period.label}{r.period.comparison ? ` · comparação: ${r.period.comparison}` : ""}</p>}
      <dl className="mt-3 grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
        {r.metrics.map((m) => <div key={m.key} className="rounded-lg bg-ad-subtle px-3 py-2"><dt className="text-xs text-ad-muted">{m.label}</dt><dd className="break-words text-sm font-semibold tabular-nums">{m.value}</dd></div>)}
      </dl>
      {r.table && r.table.rows.length > 0 && <div className="mt-3"><DataTable caption={`${r.title}: ${r.table.shown} de ${r.table.total}`}>
        <THead><TR>{r.table.columns.map((c) => <TH key={c}>{c}</TH>)}</TR></THead>
        <TBody>{r.table.rows.map((row, i) => <TR key={i}>{row.map((cell, j) => <TD key={j} label={r.table!.columns[j]}>{cell}</TD>)}</TR>)}</TBody>
      </DataTable>{r.table.total > r.table.shown && <p className="mt-1 text-xs text-ad-muted">Mostrando {r.table.shown} de {r.table.total}. A lista completa está na tela de origem.</p>}</div>}
      {r.notes.length > 0 && <ul className="mt-3 list-disc space-y-0.5 pl-5 text-xs text-ad-muted">{r.notes.map((n, i) => <li key={i}>{n}</li>)}</ul>}
    </section>))}
  </article>);
}
