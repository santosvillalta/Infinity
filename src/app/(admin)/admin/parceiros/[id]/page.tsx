import Link from "next/link";
import { notFound } from "next/navigation";
import { requireCurrentUser } from "@/lib/auth";
import { NotFoundError } from "@/lib/errors";
import { hasPermission } from "@/modules/auth/rbac";
import { stepUpView } from "@/modules/auth/step-up";
import { env } from "@config/env";
import { getPartnerForPanel } from "@/modules/partners/partners-admin.service";
import { PARTNER_STATE, partnerLink } from "@/modules/partners/partner-rules";
import { orderStatusLabels } from "@config/labels";
import { Badge, BackLink, Button, Card, EmptyState, Feedback, PageHeader, Section, StatCard, StatusBadge } from "@/components/admin/ui";
import { PageFeedback } from "@/components/admin/page-feedback";
import { OpsAction } from "@/components/admin/ops-action";
import { StepUpField } from "@/components/admin/step-up-field";
import { CopyLink, PartnerForm } from "@/components/admin/partner-form";
import { PartnerPreviewArea, PartnerPreviewSlot } from "@/components/admin/partner-preview-area";
import { PartnerLogoUpload } from "@/components/admin/partner-logo-upload";
import { PartnerLogo } from "@/components/store/partner/partner-bits";
import { lookLogo } from "@/modules/partners/partner-look";

import { pausePartnerAction, removePartnerLogoAction, resumePartnerAction, updatePartnerAction } from "../actions";
import { brl, fmtDateTime, partnerToForm } from "../format";
import { PartnerPeriodFilter, partnerPeriod } from "../period";

export const dynamic = "force-dynamic";
export const metadata = { title: "Parceiro" };

const HIST: Record<string, string> = { "partner.created": "Criado", "partner.updated": "Alterado (nome, link, aviso, posições, textos, cor ou logo)", "partner.paused": "Pausado", "partner.resumed": "Reativado",
  "partner.logo.updated": "Logo enviada", "partner.logo.removed": "Logo retirada",
  "coupon.created": "Desconto criado", "coupon.updated": "Desconto ou datas alterados", "coupon.paused": "Desconto pausado", "coupon.resumed": "Desconto reativado" };

