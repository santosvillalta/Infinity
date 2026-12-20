import Link from "next/link";
import { requireCurrentUser } from "@/lib/auth";
import { hasPermission } from "@/modules/auth/rbac";
import { env } from "@config/env";
import { listPartnersForPanel } from "@/modules/partners/partners-admin.service";
import { PARTNER_STATE, partnerLink } from "@/modules/partners/partner-rules";
import { Badge, ButtonLink, DataTable, EmptyState, Feedback, PageHeader, TBody, TD, TH, THead, TR } from "@/components/admin/ui";
import { PageFeedback } from "@/components/admin/page-feedback";
import { CopyLink } from "@/components/admin/partner-form";
import { brl, fmtDateTime } from "./format";
import { PartnerPeriodFilter, partnerPeriod } from "./period";

export const dynamic = "force-dynamic";
export const metadata = { title: "Parceiros" };

/**
 * PARCEIROS (docs/03-funcionalidades/LINK_PARCEIRO.md §5): links de desconto automático (ex.: /parceiro/rgbtech). Lista com situação, link
 * para copiar e o resumo do período (pela data do pagamento). Só o Administrador (`coupons.write`). Parceiro nunca é apagado.
 */
export default async function PartnersPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const user = await requireCurrentUser();
  const sp = await searchParams;
  const can = hasPermission(user, "coupons.write");
  const header = <PageHeader title="Parceiros" breadcrumbs={[{ label: "Vendas" }, { label: "Parceiros" }]}
    description="Links de parceiro com desconto automático: o cliente clica no link e o desconto entra sozinho no carrinho, sem digitar cupom."
    actions={can ? <ButtonLink href="/admin/parceiros/novo">Novo parceiro</ButtonLink> : undefined} />;
  if (!can) return (<div>{header}<EmptyState title="Sem permissão" description="Os parceiros são só da Administração." /></div>);
  const now = new Date();
  const { f, range, erro } = partnerPeriod(sp);
  const ps = await listPartnersForPanel(user, range, now);
  return (<div>
    {header}
    <PageFeedback sp={sp} />
    {erro && <div className="mb-3"><Feedback kind="warning">{erro} Mostrando este mês.</Feedback></div>}
    <PartnerPeriodFilter base="/admin/parceiros" f={f} />
    {ps.length === 0 ? <EmptyState title="Nenhum parceiro ainda" description="Crie o primeiro: nome, apelido do link e desconto. O link só dá desconto depois de criado e ativo."
      action={<ButtonLink href="/admin/parceiros/novo">Novo parceiro</ButtonLink>} /> : (
      <DataTable caption={`Parceiros — resumo de ${range.label}`}>
        <THead><TH>Parceiro</TH><TH>Situação</TH><TH>Link</TH><TH>Pedidos pagos</TH><TH>Total vendido</TH><TH>Desconto dado</TH></THead>
        <TBody>{ps.map((p) => { const S = PARTNER_STATE[p.state]; return (
          <TR key={p.id}>
            <TD m="title"><Link href={`/admin/parceiros/${p.id}`} className="ui-link font-semibold">{p.name}</Link>
              <span className="block text-xs text-ad-muted">{p.percent}% · clique vale {p.cookieDays} {p.cookieDays === 1 ? "dia" : "dias"}{p.endsAt ? ` · até ${fmtDateTime(p.endsAt)}` : ""}</span></TD>
            <TD m="badge"><Badge tone={S.tone}>{S.label}</Badge></TD>
            <TD label="Link" m="wide"><CopyLink link={partnerLink(env.NEXT_PUBLIC_SITE_URL, p.slug)} /></TD>
            <TD label="Pedidos pagos"><span className="tabular-nums">{p.summary.paidOrders}</span>
              {p.summary.pendingOrders > 0 && <span className="block text-xs text-ad-muted">+ {p.summary.pendingOrders} aguardando pagamento</span>}</TD>
            <TD label="Total vendido"><span className="tabular-nums">{brl(p.summary.soldCents)}</span></TD>
            <TD label="Desconto dado"><span className="tabular-nums">{brl(p.summary.partnerDiscountCents)}</span>
              {p.summary.withCouponOrders > 0 && <span className="block text-xs text-ad-muted">{p.summary.withCouponOrders} com outro cupom no lugar</span>}</TD>
          </TR>); })}</TBody>
      </DataTable>)}
    <p className="mt-4 text-xs text-ad-muted">Pedidos pagos e total vendido contam pela data do pagamento; cancelados e estornados não contam. Total vendido = o que o cliente pagou, com frete. Desconto dado = só os pedidos em que o desconto foi o do parceiro (vale um por pedido, o maior: se o cupom que o cliente digitou dá mais, vale o cupom, e o pedido continua marcado como vindo do parceiro).</p>
  </div>);
}
