import Link from "next/link";
import { notFound } from "next/navigation";
import { requireCurrentUser } from "@/lib/auth";
import { NotFoundError } from "@/lib/errors";
import { hasPermission } from "@/modules/auth/rbac";
import { stepUpView } from "@/modules/auth/step-up";
import { getCouponForPanel } from "@/modules/coupons/coupons-admin.service";
import { COUPON_STATE, couponDiscountLabel } from "@/modules/coupons/coupon-rules";
import { orderStatusLabels } from "@config/labels";
import { Badge, BackLink, Card, EmptyState, Feedback, PageHeader, Section, StatCard, StatusBadge } from "@/components/admin/ui";
import { PageFeedback } from "@/components/admin/page-feedback";
import { OpsAction } from "@/components/admin/ops-action";
import { StepUpField } from "@/components/admin/step-up-field";
import { CouponForm } from "@/components/admin/coupon-form";
import { pauseCouponAction, resumeCouponAction, updateCouponAction } from "../actions";
import { brl, couponToForm, fmtDateTime, limitsLabel, overLimit } from "../format";

export const dynamic = "force-dynamic";
export const metadata = { title: "Cupom" };

const HIST: Record<string, string> = { "coupon.created": "Criado", "coupon.updated": "Alterado", "coupon.paused": "Pausado", "coupon.resumed": "Reativado", "coupon.deactivated": "Desligado (antigo)" };

/**
 * Detalhe do cupom: o que é, como está, quanto rendeu (usos pagos e desconto concedido), os pedidos e o histórico; editar, pausar e
 * reativar (salvar e reativar pedem o código do aplicativo). Nunca apaga: pedido e auditoria apontam para o cupom.
 */
export default async function CouponDetail({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<Record<string, string | undefined>> }) {
  const user = await requireCurrentUser();
  // r221 (B-6): sem a permissão, a mesma mensagem amigável da lista (o middleware já barra a rota; o serviço recusa de novo)
  if (!hasPermission(user, "coupons.write")) return (<div><BackLink href="/admin">Painel</BackLink><PageHeader title="Cupom" /><EmptyState title="Sem permissão" description="Os cupons são só da Administração." /></div>);
  const [{ id }, sp] = await Promise.all([params, searchParams]);
  const c = await getCouponForPanel(user, id).catch((e) => { if (e instanceof NotFoundError) notFound(); throw e; });
  const S = COUPON_STATE[c.state];
  const hidden = <><input type="hidden" name="id" value={c.id} /><input type="hidden" name="fingerprint" value={c.fingerprint} /></>;
  return (<div>
    <BackLink href="/admin/cupons">Cupons</BackLink>
    <PageHeader title={c.code} description={`${couponDiscountLabel(c)} · ${limitsLabel(c)}`}
      meta={<><Badge tone={S.tone}>{S.label}</Badge><span className="text-sm text-ad-muted">{S.hint}</span></>} />
    <PageFeedback sp={sp} />
    {overLimit(c) > 0 && <div className="mb-4"><Feedback kind="warning">
      Este cupom passou do limite total: {c.usage.paidOrders} pedidos pagos para um limite de {c.maxUses}. Acontece quando um pedido não pago perdeu a
      vaga (a reserva venceu) e o cliente pagou depois — o desconto dele foi mantido. O cupom já não aceita novos usos; se quiser, pause-o.
    </Feedback></div>}

    <div className="grid grid-cols-1 gap-5 lg:grid-cols-[minmax(0,1fr)_22rem]">
      <div className="grid min-w-0 content-start gap-5">
        <section aria-label="Usos" className="grid grid-cols-2 gap-3 md:grid-cols-4">
          <StatCard label="Usos pagos" value={<span className="tabular-nums">{c.usage.paidOrders}{c.maxUses ? ` de ${c.maxUses}` : ""}</span>} hint="pedidos pagos com o cupom" />
          <StatCard label="Desconto concedido" value={c.type === "free_shipping" ? "frete" : brl(c.usage.paidDiscountCents)} hint="soma nos pedidos pagos" />
          <StatCard label="Aguardando pagamento" value={c.usage.pendingOrders} hint="ainda não é desconto dado" />
          <StatCard label="Validade" value={<span className="text-base">{c.endsAt ? fmtDateTime(c.endsAt) : "não vence"}</span>} hint={c.startsAt ? `começa ${fmtDateTime(c.startsAt)}` : "vale desde a criação"} />
        </section>

        <Section title="Editar" description="Salvar pede o código do aplicativo. Pedidos já feitos não mudam." className="mt-0">
          <CouponForm action={updateCouponAction} stepUp={stepUpView(user)} id={c.id} fingerprint={c.fingerprint} initial={couponToForm(c)} typeLocked={c.redeemed > 0} />
        </Section>

        <Section title="Pedidos com este cupom" description="Os 30 mais recentes. Cancelados e não pagos não contam como desconto concedido." className="mt-0">
          {c.orders.length === 0 ? <EmptyState title="Nenhum pedido ainda" description="Quando um cliente usar o código, o pedido aparece aqui." /> : (
            <ul className="grid gap-1 text-sm">{c.orders.map((r) => <li key={r.order.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 border-b border-ad-line py-2 last:border-b-0">
              <Link className="ui-link font-medium" href={`/admin/pedidos/${r.order.id}`}>Pedido #{r.order.number}</Link>
              <StatusBadge value={r.order.status} dict={orderStatusLabels} />
              <span className="tabular-nums text-ad-ink-2">desconto {brl(r.order.discountCents)} · total {brl(r.order.totalCents)}</span>
              <span className="text-xs text-ad-muted">{fmtDateTime(r.redeemedAt)}</span>
            </li>)}</ul>)}
        </Section>

        <Section title="Histórico" className="mt-0">
          <ol className="grid gap-1 text-sm">{c.history.map((h, i) => <li key={i}><span className="text-ad-muted">{fmtDateTime(h.createdAt)}</span> — {HIST[h.action] ?? h.action} · <span className="text-ad-muted">{h.actorName}</span></li>)}</ol>
        </Section>
      </div>

      {/* no celular, ligar/desligar vem ANTES do formulário (senão o "Pausar" fica no fim da página) */}
      <div className="order-first grid min-w-0 content-start gap-3 lg:order-none">
        <Card className="p-4 text-sm">
          <p className="text-xs font-semibold uppercase tracking-wide text-ad-muted">Ligar e desligar</p>
          <p className="mt-2">Cupom não é apagado: os pedidos e o histórico apontam para ele. Para parar de valer na hora, <strong>pause</strong>.</p>
        </Card>
        {c.isActive ? <OpsAction action={pauseCouponAction} title="Pausar" submitLabel="Pausar cupom" actionKey="coupon.pause">{hidden}</OpsAction>
          : <OpsAction action={resumeCouponAction} title="Reativar" submitLabel="Reativar cupom" actionKey="coupon.resume" defaultOpen>
            {hidden}<StepUpField stepUp={stepUpView(user)} id="cp-reativar" />
          </OpsAction>}
      </div>
    </div>
  </div>);
}
