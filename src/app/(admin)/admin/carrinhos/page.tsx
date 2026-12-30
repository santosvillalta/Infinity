import Link from "next/link";
import { requireCurrentUser } from "@/lib/auth";
import { hasPermission } from "@/modules/auth/rbac";
import { listSharedCarts } from "@/modules/shared-cart/shared-cart.service";
import { Badge, Button, ButtonLink, Card, EmptyState, PageHeader } from "@/components/admin/ui";
import { CopyButton } from "@/components/admin/shared-cart-share";
import { whatsappHref } from "@/modules/shared-cart/share-message";
import { absoluteUrl } from "@/modules/seo/seo.service";
import { formatBRL } from "@/lib/money";
import { disableSharedCartAction } from "./actions";
import { situation, unavailableText } from "./format";

export const dynamic = "force-dynamic";
export const metadata = { title: "Carrinho para cliente" };

/** R-232: os carrinhos já montados. Vencido ou desligado só pode ser duplicado. */
export default async function SharedCartsPage() {
  const user = await requireCurrentUser();
  const can = hasPermission(user, "shared_carts.write");
  const header = <PageHeader title="Carrinho para cliente" description="Monte o carrinho, gere o link e mande no WhatsApp. O preço e o estoque são sempre os da loja na hora."
    actions={can ? <ButtonLink href="/admin/carrinhos/novo">Novo carrinho</ButtonLink> : undefined} />;
  if (!can) return (<div>{header}<EmptyState title="Sem permissão" description="Os carrinhos por link são só da Administração." /></div>);
  const carts = await listSharedCarts(user);
  return (<div>
    {header}
    {carts.length === 0 ? <EmptyState title="Nenhum carrinho ainda" description="Monte o primeiro: escolha os produtos e gere o link."
      action={<ButtonLink href="/admin/carrinhos/novo">Novo carrinho</ButtonLink>} /> : (
      <ul className="grid max-w-2xl gap-3">{carts.map((c) => {
        const link = absoluteUrl(`/separado/${c.code}`);
        const s = situation(c);
        const warning = c.status === "active" ? unavailableText(c.unavailableCount) : null;
        return (<li key={c.id}><Card className="grid gap-3 p-4">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <Link href={`/admin/carrinhos/${c.id}`} className="ui-link font-semibold">{c.name}</Link>
              <p className="text-sm text-ad-muted">{c.itemCount} {c.itemCount === 1 ? "item" : "itens"} · {formatBRL(c.totalCents)} hoje</p>
              {warning && <p className="mt-1 text-sm font-medium text-ad-warning">{warning}</p>}
            </div>
            <Badge tone={s.tone}>{s.label}</Badge>
          </div>
          <div className="flex flex-wrap gap-2">
            {c.status === "active" && <>
              <CopyButton link={link} />
              <a className="inline-flex min-h-10 items-center rounded-lg bg-emerald-700 px-4 text-sm font-medium text-white" href={whatsappHref(link)} target="_blank" rel="noopener noreferrer">WhatsApp</a>
            </>}
            <ButtonLink variant="secondary" size="sm" href={`/admin/carrinhos/novo?copiar=${c.id}`}>Duplicar</ButtonLink>
            {c.status === "active" && <form action={disableSharedCartAction}><input type="hidden" name="id" value={c.id} /><Button type="submit" variant="ghost" size="sm">Desligar</Button></form>}
          </div>
        </Card></li>);
      })}</ul>)}
  </div>);
}
