import Link from "next/link";
import { SuccessToast } from "@/components/admin/toast";
import { notFound } from "next/navigation";
import { requireCurrentUser } from "@/lib/auth";
import { requirePermission } from "@/modules/auth/rbac";
import { db } from "@/lib/db";
import { formatBRL } from "@/lib/money";
import { estimateMargin, listZeroedOffers, publicOfferPrice } from "@/modules/pricing/pricing.service";
import { Section, Alert, Button, Input, Select, Textarea, FieldLabel, StatCard, Badge, ButtonLink, PageHeader } from "@/components/admin/ui";
import { quickPriceAction, advancedPriceAction, tiersAction } from "../actions";
import { ImpactPanel } from "@/components/admin/impact-panel";
import { StepUpField } from "@/components/admin/step-up-field";
import { stepUpView } from "@/modules/auth/step-up";

const brl = (c: number | null | undefined) => (c == null ? "" : (c / 100).toFixed(2).replace(".", ","));
const dt = (d: Date | null | undefined) => (d ? new Date(d.getTime() - 3 * 3600_000).toISOString().slice(0, 16) : "");

/**
 * Preço de UMA opção de compra (26A.3c — visual). Resumo no topo (preço, margem, referência ML, promoção), depois
 * "Alterar preço" com o painel de impacto, e "Mais opções" recolhido. Mesmas Server Actions e mesmos campos de antes.
 */
