import Link from "next/link";
import { randomUUID } from "node:crypto";
import { requireCurrentUser } from "@/lib/auth";
import { StaffConversationPanel } from "@/components/admin/staff-conversation";
import { StepUpField } from "@/components/admin/step-up-field";
import { stepUpView } from "@/modules/auth/step-up";
import { db } from "@/lib/db";
import { hasPermission } from "@/modules/auth/rbac";
import { getAfterSales } from "@/modules/after-sales/after-sales.service";
import { listAttachments } from "@/modules/after-sales/attachments.service";
import { getReturnForAdmin } from "@/modules/returns/returns.service";
import { listObservedProviderRefunds, listRefunds, refundSummary, returnRefundCeiling } from "@/modules/payments/refunds.service";
import { CheckoutProRefundNotice, ObservedRefunds } from "@/components/admin/observed-refunds";
import { trackingEventsFor } from "@/modules/shipping/tracking.service";
import { reverseLabelProviders, selectableTrackingProviders } from "@/modules/shipping/logistics.registry";
import { getStockMany } from "@/modules/inventory/inventory.service";
import { ACTIVE_AFTER_SALES, AFTER_SALES_TRANSITIONS, reasonLabel, STATUS_PUBLIC, TYPE_LABEL, withdrawalBadge, WITHDRAW_IN_TRANSIT, withdrawalHint, type AfterSalesStatus, type AfterSalesType } from "@config/after-sales";
import { DECISION_LABEL, RETURN_CONDITIONS, RETURN_SHIPMENT_STATUS_LABEL, RETURN_STATUS_ADMIN, type ReturnStatus } from "@config/returns";
import { TRACKING_ERROR_LABEL, TRACKING_EVENT_LABEL, type TrackingErrorCode, type TrackingEventStatus } from "@config/logistics";
import { orderStatusLabels, paymentStatusLabels, shipmentStatusLabels } from "@config/labels";
import { HELD_CHARGE_CANCEL } from "@config/checkout-pro";
import { CANCEL_UNPAID_SUMMARY } from "@config/admin-actions";
import { chargeInProgress } from "@/modules/payments/checkout-sessions.service";
import { formatBRL } from "@/lib/money";
import { PageHeader, Section, Card, BackLink, Badge, Button, FieldLabel, Textarea, Feedback, Input, Select } from "@/components/admin/ui";
import { PageFeedback } from "@/components/admin/page-feedback";
import { OpsAction } from "@/components/admin/ops-action";
import { ImpactPanel } from "@/components/admin/impact-panel";
import type { AdminActionKey } from "@config/admin-actions";
import { authorizeReturnAction, cancelManualRefundAction, cancelReturnAction, changeAfterSalesAction, confirmManualRefundAction, executeCancellationAction, inspectAction,
  quarantineAction, receiveReturnAction, refreshTrackingAction, refundAction, reverseShipmentAction, verifyRefundAction, recordUnknownRefundReviewAction, observedRefundNoteAction } from "../actions";
import { RefundEntry } from "@/components/admin/refund-entry";

