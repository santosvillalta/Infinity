"use client";
import Link from "next/link";
import { useId, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Check, Copy, ExternalLink, CircleHelp, Headset, Loader2, Mail, RotateCcw, Truck, XCircle } from "lucide-react";
import { WhatsAppIcon } from "@/components/store/whatsapp-icon";
import { requestAfterSalesAction, type AfterSalesState } from "@/app/(storefront)/minha-conta/pedidos/[numero]/actions";
import { sendAnalytics } from "../track-event";
import { WITHDRAW_IN_TRANSIT } from "@config/after-sales";

/**
 * Pós-venda do cliente (24B.3) — componentes de interação. Recebem só DTOs do servidor. Nada aqui altera pedido,
 * pagamento, envio ou estoque: a solicitação vai para análise. Status sempre com texto + ícone (nunca só cor).
 */
type Reason = { code: string; label: string };
type Elig = { allowed: boolean; reason: string | null; note?: string; beforeDelivery?: boolean };

type Submit = (input: { orderNumber: string; type: string; reason: string; details?: string }) => Promise<AfterSalesState>;
/** `submit`: a action da conta (padrão) ou a da página do pedido (R-87: quem comprou sem conta, pela permissão do pedido). */
export function AfterSalesActions({ orderNumber, cancel, ret, reasons, submit: send = requestAfterSalesAction }: { orderNumber: string; cancel: Elig; ret: Elig; reasons: { cancel: Reason[]; return: Reason[] }; submit?: Submit }) {
  const [open, setOpen] = useState<"cancel" | "return" | null>(null);
  const [reason, setReason] = useState(""); const [details, setDetails] = useState("");
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, start] = useTransition();
  const router = useRouter(); const fid = useId();
  if (!cancel.allowed && !ret.allowed && !msg) return null;
  const submit = () => start(async () => {
    const r = await send({ orderNumber, type: open!, reason, details: details || undefined });
    if (r.ok) { setMsg({ ok: true, text: r.message ?? (r.existing ? "Você já tinha uma solicitação em andamento — ela continua valendo." : "Solicitação enviada. Ela vai para análise e você recebe as atualizações por e-mail.") }); setOpen(null); router.refresh(); }
    else setMsg({ ok: false, text: r.error });
  });
  const kind = open === "cancel" ? "cancelamento" : "devolução";
  const withdraw = open === "return" && !!ret.beforeDelivery;   // R-103: pedido a caminho
  return (<div>
    <div aria-live="polite" className="empty:hidden">{msg && <p role={msg.ok ? "status" : "alert"} className={`mb-3 rounded-xl px-3.5 py-2.5 text-sm ${msg.ok ? "bg-st-soft" : "bg-amber-50 text-amber-950 dark:bg-amber-950 dark:text-amber-100"}`}>{msg.text}</p>}</div>
    {!open && <div className="flex flex-wrap gap-2">
      {cancel.allowed && <button type="button" onClick={() => { setOpen("cancel"); setReason(""); setMsg(null); }} className="st-btn st-btn-secondary min-h-11 text-sm"><XCircle className="h-4 w-4" aria-hidden />Solicitar cancelamento</button>}
      {ret.allowed && <button type="button" onClick={() => { setOpen("return"); setReason(""); setMsg(null); }} className="st-btn st-btn-secondary min-h-11 text-sm"><RotateCcw className="h-4 w-4" aria-hidden />{ret.beforeDelivery ? WITHDRAW_IN_TRANSIT.button : "Solicitar devolução"}</button>}
    </div>}
    {open && <form onSubmit={(e) => { e.preventDefault(); if (reason) submit(); }} className="rounded-xl border border-st-line p-4" aria-labelledby={`${fid}-t`}>
      <h3 id={`${fid}-t`} className="font-semibold">{withdraw ? WITHDRAW_IN_TRANSIT.title : `Solicitar ${kind}`}</h3>
      <p className="mt-1 text-sm text-st-muted">{withdraw ? WITHDRAW_IN_TRANSIT.intro : <>A solicitação vai para análise da nossa equipe. {open === "cancel" ? "Nada é cancelado ou estornado automaticamente." : "Não envie o produto antes de receber as instruções por e-mail."}</>}</p>
      {open === "return" && ret.note && <p className="mt-2 rounded-lg bg-st-soft px-3 py-2 text-sm">{ret.note}</p>}
      {withdraw && <p className="mt-2 text-sm">{WITHDRAW_IN_TRANSIT.receivedHelp} <Link href="/institucional/contato" className="ui-link">Fale com o atendimento</Link>.</p>}
      {withdraw && <div className="mt-1"><ReturnHowTo /></div>}
      <fieldset className="mt-3"><legend className="text-sm font-medium">Motivo</legend>
        <div className="mt-2 grid gap-1">{reasons[open].filter((r) => !withdraw || (WITHDRAW_IN_TRANSIT.reasons as readonly string[]).includes(r.code)).map((r) => (<label key={r.code} className="flex min-h-11 cursor-pointer items-center gap-3 rounded-lg px-2 hover:bg-st-soft">
          <input type="radio" name="reason" value={r.code} checked={reason === r.code} onChange={() => setReason(r.code)} className="h-4 w-4" />{r.label}</label>))}</div>
      </fieldset>
      <label className="mt-3 block text-sm font-medium" htmlFor={`${fid}-d`}>Quer contar mais? <span className="font-normal text-st-muted">(opcional)</span></label>
      <textarea id={`${fid}-d`} value={details} onChange={(e) => setDetails(e.target.value.slice(0, 500))} maxLength={500} rows={3}
        className="mt-1.5 w-full rounded-xl border border-st-line bg-st-surface px-3.5 py-2.5 text-sm outline-none focus:border-st-ink" placeholder="Não informe dados de cartão, senhas ou documentos." />
      <p className="text-right text-xs text-st-muted">{details.length}/500</p>
      <div className="mt-2 flex flex-wrap gap-2">
        <button disabled={!reason || pending} className="st-btn st-btn-primary min-h-11 text-sm disabled:opacity-60">{pending && <Loader2 className="h-4 w-4 animate-spin" aria-hidden />}Enviar solicitação</button>
        <button type="button" onClick={() => setOpen(null)} className="st-btn min-h-11 text-sm text-st-ink hover:bg-st-soft">Voltar</button>
      </div>
    </form>}
  </div>);
}

