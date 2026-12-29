import { requireCurrentUser } from "@/lib/auth";
import { hasPermission } from "@/modules/auth/rbac";
import { getSharedCartForCopy, listOfferOptions } from "@/modules/shared-cart/shared-cart.service";
import { EmptyState, PageHeader } from "@/components/admin/ui";
import { SharedCartBuilder } from "@/components/admin/shared-cart-builder";

export const dynamic = "force-dynamic";
export const metadata = { title: "Novo carrinho" };

export default async function NewSharedCartPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const user = await requireCurrentUser();
  const header = <PageHeader title="Novo carrinho" breadcrumbs={[{ label: "Carrinho para cliente", href: "/admin/carrinhos" }, { label: "Novo" }]} />;
  if (!hasPermission(user, "shared_carts.write")) return (<div>{header}<EmptyState title="Sem permissão" description="Os carrinhos por link são só da Administração." /></div>);
  const copy = (await searchParams).copiar;
  const [offers, from] = await Promise.all([listOfferOptions(user), copy && /^[0-9a-f-]{36}$/i.test(copy) ? getSharedCartForCopy(user, copy).catch(() => null) : null]);
  return (<div>{header}<SharedCartBuilder offers={offers} initialName={from?.name ?? ""} initialItems={from?.items ?? []} /></div>);
}
