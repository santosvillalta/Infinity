import Link from "next/link";
import { requireCurrentUser } from "@/lib/auth";
import { hasPermission } from "@/modules/auth/rbac";
import { listCouponsForPanel } from "@/modules/coupons/coupons-admin.service";
import { COUPON_STATE, couponDiscountLabel } from "@/modules/coupons/coupon-rules";
import { Badge, ButtonLink, DataTable, EmptyState, PageHeader, TBody, TD, TH, THead, TR } from "@/components/admin/ui";
import { PageFeedback } from "@/components/admin/page-feedback";
import { brl, fmtDateTime, limitsLabel, overLimit } from "./format";

export const dynamic = "force-dynamic";
export const metadata = { title: "Cupons" };

/**
 * CUPONS (docs/03-funcionalidades/CUPONS_PAINEL.md): os códigos de desconto que o cliente digita no carrinho. Lista com situação,
 * validade e usos PAGOS (pedido sem pagar não é desconto concedido). Só o Administrador (`coupons.write`). Cupom nunca é apagado.
 */
export default async function CouponsPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const user = await requireCurrentUser();
  const sp = await searchParams;
  const can = hasPermission(user, "coupons.write");
  const header = <PageHeader title="Cupons" breadcrumbs={[{ label: "Catálogo" }, { label: "Cupons" }]}
    description="Códigos de desconto que o cliente digita no carrinho (ex.: VOLTEI10 dos cartões das encomendas). Vale um cupom por pedido."
    actions={can ? <ButtonLink href="/admin/cupons/novo">Novo cupom</ButtonLink> : undefined} />;
  if (!can) return (<div>{header}<EmptyState title="Sem permissão" description="Os cupons são só da Administração." /></div>);
  const now = new Date();
  const cs = await listCouponsForPanel(user, now);
  return (<div>
    {header}
    <PageFeedback sp={sp} />
    {cs.length === 0 ? <EmptyState title="Nenhum cupom ainda" description="Crie o primeiro: código, desconto, validade e limites. Ele só vale no carrinho depois de criado e ativo."
      action={<ButtonLink href="/admin/cupons/novo">Novo cupom</ButtonLink>} /> : (
      <DataTable caption="Cupons">
        <THead><TH>Código</TH><TH>Situação</TH><TH>Desconto</TH><TH>Validade</TH><TH>Usos pagos</TH><TH>Desconto concedido</TH></THead>
        <TBody>{cs.map((c) => { const S = COUPON_STATE[c.state]; return (
          <TR key={c.id}>
            <TD m="title"><Link href={`/admin/cupons/${c.id}`} className="ui-link font-mono font-semibold tracking-wide">{c.code}</Link></TD>
            <TD m="badge"><Badge tone={S.tone}>{S.label}</Badge></TD>
            <TD label="Desconto" m="wide">{couponDiscountLabel(c)}<span className="block text-xs text-ad-muted">{limitsLabel(c)}</span></TD>
            <TD label="Validade">{c.endsAt ? `até ${fmtDateTime(c.endsAt)}` : "não vence"}{c.startsAt && c.startsAt > now && <span className="block text-xs text-ad-muted">começa {fmtDateTime(c.startsAt)}</span>}</TD>
            <TD label="Usos pagos"><span className="tabular-nums">{c.usage.paidOrders}{c.maxUses ? ` de ${c.maxUses}` : ""}</span>
              {c.usage.pendingOrders > 0 && <span className="block text-xs text-ad-muted">+ {c.usage.pendingOrders} aguardando pagamento</span>}
              {overLimit(c) > 0 && <span className="block text-xs font-medium text-ad-warning">passou {overLimit(c)} do limite (pagamento atrasado)</span>}</TD>
            <TD label="Desconto concedido"><span className="tabular-nums">{c.type === "free_shipping" ? "frete" : brl(c.usage.paidDiscountCents)}</span></TD>
          </TR>); })}</TBody>
      </DataTable>)}
    <p className="mt-4 text-xs text-ad-muted">Usos pagos = pedidos pagos com o cupom. Situações: Ativo (vale agora) · Agendado (ainda não começou) · Pausado (você desligou) · Vencido (passou do fim) · Esgotado (chegou ao limite total).</p>
  </div>);
}
