"use client";
import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { Ban, CheckCircle2, ExternalLink, Info, Loader2, OctagonX, Play, RotateCcw, TriangleAlert, X } from "lucide-react";
import { Badge, Button, DataTable, THead, TH, TBody, TR, TD } from "./ui";
import { cn } from "./ui/cn";

/**
 * Infinity AI — cartão de PROPOSTA. Tudo o que o cartão mostra (números, datas, condições, bloqueios, efeito) vem pronto
 * do SERVIDOR (`ProposalView`). Estado nunca só por cor: sempre texto. Após cada ação, o foco vai para o título.
 * AI-05: quando a ação é executável e o usuário pode executá-la, aparece "Confirmar e executar" — o servidor reconfere
 * tudo (fingerprint da prévia exibida, permissões, dados atuais) e só então executa. Texto no chat nunca confirma.
 * Ciências exigidas pela prévia do domínio e a 2ª confirmação de ação irreversível são caixas de marcação explícitas.
 */
type Issue = { code: string; message: string };
type Preview = { action: string; summary: string; facts: { label: string; value: string }[]; table: { caption: string; columns: string[]; rows: string[][] } | null; missing: string[]; conditions: string[];
  link?: { label: string; href: string } | null };
const adminHref = (h: string | undefined) => (h && /^\/admin\/[\w\-/?=&.%]*$/.test(h) ? h : null);
type Status = "awaiting_confirmation" | "expired" | "cancelled" | "executing" | "succeeded" | "failed" | "needs_review";
type Execution = { executable: boolean; canExecute: boolean; requiredAcks: Issue[]; irreversible: boolean; undo: string | null; unavailable: string | null;
  effect: { summary: string; href: string | null } | null; error: string | null; executedLabel: string | null };
export type ProposalViewProps =
  | { id: string; visible: true; tool: string; status: Status; statusLabel: string; closeReason: string | null; preview: Preview;
      targets: { sku: string; label: string }[]; blockers: Issue[]; warnings: Issue[]; createdLabel: string; expiresAt: string; expiresLabel: string; fingerprint: string;
      canCancel: boolean; canReprepare: boolean; supersededBy: string | null; replacedFrom?: string | null; execution?: Execution }
  | { id: string; visible: false; reason: "permission" | "session"; message: string; canReprepare: boolean };

const STATUS_TEXT: Record<Status, string> = { awaiting_confirmation: "Aguardando sua confirmação", expired: "Expirada", cancelled: "Cancelada", executing: "Executando…",
  succeeded: "Executada", failed: "Falhou — nada foi alterado", needs_review: "Precisa de revisão" };
const reasonText = (r: string | null) => (r === "superseded" ? " (substituída por uma nova preparação)" : r === "user" ? " por você" : r === "revoked" ? " (sua autorização mudou durante o preparo)" : r === "changed" ? " (os dados mudaram desde a prévia)" : "");
const NO_EXEC: Execution = { executable: false, canExecute: false, requiredAcks: [], irreversible: false, undo: null, unavailable: null, effect: null, error: null, executedLabel: null };

async function post(path: string, body: unknown): Promise<{ ok: boolean; data: Record<string, unknown> | null }> {
  try {
    const r = await fetch(path, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body), redirect: "manual" });
    if (r.type === "opaqueredirect" || r.status === 401) return { ok: false, data: { error: "Sua sessão expirou. Entre novamente." } };
    return { ok: r.ok, data: (await r.json().catch(() => null)) as Record<string, unknown> | null };
  } catch { return { ok: false, data: { error: "Sem conexão com o servidor. Nada foi alterado. Tente de novo." } }; }
}

