import Link from "next/link";
import { notFound } from "next/navigation";
import { requireCurrentUser } from "@/lib/auth";
import { NotFoundError } from "@/lib/errors";
import { hasPermission } from "@/modules/auth/rbac";
import { getSupportCaseForStaff, markStaffRead } from "@/modules/support/support.service";
import { levelRank, waitLabel } from "@/modules/support/priority";
import { canSupportTransition, SUPPORT_ORIGIN_LABEL, SUPPORT_LEVEL_UI, SUPPORT_LEVELS, SUPPORT_STATUS_ADMIN, supportConfig, supportPriority, type SupportStatus } from "@config/support";
import { STATUS_PUBLIC, TYPE_LABEL, type AfterSalesStatus, type AfterSalesType } from "@config/after-sales";
import { RETURN_STATUS_ADMIN, type ReturnStatus } from "@config/returns";
import { orderStatusLabels } from "@config/labels";
import { formatBRL } from "@/lib/money";
import { PageHeader, Section, Card, Badge, Button, Select, StatusBadge, Feedback, BackLink, Textarea } from "@/components/admin/ui";
import { PageFeedback } from "@/components/admin/page-feedback";
import { ImpactPanel } from "@/components/admin/impact-panel";
import { AutoRefresh } from "@/components/auto-refresh";
import { InternalNoteForm, StaffReplyForm } from "@/components/admin/support-forms";
import { ProductThumb } from "@/components/admin/product-thumb";
import { assignAction, changeSupportStatusAction, escalateAction, internalNoteAction, removeEscalationAction, resendEmailAction, staffReplyAction } from "../actions";

export const dynamic = "force-dynamic";
export const metadata = { title: "Conversas — atendimento" };

