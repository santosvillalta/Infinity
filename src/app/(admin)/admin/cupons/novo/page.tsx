import { requireCurrentUser } from "@/lib/auth";
import { hasPermission } from "@/modules/auth/rbac";
import { stepUpView } from "@/modules/auth/step-up";
import { BackLink, EmptyState, PageHeader } from "@/components/admin/ui";
import { ImpactPanel } from "@/components/admin/impact-panel";
import { CouponForm } from "@/components/admin/coupon-form";
import { createCouponAction } from "../actions";

export const dynamic = "force-dynamic";
export const metadata = { title: "Novo cupom" };

/** Novo cupom (docs/03-funcionalidades/CUPONS_PAINEL.md): o servidor confere as regras e pede o código do aplicativo. */
export default async function NewCouponPage() {
  const user = await requireCurrentUser();
  // r221 (B-6): sem a permissão, a mesma mensagem amigável da lista (o middleware já barra a rota; o serviço recusa de novo)
  if (!hasPermission(user, "coupons.write")) return (<div><PageHeader title="Novo cupom" /><EmptyState title="Sem permissão" description="Os cupons são só da Administração." /></div>);
  return (<div className="max-w-3xl">
    <BackLink href="/admin/cupons">Cupons</BackLink>
    <PageHeader title="Novo cupom" description="Preencha só o que precisa: campo vazio = sem aquele limite. O cupom vale no carrinho assim que for criado e ativo." />
    <div className="mb-5"><ImpactPanel action="coupon.save" /></div>
    <CouponForm action={createCouponAction} stepUp={stepUpView(user)} />
  </div>);
}