/**
 * R-103, ajuste do dono (11/10): "Como fazer a devolução" da desistência a caminho. Botão de verdade (nada depende de hover)
 * que abre um <dialog> nativo: o navegador prende o foco, fecha com Esc e devolve o foco ao botão.
 */
export function ReturnHowTo() {
  const ref = useRef<HTMLDialogElement>(null); const id = useId();
  const h = WITHDRAW_IN_TRANSIT.howTo;
  return (<>
    <button type="button" onClick={() => ref.current?.showModal()} className="inline-flex min-h-11 items-center gap-1.5 text-sm font-medium underline underline-offset-2"><CircleHelp className="h-4 w-4" aria-hidden />{h.button}</button>
    <dialog ref={ref} aria-labelledby={`${id}-t`} onClick={(e) => { if (e.target === ref.current) ref.current?.close(); }}
      className="m-auto w-[min(32rem,calc(100vw-2rem))] max-h-[calc(100dvh-2rem)] rounded-2xl border border-st-line bg-st-surface p-0 text-st-ink shadow-xl backdrop:bg-black/50">
      <div className="p-5">
        <h2 id={`${id}-t`} className="text-lg font-semibold">{h.title}</h2>
        <ol className="mt-3 grid list-decimal gap-2 pl-5 text-sm">{h.steps.map((s) => <li key={s}>{s}</li>)}</ol>
        <div className="mt-4 flex justify-end"><button type="button" autoFocus onClick={() => ref.current?.close()} className="st-btn st-btn-primary min-h-11 text-sm">{h.close}</button></div>
      </div>
    </dialog>
  </>);
}