export function ProposalCard({ initial }: { initial: ProposalViewProps }) {
  const [view, setView] = useState<ProposalViewProps>(initial);
  const [pending, setPending] = useState<null | "cancel" | "reprepare" | "confirm">(null);
  const [notice, setNotice] = useState<{ kind: "ok" | "error" | "info"; text: string } | null>(null);
  const [expiredNow, setExpiredNow] = useState(false);
  const [acks, setAcks] = useState<string[]>([]);
  const [irreversibleAck, setIrreversibleAck] = useState(false);
  const titleRef = useRef<HTMLHeadingElement>(null);
  const titleId = `proposta-${view.id}`;

  // a validade é do SERVIDOR; aqui só atualizamos o texto quando o horário passa (as ações reconferem no servidor)
  useEffect(() => {
    if (!view.visible || view.status !== "awaiting_confirmation") { setExpiredNow(false); return; }
    const until = Date.parse(view.expiresAt);
    const tick = () => setExpiredNow(Date.now() >= until);
    tick(); const t = setInterval(tick, 15_000); return () => clearInterval(t);
  }, [view]);
  const focusTitle = () => setTimeout(() => titleRef.current?.focus(), 0);

  async function cancel() {
    if (pending || !view.visible) return;
    setPending("cancel"); setNotice(null);
    const r = await post("/admin/ia/propostas/cancelar", { proposalId: view.id });
    setPending(null);
    if (r.ok && r.data?.proposal) { setView(r.data.proposal as ProposalViewProps); setNotice({ kind: "info", text: "Proposta cancelada. Nada foi alterado." }); }
    else setNotice({ kind: "error", text: String(r.data?.error ?? "Não foi possível cancelar agora.") });
    focusTitle();
  }
  async function reprepare() {
    if (pending) return;
    setPending("reprepare"); setNotice(null);
    const r = await post("/admin/ia/propostas/repreparar", { proposalId: view.id, requestKey: crypto.randomUUID() });
    setPending(null);
    const d = r.data ?? {};
    if (r.ok && d.status === "proposal" && d.proposal) { setView({ ...(d.proposal as ProposalViewProps), replacedFrom: view.id } as ProposalViewProps); setAcks([]); setIrreversibleAck(false); setNotice({ kind: "ok", text: "Proposta preparada de novo com os dados atuais. Nada foi alterado." }); }
    else setNotice({ kind: d.status === "clarify" || d.status === "refused" ? "info" : "error", text: String(d.message ?? d.error ?? "Não foi possível preparar de novo agora.") });
    focusTitle();
  }
  async function confirm() {
    if (pending || !view.visible) return;
    setPending("confirm"); setNotice(null);
    const r = await post("/admin/ia/propostas/confirmar", { proposalId: view.id, fingerprint: view.fingerprint, acks, irreversibleAck });
    setPending(null);
    const d = r.data ?? {};
    if (d.proposal) setView(d.proposal as ProposalViewProps);
    const outcome = String(d.outcome ?? "");
    setNotice({ kind: outcome === "succeeded" ? "ok" : outcome === "failed" || !r.ok ? "error" : "info", text: String(d.message ?? d.error ?? "Não foi possível executar agora. Nada foi alterado.") });
    focusTitle();
  }

  const shell = "min-w-0 max-w-full rounded-2xl rounded-bl-sm border border-ad-info/40 bg-ad-raised px-3 py-3 text-sm";
  const live = <p aria-live="polite" className={cn("mt-2 text-sm", notice?.kind === "error" ? "text-ad-danger" : notice?.kind === "ok" ? "text-ad-success" : "text-ad-ink-2", !notice && "sr-only")}>{notice?.text ?? ""}</p>;
  if (!view.visible) return <section aria-labelledby={titleId} className={shell}>
    <h3 id={titleId} ref={titleRef} tabIndex={-1} className="font-semibold">Proposta — conteúdo oculto</h3>
    <p className="mt-1 text-ad-ink-2">{view.message}</p>
    {view.canReprepare && <Button type="button" size="sm" variant="secondary" onClick={reprepare} disabled={!!pending} className="mt-2 min-h-11 sm:min-h-8">
      {pending === "reprepare" ? <Loader2 aria-hidden="true" className="h-4 w-4 animate-spin" /> : <RotateCcw aria-hidden="true" className="h-4 w-4" />}Preparar novamente</Button>}
    {live}
  </section>;

  const ex = view.execution ?? NO_EXEC;
  const status: Status = view.status === "awaiting_confirmation" && expiredNow ? "expired" : view.status;
  const p = view.preview;
  const blocked = view.blockers.length > 0;
  const awaiting = status === "awaiting_confirmation";
  const canConfirm = awaiting && ex.canExecute;
  const acksOk = ex.requiredAcks.every((a) => acks.includes(a.code)) && (!ex.irreversible || irreversibleAck);
  const canCancel = view.canCancel && awaiting;
  const canReprepare = (view.canReprepare || status === "expired") && !view.supersededBy;
  const title = status === "succeeded" ? "Ação executada" : status === "executing" ? "Proposta em execução" : status === "failed" ? "Execução falhou — nada foi alterado"
    : status === "needs_review" ? "Proposta precisa de revisão" : awaiting && ex.executable ? "Proposta — ainda não executada" : "Proposta — nenhuma alteração realizada";
  const statusText = awaiting ? view.statusLabel : STATUS_TEXT[status];          // rótulo do servidor (indica quando a execução está indisponível)
  const tone = status === "succeeded" ? "success" : status === "failed" || status === "needs_review" ? "danger" : awaiting ? (blocked ? "warning" : "info") : "neutral";
  return <section aria-labelledby={titleId} className={cn(shell, status === "succeeded" && "border-ad-success/50", (status === "failed" || status === "needs_review") && "border-ad-danger/50")}>
    <div className="flex flex-wrap items-start justify-between gap-2">
      <h3 id={titleId} ref={titleRef} tabIndex={-1} className="min-w-0 font-semibold">{title}</h3>
      <Badge tone={tone}>{statusText}{status === "cancelled" ? reasonText(view.closeReason) : ""}{awaiting && blocked ? " · com bloqueios" : ""}</Badge>
    </div>

    {/* o que a execução significa — sempre em texto */}
    {awaiting && ex.executable && <p role="note" className="mt-2 flex items-start gap-2 rounded-lg border border-dashed border-ad-line-strong px-2 py-1.5 text-xs text-ad-ink-2">
      <Info aria-hidden="true" className="mt-0.5 h-3.5 w-3.5 shrink-0" /><span><b>Nada foi alterado ainda.</b> Ao confirmar, o servidor confere os dados de novo e executa exatamente esta prévia; se algo mudou, nada é feito. Escrever “sim” no chat não executa nada.</span></p>}
    {awaiting && !ex.executable && <p role="note" className="mt-2 flex items-start gap-2 rounded-lg border border-dashed border-ad-line-strong px-2 py-1.5 text-xs text-ad-ink-2">
      <Info aria-hidden="true" className="mt-0.5 h-3.5 w-3.5 shrink-0" /><span><b>{ex.unavailable ?? "A execução pelo assistente não está disponível."}</b> Esta prévia não alterou nada e não reserva preço nem estoque.</span></p>}
    {status === "succeeded" && ex.effect && <div role="status" className="mt-2 rounded-lg bg-ad-success-bg px-3 py-2 text-ad-ink">
      <p className="flex items-start gap-2 font-medium"><CheckCircle2 aria-hidden="true" className="mt-0.5 h-4 w-4 shrink-0 text-ad-success" /><span>{ex.effect.summary}</span></p>
      <p className="mt-1 text-xs text-ad-ink-2">Executada em {ex.executedLabel ?? "—"} (horário de Brasília), com a sua confirmação. {ex.effect.href && <Link href={ex.effect.href} className="inline-flex min-h-11 items-center gap-1 underline sm:min-h-0">Abrir no painel<ExternalLink aria-hidden="true" className="h-3 w-3" /></Link>}</p>
      {ex.undo && <p className="mt-1 text-xs text-ad-ink-2"><b>Como desfazer:</b> {ex.undo}</p>}</div>}
    {status === "executing" && <p role="status" className="mt-2 flex items-center gap-2 rounded-lg bg-ad-info-bg px-3 py-2 text-ad-ink"><Loader2 aria-hidden="true" className="h-4 w-4 animate-spin" />Executando — recarregue em instantes para ver o resultado. Não confirme de novo.</p>}
    {status === "failed" && <p role="status" className="mt-2 flex items-start gap-2 rounded-lg bg-ad-danger-bg px-3 py-2 text-ad-ink"><OctagonX aria-hidden="true" className="mt-0.5 h-4 w-4 shrink-0 text-ad-danger" /><span>{ex.error ?? "A execução falhou. Nada foi alterado."}</span></p>}
    {status === "needs_review" && <p role="status" className="mt-2 flex items-start gap-2 rounded-lg bg-ad-danger-bg px-3 py-2 text-ad-ink"><TriangleAlert aria-hidden="true" className="mt-0.5 h-4 w-4 shrink-0 text-ad-danger" /><span>O resultado não pôde ser confirmado automaticamente. Confira na tela do domínio antes de qualquer nova tentativa.</span></p>}
    {status === "cancelled" && view.closeReason === "changed" && <p role="status" className="mt-2 flex items-start gap-2 rounded-lg bg-ad-warning-bg px-3 py-2 text-ad-ink"><TriangleAlert aria-hidden="true" className="mt-0.5 h-4 w-4 shrink-0 text-ad-warning" /><span><b>Os dados mudaram desde a prévia — nada foi alterado.</b> {ex.error ?? ""}</span></p>}
    {view.replacedFrom && <p className="mt-2 text-xs text-ad-muted">Preparada de novo com os dados atuais; a proposta anterior foi encerrada.</p>}

    <dl className="mt-3 grid gap-x-4 gap-y-1 sm:grid-cols-[minmax(0,10rem)_minmax(0,1fr)]">
      <dt className="text-ad-muted">Ação</dt><dd className="min-w-0 break-words font-medium">{p.action}</dd>
      <dt className="text-ad-muted">O que {status === "succeeded" ? "foi" : "seria"} feito</dt><dd className="min-w-0 break-words">{p.summary}</dd>
      <dt className="text-ad-muted">Alvos</dt><dd className="min-w-0 break-words">{view.targets.map((t) => (t.sku ? `${t.label} (SKU ${t.sku})` : t.label)).join("; ") || "—"}</dd>
      {p.facts.map((f) => <div key={f.label} className="contents"><dt className="text-ad-muted">{f.label}</dt><dd className="min-w-0 break-words">{f.value}</dd></div>)}
    </dl>
    {adminHref(p.link?.href) && <p className="mt-2"><Link href={adminHref(p.link!.href)!} className="inline-flex min-h-11 items-center gap-1 text-sm underline underline-offset-2 sm:min-h-0">{p.link!.label}<ExternalLink aria-hidden="true" className="h-3.5 w-3.5" /></Link></p>}

    {p.table && p.table.rows.length > 0 && <div className="mt-3 min-w-0"><DataTable caption={p.table.caption}>
      <THead>{p.table.columns.map((c, i) => <TH key={i}>{c || <span className="sr-only">Item</span>}</TH>)}</THead>
      <TBody>{p.table.rows.map((row, i) => <TR key={i}>{row.map((cell, j) => <TD key={j} label={p.table!.columns[j] || undefined}>{cell}</TD>)}</TR>)}</TBody></DataTable></div>}

    {blocked && <div className="mt-3 rounded-lg bg-ad-danger-bg px-3 py-2 text-ad-ink"><p className="font-semibold">Bloqueios ({view.blockers.length}) — esta proposta não pode ser executada assim:</p>
      <ul className="mt-1 grid gap-1">{view.blockers.map((b) => <li key={b.code} className="flex min-w-0 items-start gap-2 break-words"><OctagonX aria-hidden="true" className="mt-0.5 h-4 w-4 shrink-0 text-ad-danger" /><span><b>Bloqueio:</b> {b.message}</span></li>)}</ul></div>}
    {view.warnings.length > 0 && <div className="mt-3 rounded-lg bg-ad-warning-bg px-3 py-2 text-ad-ink"><p className="font-semibold">Avisos ({view.warnings.length})</p>
      <ul className="mt-1 grid gap-1">{view.warnings.map((w) => <li key={w.code} className="flex min-w-0 items-start gap-2 break-words"><TriangleAlert aria-hidden="true" className="mt-0.5 h-4 w-4 shrink-0 text-ad-warning" /><span><b>Aviso:</b> {w.message}</span></li>)}</ul></div>}
    {p.missing.length > 0 && <div className="mt-3"><p className="font-semibold">Informações ausentes (ficam vazias — nada é inventado)</p>
      <ul className="mt-1 list-disc pl-5 text-ad-ink-2">{p.missing.map((m) => <li key={m} className="break-words">{m}</li>)}</ul></div>}

    <details className="mt-3 text-xs">
      <summary className="inline-flex min-h-11 cursor-pointer items-center text-ad-muted underline-offset-2 hover:underline sm:min-h-0">Condições consideradas</summary>
      <ul className="mt-1 list-disc pl-5 text-ad-ink-2">{p.conditions.map((c) => <li key={c} className="break-words">{c}</li>)}</ul>
      {awaiting && ex.undo && <p className="mt-1 text-ad-ink-2"><b>Como desfazer depois:</b> {ex.undo}</p>}
      <p className="mt-1 break-all text-ad-muted">Impressão digital do conteúdo: {view.fingerprint.slice(0, 16)}… (identifica a prévia que você está vendo)</p>
    </details>

    <p className="mt-3 text-xs text-ad-muted">Preparada em {view.createdLabel} · {awaiting ? "válida até" : "validade encerrada em"} {view.expiresLabel} (horário de Brasília). Abrir ou recarregar não renova o prazo.</p>

    {canConfirm && (ex.requiredAcks.length > 0 || ex.irreversible) && <fieldset className="mt-3 grid gap-2 rounded-lg border border-ad-line px-3 py-2">
      <legend className="px-1 text-xs font-semibold">Antes de confirmar</legend>
      {ex.requiredAcks.map((a) => <label key={a.code} className="flex min-h-11 cursor-pointer items-start gap-2 text-sm sm:min-h-0">
        <input type="checkbox" className="mt-1 h-4 w-4 shrink-0" checked={acks.includes(a.code)} disabled={!!pending}
          onChange={(e) => setAcks((cur) => (e.target.checked ? [...cur, a.code] : cur.filter((x) => x !== a.code)))} />
        <span className="break-words">Estou ciente: {a.message.replace(/^Exigiria ciência na execução:\s*/, "")}</span></label>)}
      {ex.irreversible && <label className="flex min-h-11 cursor-pointer items-start gap-2 text-sm font-medium sm:min-h-0">
        <input type="checkbox" className="mt-1 h-4 w-4 shrink-0" checked={irreversibleAck} disabled={!!pending} onChange={(e) => setIrreversibleAck(e.target.checked)} />
        <span>Sei que esta ação NÃO pode ser desfeita.</span></label>}
    </fieldset>}

    {(canConfirm || canCancel || canReprepare) && <div className="mt-3 flex flex-wrap gap-2">
      {canConfirm && <Button type="button" size="sm" onClick={confirm} disabled={!!pending || !acksOk} aria-describedby={!acksOk ? `${titleId}-acks` : undefined} className="min-h-11 sm:min-h-8">
        {pending === "confirm" ? <Loader2 aria-hidden="true" className="h-4 w-4 animate-spin" /> : <Play aria-hidden="true" className="h-4 w-4" />}{pending === "confirm" ? "Executando…" : "Confirmar e executar"}</Button>}
      {canCancel && <Button type="button" size="sm" variant="secondary" onClick={cancel} disabled={!!pending} className="min-h-11 sm:min-h-8">
        {pending === "cancel" ? <Loader2 aria-hidden="true" className="h-4 w-4 animate-spin" /> : <X aria-hidden="true" className="h-4 w-4" />}Cancelar proposta</Button>}
      {canReprepare && <Button type="button" size="sm" variant="secondary" onClick={reprepare} disabled={!!pending} className="min-h-11 sm:min-h-8">
        {pending === "reprepare" ? <Loader2 aria-hidden="true" className="h-4 w-4 animate-spin" /> : <RotateCcw aria-hidden="true" className="h-4 w-4" />}Preparar novamente</Button>}
    </div>}
    {canConfirm && !acksOk && <p id={`${titleId}-acks`} className="mt-1 text-xs text-ad-muted">Marque as confirmações acima para liberar a execução.</p>}
    {!awaiting && !canReprepare && status !== "succeeded" && status !== "executing" && <p className="mt-2 flex items-center gap-1 text-xs text-ad-muted"><Ban aria-hidden="true" className="h-3.5 w-3.5" />Encerrada.</p>}
    {live}
  </section>;
}
