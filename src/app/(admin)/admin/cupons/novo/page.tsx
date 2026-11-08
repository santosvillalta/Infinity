import { requireCurrentUser } from "@/lib/auth";
import { requirePermission } from "@/modules/auth/rbac";
import { stepUpView } from "@/modules/auth/step-up";
import { BackLink, PageHeader } from "@/components/admin/ui";
import { ImpactPanel } from "@/components/admin/impact-panel";
import { CouponForm } from "@/components/admin/coupon-form";
import { createCouponAction } from "../actions";

export const dynamic = "force-dynamic";
export const metadata = { title: "Novo cupom" };

/** Novo cupom (docs/03-funcionalidades/CUPONS_PAINEL.md): o servidor confere as regras e pede o código do aplicativo. */
export default async function NewCouponPage() {
  const user = await requireCurrentUser(); requirePermission(user, "coupons.write");
  return (<div className="max-w-3xl">
    <BackLink href="/admin/cupons">Cupons</BackLink>
    <PageHeader title="Novo cupom" description="Preencha só o que precisa: campo vazio = sem aquele limite. O cupom vale no carrinho assim que for criado e ativo." />
    <div className="mb-5"><ImpactPanel action="coupon.save" /></div>
    <CouponForm action={createCouponAction} stepUp={stepUpView(user)} />
  </div>);
}