const fmt = (d: Date | null | undefined) => (d ? new Date(d).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo", dateStyle: "short", timeStyle: "short" }) : "—");
const kb = (n: number) => (n >= 1024 * 1024 ? `${(n / 1024 / 1024).toFixed(1).replace(".", ",")} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);
const HIST: Record<string, string> = {
  "support.case.created": "Conversa aberta pelo cliente", "support.case.reopened": "Conversa reaberta", "support.assigned": "Responsável alterado",
  "support.priority": "Prioridade alterada (antes da 26A)", "support.priority.escalated": "Prioridade elevada manualmente", "support.priority.override_removed": "Elevação de prioridade removida",
  "support.note.added": "Nota interna registrada", "support.email.resend": "Aviso por e-mail reenviado",
  "support.status.waiting_customer": "Passou a aguardar o cliente", "support.status.waiting_staff": "Passou a aguardar a equipe", "support.status.resolved": "Marcada como resolvida",
  "support.case.started_by_staff": "Conversa iniciada pela loja", "support.staff_message": "Mensagem da equipe (Falar com o cliente)",
  "support.case.customer_relinked": "Conversa passou ao cliente do e-mail atual do orçamento",
  "support.case.created_from_question": "Conversa aberta a partir de uma pergunta pública (Responder em particular)",
};
const TEMPLATE: Record<string, string> = { support_case_created: "Confirmação de abertura", owner_product_doubt: "Aviso à loja: nova dúvida sobre produto (sem o texto)", support_reply: "Aviso de nova resposta", support_case_resolved: "Aviso de resolvido",
  staff_conversation: "Aviso de mensagem da equipe (sem o texto)" };
const DELIVERY: Record<string, { label: string; tone: "success" | "warning" | "danger" }> = { sent: { label: "Enviado", tone: "success" }, pending: { label: "Pendente", tone: "warning" }, failed: { label: "Falhou", tone: "danger" } };
const DELIVERY_ERROR: Record<string, string> = { not_configured: "e-mail transacional não configurado (Resend)", send_failed: "o provedor recusou ou não respondeu", no_recipient: "sem destinatário (cliente sem e-mail, conta excluída ou consulta de orçamentos fechada)", no_public_url: "endereço público do site não configurado", entity_missing: "atendimento inexistente" };
const MOVE_LABEL: Record<SupportStatus, string> = { waiting_customer: "Marcar aguardando cliente", waiting_staff: "Marcar aguardando equipe", resolved: "Marcar como resolvido" };

type Msg = Awaited<ReturnType<typeof getSupportCaseForStaff>>["messages"][number];
function Message({ m, internal }: { m: Msg; internal?: boolean }) {
  if (m.author === "system") return <li className="py-1 text-center text-xs text-ad-muted">{m.body} · {fmt(m.at)}</li>;
  const staff = m.author === "staff";
  return (<li className={`flex min-w-0 ${!internal && staff ? "justify-end" : "justify-start"}`}>
    <div className={`min-w-0 max-w-[40rem] rounded-2xl border px-4 py-3 sm:max-w-[85%] ${internal ? "border-ad-warning/30 bg-ad-warning-bg/60" : staff ? "border-ad-line bg-ad-subtle" : "border-ad-line bg-ad-raised"}`}>
      <p className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5 text-xs">
        <span className="font-semibold text-ad-ink">{internal ? `Nota interna · ${m.authorLabel}` : staff ? `Equipe · ${m.authorLabel}` : `Cliente · ${m.authorLabel}`}</span>
        <span className="text-ad-muted">{fmt(m.at)}</span></p>
      <p className="mt-1.5 whitespace-pre-wrap break-words text-sm leading-relaxed">{m.body}</p>
      {m.attachments.length > 0 && <ul className="mt-2 grid gap-1.5" aria-label="Anexos">{m.attachments.map((a) => (<li key={a.id} className="min-w-0">
        <a href={`/admin/atendimento/anexos/${a.id}`} target={a.isImage ? "_blank" : undefined} rel="noopener" {...(a.isImage ? {} : { download: a.fileName })}
          className="flex min-h-11 min-w-0 items-center gap-2 rounded-lg border border-ad-line bg-ad-raised px-2.5 py-1.5 text-sm hover:underline sm:min-h-9">
          <span className="min-w-0 flex-1 break-all">{a.fileName}</span><span className="shrink-0 text-xs text-ad-muted">{a.isImage ? "imagem" : "PDF"} · {kb(a.sizeBytes)}</span></a></li>))}</ul>}
    </div>
  </li>);
}

/**
 * Conversa do ATENDIMENTO (26A.2). No topo: número, assunto, situação, prioridade, tipo, responsável e há quanto tempo a
 * equipe deve resposta. Centro: a conversa e a resposta. Lateral: prioridade explicada (e elevação manual — só sobe),
 * responsável, contexto com links para as telas operacionais e ações de exceção. NENHUMA ação daqui altera pedido,
 * pagamento, devolução ou estoque.
 */
export default async function SupportCaseAdmin({ params, searchParams }: { params: Promise<{ numero: string }>; searchParams: Promise<Record<string, string | undefined>> }) {
  const user = await requireCurrentUser();
  const [{ numero }, sp] = await Promise.all([params, searchParams]);
  const now = new Date();
  const c = await getSupportCaseForStaff(user, numero, { all: sp.todas === "1", now }).catch((e) => { if (e instanceof NotFoundError) notFound(); throw e; });
  if (c.unread) await markStaffRead(user, c.id);
  const canReply = hasPermission(user, "support.reply"); const canManage = hasPermission(user, "support.manage");
  const moves = (["waiting_customer", "waiting_staff", "resolved"] as const).filter((to) => canSupportTransition(c.status, to));
  const st = SUPPORT_STATUS_ADMIN[c.status]; const P = SUPPORT_LEVEL_UI[c.priority.level];
  const escalateTo = SUPPORT_LEVELS.filter((l) => levelRank(l) > levelRank(c.priority.level));   // só acima do nível EFETIVO (o servidor revalida contra o calculado)
  const waiting = c.waitingSince ? waitLabel(now.getTime() - new Date(c.waitingSince).getTime()) : null;
  const hidden = <><input type="hidden" name="caseId" value={c.id} /><input type="hidden" name="number" value={c.number} /></>;

  return (<div>
    <BackLink href="/admin/atendimento">Conversas</BackLink>
    <PageHeader title={`#${c.number} · ${c.subject}`}
      description={c.origin === "staff" ? `Iniciada pela loja em ${fmt(c.createdAt)} · cliente: ${c.customer.name || "cliente"}`
        : `Aberta em ${fmt(c.createdAt)} por ${c.customer.name || "cliente"} · assunto: ${c.categoryLabel}`}
      meta={<>
        {c.link && <Link href={c.link.href} className="inline-flex min-h-9 items-center rounded-md border border-ad-line-strong bg-ad-subtle px-2.5 text-sm font-semibold hover:underline" data-testid="vinculo">{c.link.label}</Link>}
        {c.origin === "staff" && <Badge>Iniciado pela loja</Badge>}
        {c.origin === "product" && <Badge tone="info">Pela página do produto</Badge>}
        <Badge tone={st.tone}>{st.label}</Badge>
        {c.status !== "resolved" && <Badge tone={P.tone} title={c.priority.reasons.join(" · ") || undefined}>{`Prioridade ${P.label.toLowerCase()}`}</Badge>}
        {c.origin === "staff" ? null : c.intentLabel ? <Badge>{c.intentLabel}</Badge> : <span className="text-xs text-ad-muted">Tipo não informado (conversa anterior à 26A)</span>}
        <span className="text-sm text-ad-muted">· {c.assignee ? `Responsável: ${c.assignee.name}` : "Sem responsável"}</span>
        {waiting && <span className="text-sm font-medium">· aguardando a equipe {waiting}</span>}
        <AutoRefresh stopWhenIdle marker={c.messages.filter((m) => m.author === "customer").at(-1)?.id ?? "-"} message="O cliente escreveu uma nova mensagem" className="text-ad-info" />
      </>} />
    <PageFeedback sp={sp} />
    <div className="grid grid-cols-1 gap-5 lg:grid-cols-[minmax(0,1fr)_21rem]">
      <div className="grid min-w-0 grid-cols-1 content-start gap-5">
        <Card className="p-4 sm:p-5">
          <h2 className="mb-3 text-[15px] font-semibold">Conversa <span className="text-xs font-normal text-ad-muted">— o que o cliente vê (sem notas internas)</span></h2>
          {c.hasOlder && <p className="mb-2 text-sm"><Link className="underline" href={`/admin/atendimento/${c.number}?todas=1`}>Ver mensagens anteriores</Link></p>}
          <ol className="grid gap-3" aria-label="Mensagens">{c.messages.map((m) => <Message key={m.id} m={m} />)}</ol>
          {canReply ? <div className="mt-5 grid gap-3 border-t border-ad-line pt-4">
            <ImpactPanel action="support.reply" compact />
            <StaffReplyForm action={staffReplyAction} caseId={c.id} number={c.number} canResolve={canManage && c.status !== "resolved"} max={supportConfig.messageMax} /></div>
            : <p className="mt-4 text-sm text-ad-muted">Seu acesso permite só ler esta conversa.</p>}
        </Card>
        <Section title="Notas internas" description="Só para a equipe: nunca aparecem para o cliente, não vão por e-mail nem para relatórios." className="mt-0">
          {c.notes.length ? <ol className="grid gap-2" aria-label="Notas internas">{c.notes.map((m) => <Message key={m.id} m={m} internal />)}</ol> : <p className="text-sm text-ad-muted">Nenhuma nota interna.</p>}
          {canReply && <div className="mt-3"><InternalNoteForm action={internalNoteAction} caseId={c.id} number={c.number} max={supportConfig.noteMax} /></div>}
        </Section>
      </div>

      <div className="grid min-w-0 grid-cols-1 content-start gap-4">
        {c.status !== "resolved" && <Card className="p-4">
          <p className="text-xs font-semibold uppercase tracking-wide text-ad-muted">Prioridade</p>
          <p className="mt-1 flex items-center gap-2 text-lg font-semibold"><Badge tone={P.tone}>{P.label}</Badge></p>
          <p className="mt-1 text-xs text-ad-muted">{c.priority.manual ? "Elevada pela equipe acima da calculada." : "Calculada pelo tipo, assunto e tempo aguardando a equipe."}</p>
          <details className="mt-2 text-sm"><summary className="inline-flex min-h-10 cursor-pointer items-center font-medium underline-offset-2 hover:underline sm:min-h-8">Ver motivo</summary>
            {c.priority.reasons.length ? <ul className="mt-1 list-disc pl-5 text-ad-ink-2">{c.priority.reasons.map((r) => <li key={r}>{r}</li>)}</ul>
              : <p className="mt-1 text-ad-muted">Nenhum fator de urgência: dúvida recente ou aguardando o cliente.</p>}
            <p className="mt-1 text-xs text-ad-muted">Calculada: {SUPPORT_LEVEL_UI[c.priority.calculated].label}. O texto da mensagem nunca muda a prioridade.</p></details>
          {c.escalation && <div className="mt-3 rounded-lg border border-ad-line bg-ad-subtle p-3 text-sm">
            <p><span className="font-medium">Elevada para {SUPPORT_LEVEL_UI[c.escalation.level].label}</span> por {c.escalation.by} em {fmt(c.escalation.at)}</p>
            <p className="mt-1 break-words text-ad-ink-2">Motivo: {c.escalation.reason}</p>
            {canManage && <form action={removeEscalationAction} className="mt-2 grid gap-2">{hidden}<ImpactPanel action="support.deescalate" compact /><Button type="submit" size="sm" variant="secondary" className="justify-self-start">Remover elevação</Button></form>}
          </div>}
          {canReply && escalateTo.length > 0 && <details className="mt-3 border-t border-ad-line pt-3 text-sm">
            <summary className="inline-flex min-h-10 cursor-pointer items-center font-medium sm:min-h-8">Elevar prioridade</summary>
            <form action={escalateAction} className="mt-2 grid gap-2">{hidden}
              <ImpactPanel action="support.escalate" compact />
              <label className="grid gap-1"><span className="text-ad-muted">Novo nível</span>
                <Select name="level" defaultValue={escalateTo[0]}>{escalateTo.map((l) => <option key={l} value={l}>{SUPPORT_LEVEL_UI[l].label}</option>)}</Select></label>
              <label className="grid gap-1"><span className="text-ad-muted">Motivo (obrigatório)</span>
                <Textarea name="reason" required minLength={supportPriority.escalationReason.min} maxLength={supportPriority.escalationReason.max} rows={2} placeholder="Ex.: cliente com obra parada aguardando a peça" /></label>
              <p className="text-xs text-ad-muted">Só sobe. Não é possível ficar abaixo da prioridade calculada.</p>
              <div><Button type="submit" size="sm">Elevar</Button></div>
            </form></details>}
        </Card>}

        <Card className="p-4 text-sm">
          <p className="text-xs font-semibold uppercase tracking-wide text-ad-muted">Responsável</p>
          <p className="mt-1 font-medium">{c.assignee?.name ?? "Sem responsável"}</p>
          <div className="mt-2 flex flex-wrap gap-2">
            {canReply && c.assignee?.id !== user.id && <form action={assignAction}>{hidden}<input type="hidden" name="assignee" value="me" />
              <Button type="submit" size="sm" variant="secondary">Atribuir a mim</Button></form>}
          </div>
          {canManage && <details className="mt-2"><summary className="inline-flex min-h-10 cursor-pointer items-center font-medium sm:min-h-8">Alterar responsável</summary>
            <form action={assignAction} className="mt-2 flex flex-wrap gap-2">{hidden}
              <label className="sr-only" htmlFor="resp">Atribuir a</label>
              <Select key={c.assignee?.id ?? "none"} id="resp" name="assignee" defaultValue={c.assignee?.id ?? "none"} className="w-auto min-w-0 flex-1"><option value="none">Sem responsável</option>{c.assignees.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}</Select>
              <Button type="submit" size="sm" variant="secondary">Salvar</Button></form></details>}
        </Card>

        {c.product && <Card className="p-4 text-sm" data-testid="produto-da-duvida">
          <p className="text-xs font-semibold uppercase tracking-wide text-ad-muted">Produto da dúvida</p>
          <div className="mt-2 flex items-center gap-3">
            <ProductThumb thumb={c.product.thumb} />
            <div className="min-w-0"><p className="font-semibold [overflow-wrap:anywhere]">{c.product.name}</p>
              <p className="text-ad-muted">Código {c.product.sku} · {c.product.published ? "Publicado na loja" : "Fora da loja (rascunho ou excluído)"}</p></div>
          </div>
          <div className="mt-3 flex flex-wrap gap-2">
            {c.product.published && <a className="inline-flex min-h-10 items-center rounded-lg border border-ad-line-strong px-3 text-sm font-medium hover:bg-ad-subtle sm:min-h-8" href={`/p/${c.product.slug}`} target="_blank" rel="noopener noreferrer">Ver na loja</a>}
            <Link className="inline-flex min-h-10 items-center rounded-lg border border-ad-line-strong px-3 text-sm font-medium hover:bg-ad-subtle sm:min-h-8" href={`/admin/produtos/${c.product.id}`}>Ver no painel</Link>
          </div>
          <p className="mt-2 text-xs text-ad-muted">Conversa particular: o cliente vê na conta dele; nada aparece na loja.</p>
        </Card>}

        <Card className="p-4 text-sm">
          <p className="text-xs font-semibold uppercase tracking-wide text-ad-muted">Contexto</p>
          <dl className="mt-2 grid gap-2">
            <div><dt className="text-ad-muted">Cliente</dt><dd className="break-words">{c.customer.name || "—"}{c.customer.email && <span className="block break-all text-ad-muted">{c.customer.email}</span>}</dd></div>
            {c.origin !== "staff" && <div><dt className="text-ad-muted">Tipo · assunto</dt><dd>{c.intentLabel ?? "Tipo não informado"} · {c.categoryLabel}</dd></div>}
            <div><dt className="text-ad-muted">Aberta a partir de</dt><dd>{c.origin === "staff" ? <>Iniciada pela loja (“Falar com o cliente”){c.link && <> — <a className="underline" href={c.link.href}>{c.link.label}</a></>}</>
              : SUPPORT_ORIGIN_LABEL[c.origin as keyof typeof SUPPORT_ORIGIN_LABEL] ?? "Minha conta"}</dd></div>
            {c.order && <div><dt className="text-ad-muted">Pedido</dt><dd>#{c.order.number}
              {"status" in c.order && c.order.status && <> · <StatusBadge value={c.order.status} dict={orderStatusLabels} /> · {formatBRL(c.order.totalCents!)} · {fmt(c.order.placedAt)}</>}</dd></div>}
            {c.afterSales && <div><dt className="text-ad-muted">Solicitação de pós-venda</dt><dd>{TYPE_LABEL[c.afterSales.type as AfterSalesType]} · {STATUS_PUBLIC[c.afterSales.status as AfterSalesStatus]?.label ?? c.afterSales.status}</dd></div>}
            {c.returnCase && <div><dt className="text-ad-muted">Devolução</dt><dd>{RETURN_STATUS_ADMIN[c.returnCase.status as ReturnStatus]?.label ?? c.returnCase.status}</dd></div>}
            {c.firstStaffReplyAt && <div><dt className="text-ad-muted">Primeira resposta da equipe</dt><dd>{fmt(c.firstStaffReplyAt)}</dd></div>}
            {c.reopenedCount > 0 && <div><dt className="text-ad-muted">Reaberturas</dt><dd>{c.reopenedCount}</dd></div>}
          </dl>
          <div className="mt-3 flex flex-wrap gap-2">
            {c.order && "id" in c.order && <Link className="inline-flex min-h-10 items-center rounded-lg border border-ad-line-strong px-3 text-sm font-medium hover:bg-ad-subtle sm:min-h-8" href={`/admin/pedidos/${c.order.id}`}>Ver pedido</Link>}
            {c.afterSales && <Link className="inline-flex min-h-10 items-center rounded-lg border border-ad-line-strong px-3 text-sm font-medium hover:bg-ad-subtle sm:min-h-8" href={`/admin/pos-venda/${c.afterSales.id}`}>Ver pós-venda</Link>}
          </div>
          {(c.category === "cancel" || c.category === "return" || c.category === "refund" || c.category === "payment") && <Feedback kind="info" className="mb-0 mt-3">Cancelar, estornar, autorizar ou receber devolução é feito na tela própria (Pedido / Cancelamentos e devoluções), com confirmação e auditoria. Mensagens aqui não executam nada.</Feedback>}
        </Card>

        {canManage && moves.length > 0 && <Card className="p-4 text-sm">
          <p className="text-xs font-semibold uppercase tracking-wide text-ad-muted">Outras ações</p>
          <p className="mt-1 text-xs text-ad-muted">Para exceções. Responder já muda a situação automaticamente.</p>
          <div className="mt-2 grid gap-2">{moves.includes("resolved") && <ImpactPanel action="support.resolve" compact />}{moves.some((to) => to !== "resolved") && <ImpactPanel action="support.status" compact />}</div>
          <div className="mt-2 flex flex-wrap gap-2">{moves.map((to) => (
            <form key={to} action={changeSupportStatusAction.bind(null, to)}>{hidden}<input type="hidden" name="version" value={c.version} /><input type="hidden" name="from" value={c.status} />
              <Button type="submit" size="sm" variant="secondary">{c.status === "resolved" ? "Reabrir atendimento" : MOVE_LABEL[to]}</Button></form>))}</div>
        </Card>}

        <details className="rounded-xl border border-ad-line bg-ad-raised p-4 text-sm">
          <summary className="cursor-pointer font-medium">Avisos por e-mail ({c.deliveries.length})</summary>
          <p className="mt-1 text-xs text-ad-muted">Só o envio (nunca o conteúdo da conversa).</p>
          {canManage && c.deliveries.some((d) => d.status !== "sent") && <div className="mt-2"><ImpactPanel action="support.resend_email" compact /></div>}
          {c.deliveries.length === 0 ? <p className="mt-2 text-ad-muted">Nenhum aviso registrado.</p>
            : <ul className="mt-2 grid gap-2">{c.deliveries.map((d) => (<li key={d.id} className="flex flex-wrap items-center justify-between gap-2">
              <span>{TEMPLATE[d.template] ?? d.template} · <span className="text-ad-muted">{fmt(d.sentAt ?? d.createdAt)}</span>
                {d.lastError && d.status !== "sent" && <span className="block text-xs text-ad-muted">Motivo: {DELIVERY_ERROR[d.lastError] ?? d.lastError} · tentativas: {d.attempts}</span>}</span>
              <span className="flex items-center gap-2"><Badge tone={DELIVERY[d.status]?.tone ?? "neutral"}>{DELIVERY[d.status]?.label ?? d.status}</Badge>
                {canManage && d.status !== "sent" && <form action={resendEmailAction}><input type="hidden" name="deliveryId" value={d.id} /><input type="hidden" name="number" value={c.number} />
                  <Button type="submit" size="sm" variant="secondary">Reenviar</Button></form>}</span></li>))}</ul>}
        </details>

        <details className="rounded-xl border border-ad-line bg-ad-raised p-4 text-sm">
          <summary className="cursor-pointer font-medium">Histórico ({c.history.length})</summary>
          <ol className="mt-2 grid gap-1">{c.history.map((h, n) => (<li key={n}><span className="text-ad-muted">{fmt(h.createdAt)}</span> — {HIST[h.action] ?? h.action} · <span className="text-ad-muted">{h.actorName}</span></li>))}</ol>
        </details>
      </div>
    </div>
  </div>);
}
