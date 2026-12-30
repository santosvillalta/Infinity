import { storeBrandFiles } from "@config/store";
import { notFound } from "next/navigation";
import { requireCurrentUser } from "@/lib/auth";
import { hasPermission } from "@/modules/auth/rbac";
import { getSharedCart } from "@/modules/shared-cart/shared-cart.service";
import { Badge, Button, ButtonLink, Card, EmptyState, PageHeader } from "@/components/admin/ui";
import { ShareMessage } from "@/components/admin/shared-cart-share";
import { absoluteUrl } from "@/modules/seo/seo.service";
import { formatBRL } from "@/lib/money";
import { disableSharedCartAction, rebuildSharedCardAction } from "../actions";
import { situation } from "../format";

export const dynamic = "force-dynamic";
export const metadata = { title: "Link pronto" };

export default async function SharedCartDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requireCurrentUser();
  const { id } = await params;
  if (!hasPermission(user, "shared_carts.write")) return <EmptyState title="Sem permissão" description="Os carrinhos por link são só da Administração." />;
  const c = /^[0-9a-f-]{36}$/i.test(id) ? await getSharedCart(user, id) : null;
  if (!c) notFound();
  const link = absoluteUrl(`/separado/${c.code}`);
  const active = c.status === "active";
  const imagePath = `/separado/${c.code}/imagem/${c.card?.version ?? "0"}`;
  const s = situation(c);
  return (<div className="grid max-w-2xl gap-4">
    <PageHeader title={c.name} breadcrumbs={[{ label: "Carrinho para cliente", href: "/admin/carrinhos" }, { label: c.name }]}
      meta={<Badge tone={s.tone}>{s.label}</Badge>} />
    <p className="text-sm text-ad-muted">{c.items.length} {c.items.length === 1 ? "item" : "itens"} · {formatBRL(c.totalCents)} hoje
      {c.unavailableCount > 0 && ` · ${c.unavailableCount} ${c.unavailableCount === 1 ? "indisponível" : "indisponíveis"}`}</p>
    {active && <>
      <Card className="grid gap-3 p-4">
        <img src={imagePath} alt="Prévia da imagem que aparece no WhatsApp" width={1200} height={630} className="h-auto w-full rounded-lg border border-ad-line" />
        <div className="flex flex-wrap items-center justify-between gap-2">
          <a className="ui-link text-sm font-medium" href={imagePath} download={storeBrandFiles.sharedCartDownloadName}>Baixar imagem</a>
          <form action={rebuildSharedCardAction}><input type="hidden" name="id" value={c.id} /><Button type="submit" variant="secondary" size="sm">Montar imagem de novo</Button></form>
        </div>
      </Card>
      <Card className="p-4"><ShareMessage link={link} /></Card>
    </>}
    <div className="flex flex-wrap gap-2">
      <ButtonLink variant="secondary" size="sm" href={`/admin/carrinhos/novo?copiar=${c.id}`}>Duplicar</ButtonLink>
      {active && <form action={disableSharedCartAction}><input type="hidden" name="id" value={c.id} /><Button type="submit" variant="ghost" size="sm">Desligar</Button></form>}
    </div>
  </div>);
}