export default async function PriceEditPage({ params, searchParams }: { params: Promise<{ offerId: string }>; searchParams: Promise<{ erro?: string; ok?: string; aviso?: string }> }) {
  const user = await requireCurrentUser(); requirePermission(user, "products.write"); const su = stepUpView(user); const { offerId } = await params; const { erro, ok, aviso } = await searchParams;
  const offer = await db.productOffer.findUnique({ where: { id: offerId }, include: { product: { select: { id: true, sku: true, name: true } }, channelPrices: { where: { channel: { code: "site" } }, include: { tiers: { orderBy: { minQty: "asc" } } } }, listings: { select: { externalTitle: true, externalPriceCents: true, externalPromoPriceCents: true } } } });
  if (!offer) notFound();
  const cp = offer.channelPrices[0] ?? null;
  const price = await publicOfferPrice(offer.id);
  // M-3 (revisão do #184): "sem preço" com preço salvo = preço final R$ 0,00 (promoção maior que o preço, ou preço gravado em zero) — diz o motivo
  const zeroed = price ? null : (await listZeroedOffers()).find((z) => z.offerId === offer.id) ?? null;
  const zeroedText = zeroed ? (zeroed.reason === "promotion" ? `preço zerado pela promoção "${zeroed.promotionName ?? "vigente"}"` : "preço gravado em R$ 0,00") : null;
  const canCost = user.permissions.includes("costs.read");
  const margin = cp && canCost ? await estimateMargin(user, { offerId: offer.id }).catch(() => null) : null;
  const ml = offer.listings[0]?.externalPriceCents != null ? (offer.listings[0].externalPromoPriceCents ?? offer.listings[0].externalPriceCents) : null;
  const diff = price && ml ? (price.unitPriceCents - ml) / ml : null;
  const marginTone = margin?.marginRatio == null ? undefined : margin.marginRatio < 0 || margin.belowMinimum ? "danger" as const : margin.marginRatio < 0.15 ? "warning" as const : "success" as const;

  return (<div>
    <PageHeader title={offer.product.name} breadcrumbs={[{ label: "Preços", href: "/admin/precos" }, { label: offer.product.name }]}
      description={`Opção de compra: ${offer.label} · código ${offer.product.sku}`}
      meta={<>{price ? (price.onSale ? <Badge tone="success">em promoção</Badge> : <Badge tone="info">à venda no site</Badge>) : <Badge tone="warning">{zeroedText ? `${zeroedText} — fora da venda` : "sem preço — não vendável"}</Badge>}
        {cp?.isActive === false && <Badge tone="danger">preço desativado</Badge>}</>}
      actions={<ButtonLink href={`/admin/produtos/${offer.product.id}`} variant="secondary" size="sm">Ver produto</ButtonLink>} />
    {erro && <Alert kind="error">{erro}</Alert>}{ok && <SuccessToast text="Preço salvo." />}{aviso && <Alert kind="warn">{aviso}</Alert>}

    <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
      <StatCard accent="var(--ad-c-revenue)" label="Preço atual no site" value={price ? formatBRL(price.unitPriceCents) : "—"}
        hint={price?.onSale ? `regular ${formatBRL(price.regularPriceCents)}` : price ? "preço regular" : zeroedText ? `${zeroedText}: ajuste o preço ou a promoção` : "defina um preço para vender"} tone={price ? undefined : "warning"} />
      <StatCard accent="var(--ad-c-profit)" label="Margem estimada" value={margin?.marginRatio != null ? `${(margin.marginRatio * 100).toFixed(1).replace(".", ",")}%` : "—"} tone={marginTone === "success" ? undefined : marginTone}
        hint={!canCost ? "exige acesso a custos" : margin?.marginRatio == null ? (margin?.alerts[0] ?? "sem custo cadastrado") : `custo ${formatBRL(margin.costPerPackCents!)}${margin.taxCents ? ` + imposto ${formatBRL(margin.taxCents)}` : ""}`} />
      <StatCard accent="var(--ad-c-ml)" label="Mercado Livre (referência)" value={ml != null ? formatBRL(ml) : "—"}
        hint={diff == null ? (ml == null ? "sem anúncio vinculado" : "sem preço no site para comparar") : Math.abs(diff) < 0.005 ? "mesmo preço do site" : `site ${Math.abs(diff * 100).toFixed(0)}% ${diff < 0 ? "mais barato" : "mais caro"} · nunca copiado`} />
      <StatCard accent="var(--ad-c-orders)" label="Faixas por quantidade" value={cp?.tiers.length ?? 0} hint={cp?.wholesalePriceCents ? `atacado ${formatBRL(cp.wholesalePriceCents)} a partir de ${cp.wholesaleMinQty}` : "sem atacado"} />
    </div>
    {margin?.belowMinimum && <p role="note" className="mt-3 rounded-lg border border-ad-danger/25 bg-ad-danger-bg p-3 text-sm text-ad-danger">{margin.alerts.join(" · ")}</p>}

    <Section title="Alterar preço" description="O novo preço vale no site imediatamente. Pedidos já feitos mantêm o preço pago.">
      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.2fr)]">
        <form action={quickPriceAction} className="grid content-start gap-3"><input type="hidden" name="offerId" value={offer.id} />
          <FieldLabel label="Novo preço (R$)" hint={price ? `Hoje: ${formatBRL(price.unitPriceCents)}` : zeroedText ? `Fora da venda: ${zeroedText}` : "Ainda sem preço"}>
            <Input name="price" required inputMode="decimal" placeholder="49,75" defaultValue={brl(cp?.regularPriceCents)} className="text-base font-semibold sm:max-w-48" /></FieldLabel>
          <StepUpField stepUp={su} id="su-preco" /><div><Button type="submit">Salvar preço</Button></div>
        </form>
        <ImpactPanel action="price.set" />
      </div>
    </Section>

    <details className="group mt-6 rounded-xl border border-ad-line bg-ad-raised shadow-[var(--ad-shadow)]">
      <summary className="flex min-h-12 cursor-pointer list-none items-center justify-between gap-2 px-4 text-[15px] font-semibold sm:px-5">
        <span>Mais opções <span className="ml-1 text-xs font-normal text-ad-muted">promocional, atacado, por quantidade</span></span>
        <span aria-hidden className="text-ad-muted transition-transform group-open:rotate-90 motion-reduce:transition-none">›</span></summary>
      <div className="grid gap-6 border-t border-ad-line p-4 sm:p-5">
        <div>
          <h2 className="text-sm font-semibold">Preço promocional e atacado</h2>
          <p className="mb-3 text-xs text-ad-muted">Para campanhas com vários produtos, prefira a <Link href="/admin/promocoes" className="underline">Central de promoções</Link> (prévia de impacto e histórico).</p>
          <div className="mb-3"><ImpactPanel action="price.advanced" /></div>
          <form action={advancedPriceAction} className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3"><input type="hidden" name="offerId" value={offer.id} />
            <FieldLabel label="Preço regular (R$)"><Input name="price" required inputMode="decimal" defaultValue={brl(cp?.regularPriceCents)} /></FieldLabel>
            <FieldLabel label="Preço promocional (R$)"><Input name="promo" inputMode="decimal" defaultValue={brl(cp?.promoPriceCents)} /></FieldLabel>
            <FieldLabel label="Ativo"><Select name="isActive" defaultValue={cp?.isActive === false ? "" : "on"}><option value="on">Sim</option><option value="">Não (não vendável)</option></Select></FieldLabel>
            <FieldLabel label="Promoção começa"><Input name="promoStart" type="datetime-local" defaultValue={dt(cp?.promoStartsAt)} /></FieldLabel>
            <FieldLabel label="Promoção termina"><Input name="promoEnd" type="datetime-local" defaultValue={dt(cp?.promoEndsAt)} /></FieldLabel>
            <div className="hidden lg:block" />
            <FieldLabel label="Preço de atacado (R$)"><Input name="wholesale" inputMode="decimal" defaultValue={brl(cp?.wholesalePriceCents)} /></FieldLabel>
            <FieldLabel label="Atacado a partir de (qtd)"><Input name="wholesaleMin" type="number" min={2} defaultValue={cp?.wholesaleMinQty ?? ""} /></FieldLabel>
            <StepUpField stepUp={su} id="su-preco-opcoes" /><div className="flex items-end"><Button type="submit" variant="secondary">Salvar opções</Button></div>
          </form>
          <p className="mt-2 text-xs text-ad-muted">Horários em São Paulo. Promoção nunca altera o preço regular; tudo fica no histórico.</p>
        </div>
        {cp && <div className="border-t border-ad-line pt-5">
          <h2 className="text-sm font-semibold">Preço por quantidade (faixas)</h2>
          {cp.tiers.length > 0 && <ul className="my-3 flex flex-wrap gap-2">{cp.tiers.map((t) => <li key={t.id} className="rounded-lg border border-ad-line bg-ad-subtle px-3 py-1.5 text-sm">
            <span className="text-ad-muted">a partir de</span> <b className="tabular-nums">{t.minQty}</b> <span className="text-ad-muted">un. →</span> <b className="tabular-nums">{formatBRL(t.unitPriceCents)}</b></li>)}</ul>}
          <div className="mt-2 sm:max-w-md"><ImpactPanel action="price.tiers" compact /></div>
          <form action={tiersAction} className="mt-2 grid gap-2 sm:max-w-md"><input type="hidden" name="offerId" value={offer.id} /><input type="hidden" name="channelPriceId" value={cp.id} />
            <FieldLabel label="Faixas" hint="Uma faixa por linha: quantidade = preço unitário. Cada faixa deve ser mais barata que a anterior.">
              <Textarea name="tiers" rows={3} className="font-mono" placeholder={"5 = 45,00\n10 = 40,00"} defaultValue={cp.tiers.map((t) => `${t.minQty} = ${brl(t.unitPriceCents)}`).join("\n")} /></FieldLabel>
            <StepUpField stepUp={su} id="su-preco-faixas" /><div><Button type="submit" variant="secondary">Salvar faixas</Button></div></form>
        </div>}
      </div>
    </details>
  </div>);
}
