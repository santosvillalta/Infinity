"use client";
import { useEffect, useRef, useState } from "react";
import { Ban, Info, Loader2, OctagonX, RotateCcw, TriangleAlert, X } from "lucide-react";
import { Badge, Button, DataTable, THead, TH, TBody, TR, TD } from "./ui";
import { cn } from "./ui/cn";

/**
 * Infinity AI — Bloco 1: cartão de PROPOSTA. Nada aqui executa: não existe botão de confirmar/executar. Tudo o que o
 * cartão mostra (números, datas, condições, bloqueios) vem pronto do SERVIDOR (`ProposalView`). Estado nunca só por cor:
 * sempre texto ("Bloqueio:", "Aviso:", situação por extenso). Após cancelar/preparar de novo, o foco vai para o título.
 */
type Issue = { code: string; message: string };
type Preview = { action: string; summary: string; facts: { label: string; value: string }[]; table: { caption: string; columns: string[]; rows: string[][] } | null; missing: string[]; conditions: string[] };
export type ProposalViewProps =
  | { id: string; visible: true; tool: string; status: "awaiting_confirmation" | "expired" | "cancelled"; statusLabel: string; closeReason: string | null; preview: Preview;
      targets: { sku: string; label: string }[]; blockers: Issue[]; warnings: Issue[]; createdLabel: string; expiresAt: string; expiresLabel: string; fingerprint: string;
      canCancel: boolean; canReprepare: boolean; supersededBy: string | null; replacedFrom?: string | null }
  | { id: string; visible: false; reason: "permission" | "session"; message: string; canReprepare: boolean };

const STATUS_TEXT = { awaiting_confirmation: "Preparada — aguardando (execução indisponível)", expired: "Expirada", cancelled: "Cancelada" } as const;
const reasonText = (r: string | null) => (r === "superseded" ? " (substituída por uma nova preparação)" : r === "user" ? " por você" : r === "revoked" ? " (sua autorização mudou durante o preparo)" : "");

async function post(path: string, body: unknown): Promise<{ ok: boolean; data: Record<string, unknown> | null }> {
  try {
    const r = await fetch(path, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body), redirect: "manual" });
    if (r.type === "opaqueredirect" || r.status === 401) return { ok: false, data: { error: "Sua sessão expirou. Entre novamente." } };
    return { ok: r.ok, data: (await r.json().catch(() => null)) as Record<string, unknown> | null };
  } catch { return { ok: false, data: { error: "Sem conexão com o servidor. Tente de novo." } }; }
}