export const dynamic = "force-dynamic";
export const metadata = { title: "Cancelamentos e devoluções — solicitação" };
const ACTION_LABEL: Record<AfterSalesStatus, string> = { open: "Reabrir", under_review: "Marcar em análise", approved: "Aprovar solicitação", rejected: "Não aprovar", completed: "Marcar como concluída" };
/** Painel de impacto de cada decisão (A1: aprovar, recusar e concluir não voltam atrás — AFTER_SALES_TRANSITIONS). */
const DECIDE_IMPACT = { under_review: "after_sales.decide.under_review", approved: "after_sales.decide.approved", rejected: "after_sales.decide.rejected", completed: "after_sales.decide.completed" } as const satisfies Record<Exclude<AfterSalesStatus, "open">, AdminActionKey>;
/** Revisão do #59 (M1): concluir um CANCELAMENTO tem efeito na expedição (a retenção acaba) — variante própria, painel completo. */
const decideImpact = (to: AfterSalesStatus, type: string): AdminActionKey => to === "completed" && type === "cancel" ? "after_sales.decide.completed_cancel" : DECIDE_IMPACT[to as keyof typeof DECIDE_IMPACT];
/** Decisões com efeito no pedido: painel completo (as demais, compacto). */
const FULL_DECISIONS = new Set<AdminActionKey>(["after_sales.decide.approved", "after_sales.decide.rejected", "after_sales.decide.completed_cancel"]);
const fmt = (d: Date | null | undefined) => (d ? d.toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo", dateStyle: "short", timeStyle: "short" }) : "—");
const brl = (c: number) => formatBRL(c);
const units = (q: number, pack: number) => (pack > 1 ? `${q} ${q === 1 ? "pacote" : "pacotes"} (${(q * pack).toLocaleString("pt-BR")} un.)` : `${q} un.`);
const HIST: Record<string, string> = {
  "after_sales.created": "Solicitação criada pelo cliente", "after_sales.attachment.added": "Cliente enviou fotos",
  "return.authorized": "Devolução autorizada", "return.shipment.created": "Envio de devolução registrado", "return.label.created": "Etiqueta de devolução gerada",
  "return.shipment.failed": "Falha ao gerar etiqueta", "return.status.in_transit": "Devolução em retorno", "return.received": "Devolução recebida",
  "return.inspected": "Inspeção registrada", "return.quarantine_release": "Liberado da quarentena", "return.quarantine_discard": "Descartado da quarentena", "return.status.cancelled": "Devolução cancelada",
};

function TrackingBlock({ title, kind, id, code, provider, url, syncedAt, error, trackingProvider, events, back, canAct }: {
  title: string; kind: "shipment" | "return"; id: string; code: string | null; provider: string; url: string | null; syncedAt: Date | null; error: string | null;
  trackingProvider: string | null; events: { status: string; occurredAt: Date; description: string | null; location: string | null }[]; back: string; canAct: boolean;
}) {
  return (<Section title={title}>
    <p className="text-sm">{provider}{code ? <> · <span className="font-mono">{code}</span></> : " · sem código de rastreio"}{url && <> · <a className="underline" href={url} rel="noopener noreferrer nofollow" target="_blank">link da transportadora</a></>}</p>
    <p className="mt-1 text-xs text-slate-500">{trackingProvider ? `Rastreio automático: ${trackingProvider} · última sincronização ${fmt(syncedAt)}` : "Sem rastreio automático (código registrado manualmente)."}</p>
    {error && <Feedback kind="warning" className="mt-2">{TRACKING_ERROR_LABEL[error as TrackingErrorCode] ?? "Falha na última atualização."} O cliente continua vendo o último estado válido.</Feedback>}
    {events.length > 0 ? <ol className="mt-2 space-y-1 text-sm">{events.map((e, i) => <li key={i}><span className="text-slate-500">{fmt(e.occurredAt)}</span> — {TRACKING_EVENT_LABEL[e.status as TrackingEventStatus] ?? e.status}{e.location ? ` · ${e.location}` : ""}</li>)}</ol>
      : <p className="mt-2 text-sm text-slate-500">Nenhum evento de transportadora registrado.</p>}
    {canAct && trackingProvider && code && <form action={refreshTrackingAction} className="mt-2 grid gap-2"><input type="hidden" name="kind" value={kind} /><input type="hidden" name="id" value={id} /><input type="hidden" name="back" value={back} />
      <ImpactPanel action="tracking.refresh" />
      <Button type="submit" size="sm" variant="secondary" className="min-h-11 justify-self-start sm:min-h-9">Atualizar rastreio</Button></form>}
  </Section>);
}

export default async function AfterSalesDetail({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<Record<string, string | undefined>> }) {
  const user = await requireCurrentUser();
  const su = stepUpView(user);                                       // B1: estorno e cancelamento pedem o código do aplicativo de novo
  const [{ id }, sp] = await Promise.all([params, searchParams]);
  const r = await getAfterSales(user, id);
  const o = r.order; const c = o.customerSnapshot as { name?: string; email?: string; phone?: string };
  // R-114 (revisão do PR #57, MÉDIA-1): cobrança RETIDA no pedido não pago — a mesma leitura do pedido (regra do R-89)
  const heldCharge = o.status === "awaiting_payment" && (await chargeInProgress(o.id)) === "held";
  const status = r.status as AfterSalesStatus;
  const canAct = hasPermission(user, "orders.status");
  const canStock = hasPermission(user, "inventory.write");
  const canRefund = hasPermission(user, "refunds.execute");
  const next = AFTER_SALES_TRANSITIONS[status];
  const back = `/admin/pos-venda/${r.id}`;
  const shipment = await db.shipment.findFirst({ where: { orderId: o.id }, orderBy: { createdAt: "desc" }, select: { id: true, provider: true, serviceName: true, trackingCode: true, trackingUrl: true, trackingProvider: true, trackingSyncedAt: true, trackingError: true, status: true } });
  const [rc, summary, refunds, observed, photos, shipEvents] = await Promise.all([
    r.type === "return" ? getReturnForAdmin(user, r.id) : null, refundSummary(o.id), listRefunds(o.id), listObservedProviderRefunds(o.id), listAttachments(r.id),
    shipment ? trackingEventsFor({ kind: "shipment", id: shipment.id }) : [],
  ]);
  const rship = rc?.shipments.find((x) => x.status !== "cancelled") ?? null;
  const rEvents = rship ? await trackingEventsFor({ kind: "return", id: rship.id }) : [];
  const ceiling = rc && ["received", "inspecting", "resolved"].includes(rc.status) ? (await returnRefundCeiling(rc.id)).cents : null;
  const returnedCents = rc ? refunds.filter((x) => x.returnCaseId === rc.id && x.status !== "failed").reduce((a, x) => a + x.amountCents, 0) : 0;
  // Arq. 29: o estoque em mãos de todos os produtos da devolução numa leitura só (antes: uma por produto — `getStock`; o pedido sempre aponta para um produto existente)
  const returnedIds = rc ? [...new Set(rc.items.map((it) => it.orderItem.productId))] : [];
  const stockMany = await getStockMany(returnedIds);
  const stockByProduct = new Map(returnedIds.map((pid) => [pid, stockMany.get(pid)?.onHand ?? 0] as const));
  const history = [...r.history, ...(rc ? await db.auditLog.findMany({ where: { entityType: "return_case", entityId: rc.id }, orderBy: { createdAt: "asc" }, take: 100 }) : []).map((h) => ({ ...h, actorName: h.actorType === "system" ? "Sistema" : "Equipe" }))]
    .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime());
  const orderItems = await db.orderItem.findMany({ where: { orderId: o.id }, select: { id: true, nameSnapshot: true, quantity: true, packQtySnapshot: true, offerLabelSnapshot: true } });
  const holdActive = r.type === "cancel" && ["open", "under_review", "approved"].includes(status) && !["shipped", "delivered", "cancelled", "refunded"].includes(o.status);
  const k = () => randomUUID();
  const RS = rc ? RETURN_STATUS_ADMIN[rc.status as ReturnStatus] : null;

  return (<div>
    <BackLink href="/admin/pos-venda">Cancelamentos e devoluções</BackLink>
    <PageHeader title={`${TYPE_LABEL[r.type as AfterSalesType]} · pedido #${o.number}`} description={`Recebida em ${fmt(r.createdAt)} · motivo: ${reasonLabel(r.type, r.reason)}`} />
    <PageFeedback sp={sp} />
    {holdActive && <Feedback kind="warning" className="mb-4">Expedição BLOQUEADA enquanto este cancelamento estiver em andamento — o pedido não muda de situação por isso.</Feedback>}
    {/* grid-cols-1 = minmax(0,1fr): sem isso a trilha automática cresce até a tabela larga (que tem rolagem própria) */}
    <div className="grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,1fr)_22rem]">
      <div className="grid min-w-0 grid-cols-1 content-start gap-4">
        <Section title="Solicitação">
          <p className="flex flex-wrap items-center gap-2 text-sm">Situação: <Badge tone={status === "open" ? "warning" : status === "under_review" ? "info" : status === "approved" ? "success" : "neutral"}>{STATUS_PUBLIC[status].label}</Badge>
            {r.withdrawal && <Badge tone="danger">{withdrawalBadge(r.type, r.paid)}</Badge>}
            {r.beforeDelivery && <Badge tone="warning">{WITHDRAW_IN_TRANSIT.badge}</Badge>}</p>
          {r.beforeDelivery && (ACTIVE_AFTER_SALES as readonly string[]).includes(r.status) && <p className="mt-1 text-xs text-slate-600 dark:text-slate-300" data-testid="desistencia-a-caminho">{WITHDRAW_IN_TRANSIT.teamNote}</p>}
          {r.withdrawal && r.paid && <p className="mt-1 text-xs text-slate-600 dark:text-slate-300">{withdrawalHint(r.type)}</p>}
          <p className="mt-2 text-sm"><span className="text-slate-500">Mensagem do cliente:</span> {r.details ? <span className="whitespace-pre-wrap break-words">{r.details}</span> : <span className="text-slate-500">(não escreveu)</span>}</p>
          {r.internalNote && <p className="mt-2 text-sm"><span className="text-slate-500">Nota interna (não vai ao cliente):</span> {r.internalNote}</p>}
        </Section>

        <Section title="Pedido" actions={<Link className="text-sm underline" href={`/admin/pedidos/${o.id}`}>Abrir pedido</Link>}>
          <dl className="grid grid-cols-2 gap-2 text-sm sm:grid-cols-4">
            <div><dt className="text-slate-500">Pedido</dt><dd>{orderStatusLabels[o.status]?.label ?? o.status}</dd></div>
            <div><dt className="text-slate-500">Pagamento</dt><dd>{o.payments[0] ? paymentStatusLabels[o.payments[0].status]?.label ?? o.payments[0].status : "—"}</dd></div>
            <div><dt className="text-slate-500">Envio</dt><dd>{o.shipments[0] ? shipmentStatusLabels[o.shipments[0].status]?.label ?? o.shipments[0].status : "sem envio"}</dd></div>
            <div><dt className="text-slate-500">Total</dt><dd>{brl(o.totalCents)}</dd></div>
            <div><dt className="text-slate-500">Pago em</dt><dd>{fmt(o.paidAt)}</dd></div>
            <div><dt className="text-slate-500">Enviado em</dt><dd>{fmt(o.shippedAt)}</dd></div>
            <div><dt className="text-slate-500">Entregue em</dt><dd>{fmt(o.deliveredAt)}</dd></div>
          </dl>
          <ul className="mt-3 space-y-1 text-sm">{o.items.map((i, x) => <li key={x}>{i.nameSnapshot} — {units(i.quantity, i.packQtySnapshot)} · {brl(i.totalCents)}</li>)}</ul>
        </Section>

        {shipment && <TrackingBlock title="Envio original" kind="shipment" id={shipment.id} code={shipment.trackingCode} provider={`${shipment.provider} · ${shipment.serviceName}`} url={shipment.trackingUrl}
          syncedAt={shipment.trackingSyncedAt} error={shipment.trackingError} trackingProvider={shipment.trackingProvider} events={shipEvents} back={back} canAct={canAct} />}

        {r.type === "cancel" && status === "approved" && (canAct || canRefund) && <Section title="Executar cancelamento">
          {["shipped", "delivered"].includes(o.status) || (shipment && !["pending", "label_created"].includes(shipment.status))
            ? <Feedback kind="warning">A mercadoria já saiu: cancelamento simples não se aplica. O caminho é devolução (retorno → recebimento → inspeção). O estorno de pedido expedido NÃO repõe estoque.</Feedback>
            : o.status === "awaiting_payment"
              ? !canAct ? <p className="text-sm text-slate-500">{heldCharge ? `Pedido ainda não pago: cancelar é uma ação da operação. ${HELD_CHARGE_CANCEL.notice}` : "Pedido ainda não pago: cancelar é uma ação da operação (não envolve dinheiro)."}</p> : <OpsAction action={executeCancellationAction} title="Cancelar o pedido (ainda não pago)" submitLabel="Cancelar pedido" danger actionKey="cancellation.execute"
                  description={heldCharge ? CANCEL_UNPAID_SUMMARY : `${CANCEL_UNPAID_SUMMARY} Não envolve dinheiro.`}
                  warning={heldCharge ? HELD_CHARGE_CANCEL.notice : undefined}
                  preview={[{ label: "Pedido", before: orderStatusLabels[o.status]?.label ?? o.status, after: "Cancelado" }, { label: "Solicitação", before: "Aprovada", after: "Concluída" }]}>
                  <input type="hidden" name="requestId" value={r.id} /><input type="hidden" name="k" value={k()} /><StepUpField stepUp={su} id="su-cancelar" /></OpsAction>
              // A-10: pedido pago pelo Checkout Pro — sem estorno pela Infinity; orientação (cancelamento após estorno no painel = simulado)
              : summary?.refundChannel === "provider_panel" ? <CheckoutProRefundNotice cancellation />
              : canRefund && summary && refunds.some((x) => x.afterSalesRequestId === r.id && (x.status === "unknown" || x.status === "processing"))
                ? <Feedback kind="warning">O estorno deste cancelamento ainda não tem resultado confirmado pelo Mercado Pago. NÃO execute de novo: o valor está reservado. Use “Verificar situação no Mercado Pago” em Reembolso.</Feedback>
              : canRefund && summary && summary.availableCents > 0
                ? <OpsAction action={executeCancellationAction} title="Cancelar com estorno total" submitLabel={`Estornar ${brl(summary.availableCents)}`} danger actionKey="cancellation.refund"
                    description="Pedido pago e ainda não expedido: devolve o valor pelo meio de pagamento. Quando o estorno concluir, o pedido fica estornado e a venda volta ao estoque (a mercadoria não saiu)."
                    preview={[{ label: "Estorno disponível", before: brl(summary.availableCents), after: brl(0) }, { label: "Pedido", before: orderStatusLabels[o.status]?.label ?? o.status, after: "Estornado (ao concluir)" }]}
                    warning={summary.gateway === "mercadopago" ? undefined : "Sem gateway ativo para este pagamento, o estorno fica PENDENTE (manual) até você confirmar aqui que devolveu o dinheiro."}>
                    <input type="hidden" name="requestId" value={r.id} /><input type="hidden" name="k" value={k()} /><StepUpField stepUp={su} id="su-cancelar-estorno" /></OpsAction>
                : canRefund && summary ? <p className="text-sm text-slate-500">Não há valor disponível para estornar neste pagamento (veja Reembolso).</p>
                : <p className="text-sm text-slate-500">Pedido pago: o estorno é executado pelo financeiro ou por um administrador — encaminhe esta solicitação (já aprovada).</p>}
        </Section>}

        {r.type === "return" && !rc && status === "approved" && canAct && <Section title="Autorizar devolução">
          <OpsAction action={authorizeReturnAction} title="Criar processo de devolução" submitLabel="Autorizar devolução" defaultOpen actionKey="return.authorize"
            description="Escolha o que volta (total ou parcial). Nada é estornado, nenhuma etiqueta é gerada e o estoque não muda nesta etapa.">
            <input type="hidden" name="requestId" value={r.id} />
            <div className="grid gap-2">{orderItems.map((it) => <label key={it.id} className="grid gap-1 sm:grid-cols-[1fr_8rem] sm:items-center">
              <span>{it.nameSnapshot} <span className="text-slate-500">— comprado: {units(it.quantity, it.packQtySnapshot)}</span></span>
              <Input type="number" name={`q:${it.id}`} min={0} max={it.quantity} defaultValue={it.quantity} inputMode="numeric" aria-label={`Quantidade a devolver de ${it.nameSnapshot}`} /></label>)}</div>
          </OpsAction>
        </Section>}

        {rc && <Section title="Devolução" actions={RS ? <Badge tone={RS.tone}>{RS.label}</Badge> : null}>
          <p className="text-sm text-slate-500">Autorizada {fmt(rc.authorizedAt)}{rc.receivedAt ? ` · recebida ${fmt(rc.receivedAt)}` : ""}{rc.resolvedAt ? ` · inspeção concluída ${fmt(rc.resolvedAt)}` : ""}</p>
          <div className="mt-3 overflow-x-auto"><table className="w-full min-w-[34rem] text-left text-sm">
            <thead className="text-xs text-slate-500"><tr><th className="py-1">Item</th><th>Esperado</th><th>Recebido</th><th>Vendável</th><th>Quarentena</th><th>Não vendável</th><th>Sem decisão</th></tr></thead>
            <tbody>{rc.items.map((it) => <tr key={it.id} className="border-t border-slate-100 dark:border-slate-800"><td className="py-1">{it.orderItem.nameSnapshot}</td>
              <td>{it.totals.expected}</td><td>{it.totals.received ?? "—"}{it.totals.missing ? <span className="block text-xs text-amber-700">faltam {it.totals.missing}</span> : null}</td>
              <td>{it.totals.sellableReturned}</td><td>{it.totals.quarantineOpen}</td><td>{it.totals.damaged + it.totals.discarded}</td><td>{it.totals.undecided ?? "—"}</td></tr>)}</tbody></table></div>
          <p className="mt-2 text-xs text-slate-500">Quantidades na unidade do pedido (pacotes ou unidades). Quarentena e não vendável NÃO entram no estoque disponível.</p>
          {canAct && ["authorized", "in_transit"].includes(rc.status) && !rship && <form action={cancelReturnAction} className="mt-2"><input type="hidden" name="requestId" value={r.id} /><input type="hidden" name="returnCaseId" value={rc.id} /><input type="hidden" name="version" value={rc.version} />
            <div className="grid gap-2"><ImpactPanel action="return.cancel" /><Button type="submit" size="sm" variant="secondary" className="min-h-11 justify-self-start sm:min-h-9">Cancelar devolução</Button></div></form>}
        </Section>}

        {rc && ["authorized", "in_transit"].includes(rc.status) && !rship && canAct && <Section title="Envio da devolução">
          {reverseLabelProviders().length > 0 && <OpsAction action={reverseShipmentAction} title="Gerar etiqueta de devolução" submitLabel="Gerar etiqueta" actionKey="return.label"
            description="Cria UMA etiqueta na transportadora (pode ser cobrada). Repetir não gera outra." warning={reverseLabelProviders().every((p) => p.isFixture) ? "Ambiente de TESTE: transportadora fictícia — sem valor." : undefined}>
            <input type="hidden" name="requestId" value={r.id} /><input type="hidden" name="returnCaseId" value={rc.id} /><input type="hidden" name="mode" value="provider" /><input type="hidden" name="k" value={k()} />
            <FieldLabel label="Transportadora"><Select name="providerId">{reverseLabelProviders().map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</Select></FieldLabel>
          </OpsAction>}
          <OpsAction action={reverseShipmentAction} title="Registrar envio manual" submitLabel="Registrar envio" actionKey="return.ship_manual" description="Ex.: código de postagem reversa combinado com o cliente. Com código, a devolução passa a “em retorno”.">
            <input type="hidden" name="requestId" value={r.id} /><input type="hidden" name="returnCaseId" value={rc.id} /><input type="hidden" name="mode" value="manual" /><input type="hidden" name="k" value={k()} />
            <FieldLabel label="Transportadora"><Input name="carrier" required minLength={2} maxLength={40} /></FieldLabel>
            <FieldLabel label="Serviço (opcional)"><Input name="serviceName" maxLength={60} /></FieldLabel>
            <FieldLabel label="Código de rastreio (opcional)"><Input name="trackingCode" maxLength={60} /></FieldLabel>
            {selectableTrackingProviders().length > 0 && <FieldLabel label="Rastreio automático"><Select name="trackingProvider" defaultValue=""><option value="">Nenhum</option>{selectableTrackingProviders().map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</Select></FieldLabel>}
          </OpsAction>
        </Section>}

        {rship && <TrackingBlock title="Envio da devolução (reverso)" kind="return" id={rship.id} code={rship.trackingCode} provider={`${rship.provider}${rship.serviceName ? ` · ${rship.serviceName}` : ""} · ${RETURN_SHIPMENT_STATUS_LABEL[rship.status] ?? rship.status}`}
          url={rship.trackingUrl} syncedAt={rship.trackingSyncedAt} error={rship.trackingError} trackingProvider={rship.trackingProvider} events={rEvents} back={back} canAct={canAct} />}
        {rship?.labelStorageKey && <p className="-mt-2 text-sm"><a className="underline" href={`/admin/pos-venda/arquivos/etiqueta/${rship.id}`}>Baixar etiqueta de devolução</a>{rship.source === "test_fixture" && <span className="ml-2 text-xs text-slate-500">(etiqueta de TESTE)</span>}</p>}

        {rc && ["authorized", "in_transit"].includes(rc.status) && canAct && <Section title="Recebimento">
          <OpsAction action={receiveReturnAction} title="Registrar recebimento" submitLabel="Registrar recebimento" actionKey="return.receive"
            description="Confirme o que CHEGOU fisicamente. Divergência é registrada como veio. Não repõe estoque, não estorna e não conclui.">
            <input type="hidden" name="requestId" value={r.id} /><input type="hidden" name="returnCaseId" value={rc.id} /><input type="hidden" name="version" value={rc.version} />
            {rc.items.map((it) => <label key={it.id} className="grid gap-1 sm:grid-cols-[1fr_8rem] sm:items-center"><span>{it.orderItem.nameSnapshot} <span className="text-slate-500">— esperado {it.quantityExpected}</span></span>
              <Input type="number" name={`r:${it.id}`} min={0} max={it.orderItem.quantity} defaultValue={it.quantityExpected} required inputMode="numeric" aria-label={`Quantidade recebida de ${it.orderItem.nameSnapshot}`} /></label>)}
          </OpsAction>
        </Section>}

        {rc && ["received", "inspecting"].includes(rc.status) && canAct && <Section title="Inspeção e estoque">
          {rc.items.filter((it) => (it.totals.undecided ?? 0) > 0).map((it) => { const stock = stockByProduct.get(it.orderItem.productId) ?? 0;
            return <OpsAction key={it.id} action={inspectAction} title={`Inspecionar: ${it.orderItem.nameSnapshot} (${it.totals.undecided} sem decisão)`} submitLabel="Registrar inspeção" actionKey="return.inspect"
              description={`Decida POR QUANTIDADE (unidade do pedido${it.orderItem.packQtySnapshot > 1 ? `: 1 pacote = ${it.orderItem.packQtySnapshot} un.` : ""}). O que não for decidido fica “sem decisão”.`}
              preview={[{ label: "Estoque vendável (un.) se tudo voltar", before: stock.toLocaleString("pt-BR"), after: `até ${(stock + (it.totals.undecided ?? 0) * it.orderItem.packQtySnapshot).toLocaleString("pt-BR")}` }]}
              warning={canStock ? undefined : "Voltar ao vendável exige permissão de estoque — você pode registrar quarentena ou danificado."}>
              <input type="hidden" name="requestId" value={r.id} /><input type="hidden" name="returnItemId" value={it.id} /><input type="hidden" name="k" value={k()} />
              <FieldLabel label="Condição"><Select name="condition" defaultValue={it.condition ?? ""}><option value="">Não informar</option>{RETURN_CONDITIONS.map((x) => <option key={x.code} value={x.code}>{x.label}</option>)}</Select></FieldLabel>
              <div className="grid gap-2 sm:grid-cols-3">
                {(["restock", "quarantine", "damaged"] as const).map((kd) => <FieldLabel key={kd} label={DECISION_LABEL[kd]}><Input type="number" name={kd} min={0} max={it.totals.undecided ?? 0} defaultValue={0} inputMode="numeric" disabled={kd === "restock" && !canStock} /></FieldLabel>)}
              </div>
              <FieldLabel label="Nota interna (opcional)" hint="Nunca vai ao cliente."><Textarea name="note" maxLength={1000} rows={2} defaultValue={it.internalNote ?? ""} /></FieldLabel>
            </OpsAction>; })}
          {rc.items.every((it) => (it.totals.undecided ?? 0) === 0) && <p className="text-sm text-slate-500">Todos os itens recebidos têm decisão.</p>}
        </Section>}

        {rc && canAct && canStock && rc.items.some((it) => it.totals.quarantineOpen > 0) && <Section title="Quarentena">
          {rc.items.filter((it) => it.totals.quarantineOpen > 0).map((it) => <div key={it.id} className="grid gap-2">
            {(["quarantine_release", "quarantine_discard"] as const).map((kd) => <OpsAction key={kd} action={quarantineAction} title={`${DECISION_LABEL[kd]}: ${it.orderItem.nameSnapshot} (${it.totals.quarantineOpen} em quarentena)`} submitLabel={kd === "quarantine_release" ? "Liberar para venda" : "Descartar"} actionKey={kd === "quarantine_release" ? "return.quarantine_release" : "return.quarantine_discard"}
              preview={kd === "quarantine_release" ? [{ label: "Estoque vendável (un.)", before: (stockByProduct.get(it.orderItem.productId) ?? 0).toLocaleString("pt-BR"), after: `+ quantidade × ${it.orderItem.packQtySnapshot}` }] : undefined}>
              <input type="hidden" name="requestId" value={r.id} /><input type="hidden" name="returnItemId" value={it.id} /><input type="hidden" name="kind" value={kd} /><input type="hidden" name="k" value={k()} />
              <FieldLabel label="Quantidade"><Input type="number" name="quantity" min={1} max={it.totals.quarantineOpen} defaultValue={1} required inputMode="numeric" /></FieldLabel>
            </OpsAction>)}</div>)}
        </Section>}

        {summary && (refunds.length > 0 || observed.length > 0 || (rc && ceiling != null && canRefund)) && <Section title="Reembolso">
          <p className="text-sm">Pago {brl(summary.paidCents)} · estornado {brl(summary.succeeded)} · pendente {brl(summary.processing + summary.manual)}{summary.unknown > 0 ? <> · <b>sem confirmação {brl(summary.unknown)}</b></> : null} · disponível <b>{brl(summary.availableCents)}</b></p>
          {refunds.length > 0 && <ul className="mt-2 space-y-2 text-sm">{refunds.map((x) => <RefundEntry key={x.id} x={x} canVerify={canRefund} verifyAction={verifyRefundAction} reviewAction={recordUnknownRefundReviewAction} back={`/admin/pos-venda/${r.id}`}>
            {x.status === "manual_pending" && canRefund && <>
              <div className="grid basis-full gap-2 md:grid-cols-2"><ImpactPanel action="refund.confirm_manual" /><ImpactPanel action="refund.cancel_manual" /></div>
              <form action={confirmManualRefundAction} className="grid gap-2"><input type="hidden" name="requestId" value={r.id} /><input type="hidden" name="refundId" value={x.id} /><StepUpField stepUp={su} id={`su-manual-${x.id}`} /><Button type="submit" size="sm" className="min-h-11 justify-self-start sm:min-h-9">Confirmar que devolvi</Button></form>
              <form action={cancelManualRefundAction}><input type="hidden" name="requestId" value={r.id} /><input type="hidden" name="refundId" value={x.id} /><Button type="submit" size="sm" variant="secondary" className="min-h-11 sm:min-h-9">Cancelar estorno pendente</Button></form></>}
          </RefundEntry>)}</ul>}
          <ObservedRefunds items={observed} canEdit={canRefund} noteAction={observedRefundNoteAction} back={`/admin/pos-venda/${r.id}`} />
          {rc && ceiling != null && summary.refundChannel === "provider_panel" && <div className="mt-3"><CheckoutProRefundNotice /></div>}
          {rc && ceiling != null && canRefund && summary.refundChannel === "infinity" && Math.min(ceiling - returnedCents, summary.availableCents) > 0 && <div className="mt-3">
            <OpsAction action={refundAction} title="Reembolsar devolução" submitLabel="Reembolsar" danger actionKey="refund.return"
              description={`Teto calculado no servidor: itens RECEBIDOS pelo valor pago (desconto rateado). Na desistência em 7 dias, já inclui a parte do frete de ida pago — não lance esse frete de novo como ajuste. Reembolsar NÃO repõe estoque.`}
              preview={[{ label: "Disponível para esta devolução", before: brl(Math.min(ceiling - returnedCents, summary.availableCents)), after: "− valor informado" }, { label: "Já reembolsado nesta devolução", before: brl(returnedCents), after: "+ valor informado" }]}>
              <input type="hidden" name="requestId" value={r.id} /><input type="hidden" name="orderId" value={o.id} /><input type="hidden" name="returnCaseId" value={rc.id} /><input type="hidden" name="reason" value="return" /><input type="hidden" name="k" value={k()} />
              <FieldLabel label="Valor (R$)" hint={`Vazio = máximo (${brl(Math.min(ceiling - returnedCents, summary.availableCents))})`}><Input name="amount" inputMode="decimal" placeholder="0,00" /></FieldLabel>
              <StepUpField stepUp={su} id="su-reembolso" />
            </OpsAction></div>}
        </Section>}

        {photos.length > 0 && <Section title={`Fotos do cliente (${photos.length})`}>
          <ul className="grid grid-cols-3 gap-2 sm:grid-cols-6">{photos.map((p) => <li key={p.id}><a href={`/admin/pos-venda/arquivos/foto/${p.id}`} target="_blank" rel="noopener">
            {/* eslint-disable-next-line @next/next/no-img-element -- foto PRIVADA servida pela rota protegida (não passa pelo otimizador público) */}
            <img src={`/admin/pos-venda/arquivos/foto/${p.id}`} alt="Foto enviada pelo cliente" className="aspect-square w-full rounded-md object-cover" loading="lazy" /></a></li>)}</ul>
        </Section>}

        <Section title="Histórico">
          <ol className="space-y-1 text-sm">{history.map((h) => { const m = /^after_sales\.status\.(\w+)$/.exec(h.action);
            const label = HIST[h.action] ?? (m ? `Situação: ${STATUS_PUBLIC[m[1] as AfterSalesStatus]?.label ?? m[1]}` : h.action.startsWith("email.sent") ? "E-mail enviado ao cliente" : h.action === "email.failed" ? "Falha ao enviar e-mail" : h.action);
            return <li key={h.id}><span className="text-slate-500">{fmt(h.createdAt)}</span> — {label} <span className="text-slate-500">({h.actorName})</span></li>; })}</ol>
        </Section>
      </div>
      <div className="grid min-w-0 grid-cols-1 content-start gap-4">
        <Card className="p-4 text-sm">
          <h2 className="font-semibold">Cliente</h2>
          <p className="mt-1 break-words">{c.name ?? "—"}</p><p className="break-words text-slate-500">{c.email ?? ""}</p>{c.phone && <p className="text-slate-500">{c.phone}</p>}
        </Card>
        {canAct && next.length > 0 && <Card className="p-4">
          <h2 className="mb-2 text-sm font-semibold">Decidir</h2>
          <Feedback kind="info">Decidir registra e avisa o cliente; não executa cancelamento, devolução, estorno nem estoque — esses efeitos são ações separadas nesta página, cada uma com confirmação. Mas não aprovar ou concluir um cancelamento acaba com a retenção da expedição.</Feedback>
          <form action={changeAfterSalesAction.bind(null, next[0])} className="mt-3 grid gap-3">
            <input type="hidden" name="id" value={r.id} /><input type="hidden" name="version" value={r.version} />
            <FieldLabel label="Nota interna (opcional)" hint="Fica só no painel."><Textarea name="note" maxLength={2000} rows={3} /></FieldLabel>
            {/* o que cada botão faz — aprovar e recusar com o painel completo (efeito na expedição); os demais, compacto */}
            <div className="grid gap-2">{next.map((to) => <div key={to}><p className="mb-1 text-xs font-medium">{ACTION_LABEL[to]}</p>
              <ImpactPanel action={decideImpact(to, r.type)} compact={!FULL_DECISIONS.has(decideImpact(to, r.type))} /></div>)}</div>
            <div className="flex flex-wrap gap-2">{next.map((to) => <Button key={to} type="submit" formAction={changeAfterSalesAction.bind(null, to)} variant={to === "rejected" ? "secondary" : "primary"} size="sm" className="min-h-11 sm:min-h-9">{ACTION_LABEL[to]}</Button>)}</div>
          </form>
        </Card>}
      </div>
    </div>
    {/* "Falar com o cliente" — parte 2: a conversa da loja sobre ESTA solicitação (cobre a devolução e o estorno dela) */}
    <StaffConversationPanel user={user} entity={{ kind: "after_sales", id: r.id }} />
  </div>);
}