/** Rastreio: código REAL em destaque + copiar; link externo só quando a transportadora está na lista segura. */
export function TrackingBox({ code, provider, service, url, events = [], lastSyncAt = null }: { code: string; provider: string; service: string; url: string | null;
  /** Etapa 25: eventos REAIS da transportadora (mais recente primeiro). Vazio = nenhuma linha do tempo é mostrada. */
  events?: { at: Date; label: string; location: string | null }[]; lastSyncAt?: Date | null }) {
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    try { await navigator.clipboard.writeText(code); setCopied(true); setTimeout(() => setCopied(false), 2500); } catch { /* sem permissão: o código continua visível */ }
    sendAnalytics({ type: "tracking_opened" });
  };
  return (<div className="rounded-xl border border-st-line p-4">
    <p className="flex items-center gap-1.5 text-xs text-st-muted"><Truck className="h-3.5 w-3.5" aria-hidden />Código de rastreio · {provider} · {service}</p>
    <p className="mt-1 break-all text-xl font-semibold tabular-nums tracking-wide">{code}</p>
    <div className="mt-3 flex flex-wrap gap-2">
      <button type="button" onClick={copy} className="st-btn st-btn-secondary min-h-11 text-sm">{copied ? <Check className="h-4 w-4" aria-hidden /> : <Copy className="h-4 w-4" aria-hidden />}{copied ? "Copiado" : "Copiar código"}</button>
      {url && <a href={url} target="_blank" rel="noopener noreferrer" onClick={() => sendAnalytics({ type: "tracking_opened" })} className="st-btn st-btn-secondary min-h-11 text-sm"><ExternalLink className="h-4 w-4" aria-hidden />Acompanhar envio</a>}
    </div>
    {!url && <p className="mt-2 text-xs text-st-muted">Consulte este código no site da transportadora {provider}.</p>}
    {events.length > 0 && <ol className="mt-3 grid gap-1 border-t border-st-line pt-3 text-sm" aria-label="Eventos da transportadora">{events.map((e, n) => (
      <li key={n} className={n === 0 ? "font-medium" : "text-st-muted"}>{new Date(e.at).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo", dateStyle: "short", timeStyle: "short" })} — {e.label}{e.location ? ` · ${e.location}` : ""}</li>))}</ol>}
    {lastSyncAt && <p className="mt-1 text-xs text-st-muted">Última atualização da transportadora: {new Date(lastSyncAt).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo", dateStyle: "short", timeStyle: "short" })}</p>}
    <span role="status" className="sr-only">{copied ? "Código copiado" : ""}</span>
  </div>);
}

/**
 * Suporte ligado ao pedido. Etapa 26: o assunto abre um ATENDIMENTO na conta já com o pedido (o servidor valida o dono);
 * se já existe um em andamento sobre este pedido, o atalho principal é continuá-lo (evita duplicar sem impedir outro).
 * E-mail/WhatsApp continuam como canais secundários, só quando configurados (nada inventado).
 */
export function SupportBox({ orderNumber, topics, email, whatsappUrl, openCase = null }: { orderNumber: string; topics: readonly { code: string; label: string }[]; email: string | null; whatsappUrl: string | null;
  openCase?: { number: string; statusLabel: string; unread: boolean } | null }) {
  const [topic, setTopic] = useState<string | null>(null);
  const label = topics.find((t) => t.code === topic)?.label ?? "";
  const subject = `Pedido #${orderNumber} — ${label}`;
  const text = `Olá! Preciso de ajuda com o pedido #${orderNumber} (${label.toLowerCase()}).`;
  const pick = (code: string) => { setTopic(code); sendAnalytics({ type: "support_topic_selected", topic: code }); };
  return (<div>
    {openCase && <div className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-st-line-strong bg-st-surface p-3 text-sm" data-testid="atendimento-em-andamento">
      <p><b>Você tem um atendimento sobre este pedido</b> (#{openCase.number} · {openCase.statusLabel.toLowerCase()}){openCase.unread ? " — há resposta nova" : ""}.</p>
      <Link href={`/minha-conta/suporte/${openCase.number}`} className="st-btn st-btn-primary min-h-11 w-full whitespace-normal text-center text-sm sm:w-auto">Continuar atendimento</Link></div>}
    <p className="text-sm font-medium" id={`ajuda-assunto-${orderNumber}`}>{openCase ? "Outro assunto?" : "Qual é o assunto?"}</p>
    <div role="group" aria-labelledby={`ajuda-assunto-${orderNumber}`} className="mt-2 flex flex-wrap gap-2">
      {topics.map((t) => (<button key={t.code} type="button" aria-pressed={topic === t.code} onClick={() => pick(t.code)}
        className={`inline-flex min-h-11 items-center rounded-full border px-3.5 text-sm transition-colors ${topic === t.code ? "border-st-ink bg-st-ink text-st-bg" : "border-st-line bg-st-surface hover:border-st-ink"}`}>{t.label}</button>))}
    </div>
    {topic && <div className="mt-3 rounded-xl bg-st-soft p-3 text-sm" role="status">
      <p>Vamos levar o <b>pedido #{orderNumber}</b> e o assunto <b>{label.toLowerCase()}</b> para o atendimento.</p>
      <div className="mt-3 flex flex-wrap gap-2">
        <Link href={`/minha-conta/suporte/novo?pedido=${encodeURIComponent(orderNumber)}&assunto=${encodeURIComponent(topic)}`} className="st-btn st-btn-primary min-h-11 w-full whitespace-normal text-center text-sm sm:w-auto"><Headset className="h-4 w-4 shrink-0" aria-hidden />Preciso de ajuda com este pedido</Link>
        {email && <a href={`mailto:${email}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(text)}`} className="st-btn st-btn-secondary min-h-11 text-sm"><Mail className="h-4 w-4" aria-hidden />Enviar e-mail</a>}
        {whatsappUrl && <a href={`${whatsappUrl}?text=${encodeURIComponent(text)}`} target="_blank" rel="noopener noreferrer" className="st-btn st-btn-secondary min-h-11 text-sm"><WhatsAppIcon className="h-4 w-4" />WhatsApp</a>}
        <Link href="/institucional/contato" className="st-btn min-h-11 text-sm text-st-ink hover:bg-st-surface">Outros canais</Link>
      </div>
      <p className="mt-2 text-xs text-st-muted">Pelo atendimento na sua conta você acompanha a conversa e recebe aviso por e-mail quando a equipe responder.</p>
    </div>}
  </div>);
}
