import { requireCurrentUser } from "@/lib/auth";
import { hasPermission } from "@/modules/auth/rbac";
import { stepUpView } from "@/modules/auth/step-up";
import { env } from "@config/env";
import { BackLink, EmptyState, PageHeader } from "@/components/admin/ui";
import { ImpactPanel } from "@/components/admin/impact-panel";
import { PartnerForm } from "@/components/admin/partner-form";
import { PartnerPreviewArea, PartnerPreviewSlot } from "@/components/admin/partner-preview-area";
import { createPartnerAction } from "../actions";
import { EMPTY_PARTNER_FORM } from "../format";

export const dynamic = "force-dynamic";
export const metadata = { title: "Novo parceiro" };

/** Novo parceiro (docs/03-funcionalidades/LINK_PARCEIRO.md §5): o servidor confere as regras e pede o código do aplicativo. */
export default async function NewPartnerPage() {
  const user = await requireCurrentUser();
  if (!hasPermission(user, "coupons.write")) return (<div><PageHeader title="Novo parceiro" /><EmptyState title="Sem permissão" description="Os parceiros são só da Administração." /></div>);
  return (<PartnerPreviewArea>
    <BackLink href="/admin/parceiros">Parceiros</BackLink>
    <PageHeader title="Novo parceiro" description="Nome, apelido do link e desconto. Depois de criar, copie o link e mande para o parceiro." />
    <div className="mb-5"><ImpactPanel action="partner.save" /></div>
    <div className="grid grid-cols-1 gap-5 lg:grid-cols-[minmax(0,1fr)_22rem]">
      <div className="min-w-0"><PartnerForm action={createPartnerAction} stepUp={stepUpView(user)} initial={EMPTY_PARTNER_FORM} siteUrl={env.NEXT_PUBLIC_SITE_URL} /></div>
      <div><PartnerPreviewSlot /></div>
    </div>
  </PartnerPreviewArea>);
}