export function ProposalCard({ initial }: { initial: ProposalViewProps }) {
  const [view, setView] = useState<ProposalViewProps>(initial);
  const [pending, setPending] = useState<null | "cancel" | "reprepare">(null);
  const [notice, setNotice] = useState<{ kind: "ok" | "error" | "info"; text: string } | null>(null);
  const [expiredNow, setExpiredNow] = useState(false);
  const titleRef = useRef<HTMLHeadingElement>(null);
  const titleId = `proposta-${view.id}`;

  // a validade é do SERVIDOR; aqui só atualizamos o texto quando o horário passa (as ações reconferem no servidor)
  useEffect(() => {
    if (!view.visible || view.status !== "awaiting_confirmation") { setExpiredNow(false); return; }
    const until = Date.parse(view.expiresAt);
    const tick = () => setExpiredNow(Date.now() >= until);
    tick(); const t = setInterval(tick, 15_000); return () => clearInterval(t);
  }, [view]);

  async function cancel() {
    if (pending || !view.visible) return;
    setPending("cancel"); setNotice(null);
    const r = await post("/admin/ia/propostas/cancelar", { proposalId: view.id });
    setPending(null);
    if (r.ok && r.data?.proposal) { setView(r.data.proposal as ProposalViewProps); setNotice({ kind: "info", text: "Proposta cancelada. Nada foi alterado." }); }
    else setNotice({ kind: "error", text: String(r.data?.error ?? "Não foi possível cancelar agora.") });
    setTimeout(() => titleRef.current?.focus(), 0);
  }
  async function reprepare() {
    if (pending) return;
    setPending("reprepare"); setNotice(null);
    const r = await post("/admin/ia/propostas/repreparar", { proposalId: view.id, requestKey: crypto.randomUUID() });
    setPending(null);
    const d = r.data ?? {};
    if (r.ok && d.status === "proposal" && d.proposal) { setView({ ...(d.proposal as ProposalViewProps), replacedFrom: view.id } as ProposalViewProps); setNotice({ kind: "ok", text: "Proposta preparada de novo com os dados atuais. Nada foi alterado." }); }
    else setNotice({ kind: d.status === "clarify" || d.status === "refused" ? "info" : "error", text: String(d.message ?? d.error ?? "Não foi possível preparar de novo agora.") });
    setTimeout(() => titleRef.current?.focus(), 0);
  }

  const shell = "min-w-0 max-w-full rounded-2xl rounded-bl-sm border border-ad-info/40 bg-ad-raised px-3 py-3 text-sm";
  const live = <p aria-live="polite" className={cn("text-sm", notice?.kind === "error" ? "text-ad-danger" : "text-ad-ink-2", !notice && "sr-only")}>{notice?.text ?? ""}</p>;
  if (!view.visible) return <section aria-labelledby={titleId} className={shell}>
    <h3 id={titleId} ref={titleRef} tabIndex={-1} className="font-semibold">Proposta — nenhuma alteração realizada</h3>
    <p className="mt-1 text-ad-ink-2">{view.message}</p>
    {view.canReprepare && <Button type="button" size="sm" variant="secondary" onClick={reprepare} disabled={!!pending} className="mt-2 min-h-11 sm:min-h-8">
      {pending === "reprepare" ? <Loader2 aria-hidden="true" className="h-4 w-4 animate-spin" /> : <RotateCcw aria-hidden="true" className="h-4 w-4" />}Preparar novamente</Button>}
    {live}
  </section>;

  const status = view.status === "awaiting_confirmation" && expiredNow ? "expired" : view.status;
  const p = view.preview;
  const blocked = view.blockers.length > 0;
  const canCancel = view.canCancel && status === "awaiting_confirmation";
  const canReprepare = (view.canReprepare || status === "expired") && !view.supersededBy;
  return <section aria-labelledby={titleId} className={shell}>
    <div className="flex flex-wrap items-start justify-between gap-2">
      <h3 id={titleId} ref={titleRef} tabIndex={-1} className="min-w-0 font-semibold">Proposta — nenhuma alteração realizada</h3>
      <Badge tone={status === "awaiting_confirmation" ? (blocked ? "warning" : "info") : "neutral"}>
        {STATUS_TEXT[status]}{status === "cancelled" ? reasonText(view.closeReason) : ""}{status === "awaiting_confirmation" && blocked ? " · com bloqueios" : ""}</Badge>
    </div>
    <p role="note" className="mt-2 flex items-start gap-2 rounded-lg border border-dashed border-ad-line-strong px-2 py-1.5 text-xs text-ad-ink-2">
      <Info aria-hidden="true" className="mt-0.5 h-3.5 w-3.5 shrink-0" /><span><b>A execução pelo assistente ainda não está disponível.</b> Esta prévia não alterou nada e não reserva preço nem estoque.</span></p>
    {view.replacedFrom && <p className="mt-2 text-xs text-ad-muted">Preparada de novo com os dados atuais; a proposta anterior foi encerrada.</p>}

    <dl className="mt-3 grid gap-x-4 gap-y-1 sm:grid-cols-[minmax(0,10rem)_minmax(0,1fr)]">
      <dt className="text-ad-muted">Ação</dt><dd className="min-w-0 break-words font-medium">{p.action}</dd>
      <dt className="text-ad-muted">O que seria feito</dt><dd className="min-w-0 break-words">{p.summary}</dd>
      <dt className="text-ad-muted">Alvos</dt><dd className="min-w-0 break-words">{view.targets.map((t) => (t.sku ? `${t.label} (SKU ${t.sku})` : t.label)).join("; ") || "—"}</dd>
      {p.facts.map((f) => <div key={f.label} className="contents"><dt className="text-ad-muted">{f.label}</dt><dd className="min-w-0 break-words">{f.value}</dd></div>)}
    </dl>

    {p.table && p.table.rows.length > 0 && <div className="mt-3 min-w-0"><DataTable caption={p.table.caption}>
      <THead>{p.table.columns.map((c, i) => <TH key={i}>{c || <span className="sr-only">Item</span>}</TH>)}</THead>
      <TBody>{p.table.rows.map((row, i) => <TR key={i}>{row.map((cell, j) => <TD key={j} label={p.table!.columns[j] || undefined}>{cell}</TD>)}</TR>)}</TBody></DataTable></div>}

    {blocked && <div className="mt-3 rounded-lg bg-ad-danger-bg px-3 py-2 text-ad-ink"><p className="font-semibold">Bloqueios ({view.blockers.length}) — esta proposta não poderia ser executada assim:</p>
      <ul className="mt-1 grid gap-1">{view.blockers.map((b) => <li key={b.code} className="flex min-w-0 items-start gap-2 break-words"><OctagonX aria-hidden="true" className="mt-0.5 h-4 w-4 shrink-0 text-ad-danger" /><span><b>Bloqueio:</b> {b.message}</span></li>)}</ul></div>}
    {view.warnings.length > 0 && <div className="mt-3 rounded-lg bg-ad-warning-bg px-3 py-2 text-ad-ink"><p className="font-semibold">Avisos ({view.warnings.length})</p>
      <ul className="mt-1 grid gap-1">{view.warnings.map((w) => <li key={w.code} className="flex min-w-0 items-start gap-2 break-words"><TriangleAlert aria-hidden="true" className="mt-0.5 h-4 w-4 shrink-0 text-ad-warning" /><span><b>Aviso:</b> {w.message}</span></li>)}</ul></div>}
    {p.missing.length > 0 && <div className="mt-3"><p className="font-semibold">Informações ausentes (ficariam vazias — nada é inventado)</p>
      <ul className="mt-1 list-disc pl-5 text-ad-ink-2">{p.missing.map((m) => <li key={m} className="break-words">{m}</li>)}</ul></div>}

    <details className="mt-3 text-xs">
      <summary className="inline-flex min-h-11 cursor-pointer items-center text-ad-muted underline-offset-2 hover:underline sm:min-h-0">Condições consideradas</summary>
      <ul className="mt-1 list-disc pl-5 text-ad-ink-2">{p.conditions.map((c) => <li key={c} className="break-words">{c}</li>)}</ul>
      <p className="mt-1 break-all text-ad-muted">Impressão digital do conteúdo: {view.fingerprint.slice(0, 16)}… (identifica a prévia; não autoriza nada)</p>
    </details>

    <p className="mt-3 text-xs text-ad-muted">Preparada em {view.createdLabel} · {status === "awaiting_confirmation" ? "válida até" : "validade encerrada em"} {view.expiresLabel} (horário de Brasília). Abrir ou recarregar não renova o prazo.</p>
    {(canCancel || canReprepare) && <div className="mt-2 flex flex-wrap gap-2">
      {canCancel && <Button type="button" size="sm" variant="secondary" onClick={cancel} disabled={!!pending} className="min-h-11 sm:min-h-8">
        {pending === "cancel" ? <Loader2 aria-hidden="true" className="h-4 w-4 animate-spin" /> : <X aria-hidden="true" className="h-4 w-4" />}Cancelar proposta</Button>}
      {canReprepare && <Button type="button" size="sm" variant="secondary" onClick={reprepare} disabled={!!pending} className="min-h-11 sm:min-h-8">
        {pending === "reprepare" ? <Loader2 aria-hidden="true" className="h-4 w-4 animate-spin" /> : <RotateCcw aria-hidden="true" className="h-4 w-4" />}Preparar novamente</Button>}
    </div>}
    {status !== "awaiting_confirmation" && !canReprepare && <p className="mt-2 flex items-center gap-1 text-xs text-ad-muted"><Ban aria-hidden="true" className="h-3.5 w-3.5" />Encerrada.</p>}
    {live}
  </section>;
}