/** Detalhe do parceiro: link para copiar, resumo do período, pedidos, histórico; editar, pausar e reativar (salvar e reativar pedem o código). */
export default async function PartnerDetail({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<Record<string, string | undefined>> }) {
  const user = await requireCurrentUser();
  if (!hasPermission(user, "coupons.write")) return (<div><BackLink href="/admin">Painel</BackLink><PageHeader title="Parceiro" /><EmptyState title="Sem permissão" description="Os parceiros são só da Administração." /></div>);
  const [{ id }, sp] = await Promise.all([params, searchParams]);
  const { f, range, erro } = partnerPeriod(sp);
  const p = await getPartnerForPanel(user, id, range).catch((e) => { if (e instanceof NotFoundError) notFound(); throw e; });
  const S = PARTNER_STATE[p.state];
  const logoNow = lookLogo(p.logo, p.logoOptions);
  const hidden = <><input type="hidden" name="id" value={p.id} /><input type="hidden" name="fingerprint" value={p.fingerprint} /></>;
  return (<PartnerPreviewArea>
    <BackLink href="/admin/parceiros">Parceiros</BackLink>
    <PageHeader title={p.name} description={`${p.percent}% de desconto automático · o clique vale ${p.cookieDays} ${p.cookieDays === 1 ? "dia" : "dias"}`}
      meta={<><Badge tone={S.tone}>{S.label}</Badge><span className="text-sm text-ad-muted">{S.hint}</span></>} />
    <PageFeedback sp={sp} />
    <div className="mb-4"><CopyLink link={partnerLink(env.NEXT_PUBLIC_SITE_URL, p.slug)} />
      <p className="mt-1 text-xs text-ad-muted">Também funciona em qualquer página da loja com <code>?parceiro={p.slug}</code> no fim do endereço.</p></div>
    {erro && <div className="mb-3"><Feedback kind="warning">{erro} Mostrando este mês.</Feedback></div>}

    <div className="grid grid-cols-1 gap-5 lg:grid-cols-[minmax(0,1fr)_22rem]">
      <div className="grid min-w-0 content-start gap-5">
        <section aria-label={`Resumo de ${range.label}`}>
          <PartnerPeriodFilter base={`/admin/parceiros/${p.id}`} f={f} />
          <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
            <StatCard label="Pedidos pagos" value={<span className="tabular-nums">{p.summary.paidOrders}</span>} hint={range.label} />
            <StatCard label="Total vendido" value={brl(p.summary.soldCents)} hint="o que os clientes pagaram" />
            <StatCard label="Desconto dado" value={brl(p.summary.partnerDiscountCents)} hint="só onde o desconto foi o do parceiro" />
            <StatCard label="Aguardando pagamento" value={p.summary.pendingOrders} hint="ainda não é venda" />
          </div>
        </section>

        <Section title="Editar" description="Salvar pede o código do aplicativo. Pedidos já feitos não mudam." className="mt-0">
          <PartnerForm action={updatePartnerAction} stepUp={stepUpView(user)} id={p.id} fingerprint={p.fingerprint} initial={partnerToForm(p)} siteUrl={env.NEXT_PUBLIC_SITE_URL} logo={p.logo} />
        </Section>

        <Section title="Logo" description="Aparece no selo da parceria, nos lugares marcados no formulário, só para quem veio pelo link." className="mt-0">
          <div className="grid gap-4 sm:grid-cols-[auto_1fr] sm:items-start">
            {logoNow ? <div className="grid gap-2" data-testid="logo-atual">
              <p className="text-xs text-ad-muted">Como fica, nas duas plaquinhas:</p>
              <div className="store flex flex-wrap items-center gap-3 rounded-lg bg-[#ededea] p-3">
                <PartnerLogo logo={{ ...logoNow, plate: "escura" }} name={p.name} size="banner" fallback={<span className="text-xs">sem imagem</span>} />
                <PartnerLogo logo={{ ...logoNow, plate: "clara" }} name={p.name} size="banner" fallback={<span className="text-xs">sem imagem</span>} />
              </div>
              <form action={removePartnerLogoAction}><input type="hidden" name="id" value={p.id} /><Button type="submit" variant="secondary" size="sm">Tirar logo</Button></form>
            </div> : <p className="text-sm text-ad-muted">Sem logo: o selo mostra o nome do parceiro.</p>}
            <PartnerLogoUpload partnerId={p.id} hasLogo={!!logoNow} />
          </div>
        </Section>

        <Section title="Pedidos que vieram deste link" description="Os 30 mais recentes, de qualquer situação." className="mt-0">
          {p.orders.length === 0 ? <EmptyState title="Nenhum pedido ainda" description="Quando um cliente comprar depois de clicar no link, o pedido aparece aqui." /> : (
            <ul className="grid gap-1 text-sm">{p.orders.map((o) => <li key={o.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 border-b border-ad-line py-2 last:border-b-0">
              <Link className="ui-link font-medium" href={`/admin/pedidos/${o.id}`}>Pedido #{o.number}</Link>
              <StatusBadge value={o.status} dict={orderStatusLabels} />
              <span className="tabular-nums text-ad-ink-2">desconto {brl(o.discountCents)}{o.couponCode ? ` (cupom ${o.couponCode} no lugar)` : ""} · total {brl(o.totalCents)}</span>
              <span className="text-xs text-ad-muted">{fmtDateTime(o.placedAt)}</span>
            </li>)}</ul>)}
        </Section>

        <Section title="Histórico" className="mt-0">
          {p.history.length === 0 && <p className="text-sm text-ad-muted">Nenhuma alteração feita pelo painel ainda.</p>}
          <ol className="grid gap-1 text-sm">{p.history.map((h, i) => <li key={i}><span className="text-ad-muted">{fmtDateTime(h.createdAt)}</span> — {HIST[h.action] ?? h.action} · <span className="text-ad-muted">{h.actorName}</span></li>)}</ol>
        </Section>
      </div>

      {/* no celular, ligar/desligar vem ANTES do formulário (senão o "Pausar" fica no fim da página) */}
      <div className="order-first flex min-w-0 flex-col gap-3 lg:order-none">
        <Card className="p-4 text-sm">
          <p className="text-xs font-semibold uppercase tracking-wide text-ad-muted">Ligar e desligar</p>
          <p className="mt-2">Parceiro não é apagado: os pedidos apontam para ele. Para parar o desconto na hora (inclusive para quem já clicou), <strong>pause</strong>.</p>
        </Card>
        {p.isActive ? <OpsAction action={pausePartnerAction} title="Pausar" submitLabel="Pausar parceiro" actionKey="partner.pause">{hidden}</OpsAction>
          : <OpsAction action={resumePartnerAction} title="Reativar" submitLabel="Reativar parceiro" actionKey="partner.resume" defaultOpen>
            {hidden}<StepUpField stepUp={stepUpView(user)} id="pt-reativar" />
          </OpsAction>}
        <PartnerPreviewSlot />
      </div>
    </div>
  </PartnerPreviewArea>);
}
