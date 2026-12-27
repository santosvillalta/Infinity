import { ImpactPanel } from "@/components/admin/impact-panel";
import { plural } from "@/lib/pt-format";
import Link from "next/link";
import { notFound } from "next/navigation";
import { requireCurrentUser } from "@/lib/auth";
import { db } from "@/lib/db";
import { NotFoundError } from "@/lib/errors";
import { formatBRL } from "@/lib/money";
import { getProduct, publicationChecklist, missingSentence, storeOpeningOffer } from "@/modules/products/products.service";
import { getProductSummary } from "@/modules/insights/insights.service";
import { listCategories } from "@/modules/categories/categories.service";
import { listBrands } from "@/modules/brands/brands.service";
import { getStock, listMovements } from "@/modules/inventory/inventory.service";
import { movementTypeLabels, productStatusLabels } from "@config/labels";
import { Feedback, PageHeader, Section, StatusBadge, Button, ButtonLink, Input, Select, Textarea, FieldLabel, Card, Badge, EmptyState, DataTable, THead, TH, TBody, TR, TD } from "@/components/admin/ui";
import { PageFeedback } from "@/components/admin/page-feedback";
import { ConfirmButton } from "@/components/admin/confirm-button";
import { StepUpField } from "@/components/admin/step-up-field";
import { stepUpView, type StepUpView } from "@/modules/auth/step-up";
import { ImageDropzone } from "@/components/admin/image-dropzone";
import { ProductVideosSection } from "@/components/admin/product-videos";
import { listVideosForAdmin } from "@/modules/product-videos/product-videos.service";
import { offerPackage } from "@/modules/shipping/offer-package";
import * as A from "../actions";
import { getProductAnalytics, analyticsInput } from "@/modules/analytics/analytics.service";
import { resolveRange } from "@/modules/insights/insights.service";
import { ValidationError } from "@/lib/errors";
import { PeriodFilter, Delta, qs } from "@/components/admin/insights-ui";
import { FunnelView, pct1 } from "@/components/admin/analytics-ui";
import { DEFAULT_WARRANTY_TEXT } from "@config/warranty";

const TABS = [
  { key: "informacoes", label: "Informações" }, { key: "venda", label: "Venda" }, { key: "estoque", label: "Estoque" },
  { key: "fotos", label: "Fotos" }, { key: "medidas", label: "Frete e medidas" }, { key: "seo", label: "Busca (SEO)" },
  { key: "desempenho", label: "Desempenho" },
] as const;
type Tab = (typeof TABS)[number]["key"];
const brl = (c?: number | null) => (c == null ? "" : (c / 100).toFixed(2).replace(".", ","));
const num = (v: number | null | undefined, div: number) => (v == null ? "" : String(v / div).replace(".", ","));
const PESO_ALTO_G = 30_000;
/** R-216: peso legível — 90 g, 1,5 kg, 90 kg */
const pesoTexto = (g: number) => (g >= 1000 ? `${(g / 1000).toLocaleString("pt-BR", { maximumFractionDigits: 3 })} kg` : `${g.toLocaleString("pt-BR")} g`);

export default async function ProductPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ aba?: string; msg?: string; erro?: string; ok?: string; periodo?: string; de?: string; ate?: string }> }) {
  const user = await requireCurrentUser();
  const su = stepUpView(user);   // B1 (revisão do #69, P-2): preço por opção de venda pede o código
  const { id } = await params; const sp = await searchParams;
  const tab: Tab = (TABS.find((t) => t.key === sp.aba)?.key ?? "informacoes");
  let p; try { p = await getProduct(user, id); } catch (e) { if (e instanceof NotFoundError) notFound(); throw e; }
  const [checklist, categories, brands, resumo] = await Promise.all([publicationChecklist(id), listCategories(user), listBrands(user), getProductSummary(user, id)]);
  const falta = missingSentence(checklist);
  const canWrite = user.permissions.includes("products.write");
  const videos = tab === "fotos" && canWrite ? await listVideosForAdmin(user, id) : [];       // vídeos do produto (só na aba Fotos; a tabela é à parte das fotos)
  const H = () => <><input type="hidden" name="$id" value={p.id} /><input type="hidden" name="$tab" value={tab} /></>;

  return (<div>
    <PageHeader title={p.name} breadcrumbs={[{ label: "Produtos", href: "/admin/produtos" }, { label: p.name }]}
      description={`Código ${p.sku}${p.kind === "bundle" ? " · kit" : ""}`}
      actions={<><StatusBadge value={p.status} dict={productStatusLabels} />{p.status === "active" && <ButtonLink href={`/p/${p.slug}`} target="_blank" variant="secondary" size="sm">Ver na loja</ButtonLink>}</>} />
    <PageFeedback sp={sp} />

    {/* resumo operacional (23C.1): só números com fonte real; cada um leva ao detalhe */}
    <section aria-label="Resumo do produto" className="mb-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
      <Card className="p-3"><p className="text-xs text-slate-500">Estoque</p><p className="text-lg font-semibold tabular-nums">{resumo.stock.onHand}</p><p className="text-xs text-slate-500">{resumo.stock.reserved} reservado · {resumo.stock.available} disponível</p></Card>
      <Card className="p-3"><p className="text-xs text-slate-500">Preço atual</p><p className="text-lg font-semibold">{resumo.price ? formatBRL(resumo.price.cents) : "sem preço"}</p>{resumo.price?.offerLabel && <p className="text-xs text-slate-500">{resumo.price.offerLabel}</p>}</Card>
      {resumo.sales ? <>
        <Link href={`/admin/indicadores/itens?periodo=ano&produto=${p.id}`} className="block rounded-lg border border-slate-200 bg-white p-3 hover:border-sky-400 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-600 dark:border-slate-800 dark:bg-slate-900"><p className="text-xs text-slate-500">Unidades vendidas (total)</p><p className="text-lg font-semibold tabular-nums">{resumo.sales.units}</p><p className="text-xs text-sky-800 dark:text-sky-300">ver vendas →</p></Link>
        <Link href={`/admin/indicadores/faturamento?periodo=ano&produto=${p.id}`} className="block rounded-lg border border-slate-200 bg-white p-3 hover:border-sky-400 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-600 dark:border-slate-800 dark:bg-slate-900"><p className="text-xs text-slate-500">Receita (total)</p><p className="text-lg font-semibold tabular-nums">{formatBRL(resumo.sales.revenueCents)}</p><p className="text-xs text-sky-800 dark:text-sky-300">ver vendas →</p></Link>
        <Card className="p-3"><p className="text-xs text-slate-500">Custo e margem</p>{resumo.canSeeCost
          ? <><p className="text-lg font-semibold">{resumo.currentCostCents == null ? "sem custo" : formatBRL(resumo.currentCostCents)}</p><p className="text-xs text-slate-500">{resumo.sales.marginRatio == null ? "margem indisponível" : `margem ${(resumo.sales.marginRatio * 100).toFixed(1).replace(".", ",")}%${resumo.sales.costEstimated ? " (estimada)" : ""}`}</p></>
          : <p className="text-xs text-slate-500">visível só para quem tem acesso a custos</p>}</Card>
      </> : <Card className="p-3 lg:col-span-3"><p className="text-xs text-slate-500">Vendas e receita visíveis só para quem tem acesso ao financeiro.</p></Card>}
    </section>
    {resumo.recentOrders && resumo.recentOrders.length > 0 && <p className="-mt-2 mb-4 text-xs text-slate-500">Pedidos recentes: {resumo.recentOrders.map((r, i) => (
      <span key={r.id}>{i > 0 && ", "}<Link className="underline" href={`/admin/pedidos/${r.orderId}/itens/${r.id}`}>#{String(r.order.number)} ({r.quantity}×)</Link></span>))}</p>}

    {/* checklist de publicação — regras reais (publicationChecklist) */}
    <Card className="mb-4 p-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-sm font-semibold">{p.status === "active" ? "Produto publicado" : falta ? "O que falta para publicar" : "Pronto para publicar"}</h2>
          {p.status !== "active" && falta && <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">Este produto ainda não pode aparecer na loja porque falta: {falta}.</p>}
        </div>
        {canWrite && (p.status === "active" || !falta) && <div className="basis-full"><ImpactPanel action={p.status === "active" ? "product.unpublish" : "product.publish"} /></div>}
        {canWrite && p.status !== "archived" && <div className="basis-full"><p className="mb-1 text-xs font-medium">Arquivar</p><ImpactPanel action="product.archive" compact /></div>}
        {canWrite && <div className="flex flex-wrap gap-2">
          {p.status !== "active" && <form action={A.setStatusAction}><H /><input type="hidden" name="status" value="active" /><Button type="submit" disabled={!!falta} title={falta ? `Falta: ${falta}` : undefined}>Publicar na loja</Button></form>}
          {p.status === "active" && <form action={A.setStatusAction}><H /><input type="hidden" name="status" value="inactive" /><ConfirmButton message="Tirar o produto da loja? Ele continua cadastrado e pode ser publicado de novo.">Tirar da loja</ConfirmButton></form>}
          {p.status === "inactive" && <form action={A.setStatusAction}><H /><input type="hidden" name="status" value="draft" /><Button type="submit" variant="secondary">Voltar a rascunho</Button></form>}
          {p.status !== "archived" && <form action={A.setStatusAction}><H /><input type="hidden" name="status" value="archived" /><ConfirmButton message="Arquivar este produto? Ele sai do catálogo, mas o histórico de vendas é mantido.">Arquivar</ConfirmButton></form>}
        </div>}
      </div>
      <ul className="mt-3 grid gap-x-6 gap-y-1 text-sm sm:grid-cols-2">
        {checklist.map((c) => (
          <li key={c.key} className="flex flex-wrap items-center gap-x-2">
            <span aria-hidden="true" className={c.ok ? "text-emerald-700" : c.required ? "text-red-700" : "text-amber-700"}>{c.ok ? "✓" : c.required ? "✕" : "!"}</span>
            <span>{c.label}<span className="sr-only">{c.ok ? ": ok" : c.required ? ": pendente, obrigatório" : ": recomendado"}</span></span>
            {!c.ok && <Link href={`?aba=${c.tab}`} className="text-xs text-sky-800 underline underline-offset-2 dark:text-sky-300">{c.required ? "resolver" : "recomendado"}</Link>}
            {/* texto provisório: diz qual campo e qual texto o cliente veria */}
            {!c.ok && c.key === "placeholder" && <span className="basis-full pl-5 text-xs text-amber-800 dark:text-amber-300">{c.hint}</span>}
          </li>
        ))}
      </ul>
    </Card>

    <nav aria-label="Seções do produto" className="mb-4 flex gap-1 overflow-x-auto border-b border-slate-200 dark:border-slate-800">
      {TABS.map((t) => (
        <Link key={t.key} href={`?aba=${t.key}`} aria-current={tab === t.key ? "page" : undefined}
          className={`whitespace-nowrap border-b-2 px-3 py-2 text-sm ${tab === t.key ? "border-sky-600 font-medium text-sky-900 dark:text-sky-100" : "border-transparent text-slate-600 hover:text-slate-900 dark:text-slate-400"}`}>
          {t.label}{checklist.some((c) => c.tab === t.key && c.required && !c.ok) && <span className="ml-1 text-red-700" aria-label="(pendente)">•</span>}
        </Link>))}
    </nav>

    {tab === "desempenho" && <DesempenhoTab productId={p.id} user={user} sp={sp} />}

    {tab === "informacoes" && <Section title="Informações do produto">
      <form action={A.updateProductAction} className="grid gap-4 md:grid-cols-2"><H /><input type="hidden" name="$checks" value="isFeatured,needsReview" />
        {canWrite && p.status === "active" && <div className="md:col-span-2"><ImpactPanel action="product.edit_live" compact /></div>}
        <FieldLabel label="Nome"><Input name="name" required defaultValue={p.name} disabled={!canWrite} /></FieldLabel>
        <FieldLabel label="Código (SKU)" hint="Não muda depois de criado: é a referência do histórico."><Input value={p.sku} disabled readOnly /></FieldLabel>
        <FieldLabel label="Categoria"><Select name="categoryId" defaultValue={p.categoryId ?? ""} disabled={!canWrite}><option value="">— sem categoria —</option>{categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</Select></FieldLabel>
        <FieldLabel label="Marca"><Select name="brandId" defaultValue={p.brandId ?? ""} disabled={!canWrite}><option value="">— sem marca —</option>{brands.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}</Select></FieldLabel>
        <FieldLabel label="Resumo" className="md:col-span-2" hint="Uma frase que aparece junto do preço."><Input name="shortDescription" defaultValue={p.shortDescription ?? ""} disabled={!canWrite} /></FieldLabel>
        <FieldLabel label="Descrição" className="md:col-span-2"><Textarea name="descriptionHtml" rows={6} defaultValue={p.descriptionHtml ?? ""} disabled={!canWrite} /></FieldLabel>
        <FieldLabel label="Especificações técnicas" className="md:col-span-2"><Textarea name="technicalHtml" rows={4} defaultValue={p.technicalHtml ?? ""} disabled={!canWrite} /></FieldLabel>
        <FieldLabel label="Como é vendido"><Select name="saleMode" defaultValue={p.saleMode} disabled={!canWrite}><option value="both">Compra direta e orçamento</option><option value="direct">Só compra direta</option><option value="quote">Só orçamento</option></Select></FieldLabel>
        <FieldLabel label="Garantia (vazio = texto padrão da loja)" hint={`Padrão: ${DEFAULT_WARRANTY_TEXT}.`}><Input name="warrantyText"defaultValue={p.warrantyText ?? ""} disabled={!canWrite} /></FieldLabel>
        <div className="flex flex-wrap gap-6 text-sm md:col-span-2">
          <label className="flex items-center gap-2"><input type="checkbox" name="isFeatured" defaultChecked={p.isFeatured} disabled={!canWrite} className="h-4 w-4" /> Destaque na página inicial</label>
          <label className="flex items-center gap-2"><input type="checkbox" name="needsReview" defaultChecked={p.needsReview} disabled={!canWrite} className="h-4 w-4" /> Precisa de revisão (impede publicar)</label>
        </div>
        {/* 2ª revisão do #69 (N-3): produto PUBLICADO — trocar a categoria pede o código (a promoção da categoria vale na hora) */}
        {/* 3ª revisão do #69 (R3-4): a categoria pede o código em qualquer situação do produto */}
        {canWrite && <div className="grid gap-2 md:col-span-2"><ImpactPanel action="product.category" compact /><StepUpField stepUp={su} id="su-produto-categoria" /><p className="text-xs text-ad-muted">Só pede o código se a categoria mudar.</p></div>}
        {canWrite && <div className="md:col-span-2"><Button type="submit">Salvar informações</Button> <span className="ml-2 text-xs text-slate-500">Pode salvar incompleto: o produto só é publicado quando o checklist estiver completo.</span></div>}
      </form>
    </Section>}

    {tab === "venda" && <VendaTab p={p} canWrite={canWrite} H={H} su={su} />}
    {tab === "estoque" && <EstoqueTab productId={p.id} kind={p.kind} stockMin={p.stockMin} canAdjust={user.permissions.includes("inventory.write")} user={user} H={H} />}

    {tab === "fotos" && <><Section title="Fotos" description="A primeira foto marcada como principal aparece no catálogo. JPG, PNG ou WEBP, até 5 MB cada.">
      {p.images.length === 0 && <EmptyState title="Nenhuma foto ainda" description="A foto é obrigatória para publicar." />}
      <ul className="mb-4 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
        {p.images.map((img, i) => (
          <li key={img.id} className="rounded-lg border border-slate-200 p-2 text-xs dark:border-slate-800">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={img.url} alt={img.alt ?? `Foto ${i + 1} de ${p.name}`} className="aspect-square w-full rounded object-cover" />
            <div className="mt-2 flex items-center justify-between gap-1">
              {img.isPrimary ? <Badge tone="success">Principal</Badge> : canWrite ? <form action={A.setPrimaryImageAction}><H /><input type="hidden" name="imageId" value={img.id} /><Button size="sm" variant="ghost" type="submit">Tornar principal</Button></form> : <span />}
              {canWrite && <div className="flex gap-1">
                <form action={A.moveImageAction}><H /><input type="hidden" name="imageId" value={img.id} /><input type="hidden" name="dir" value="up" /><Button size="sm" variant="ghost" type="submit" disabled={i === 0} aria-label={`Mover foto ${i + 1} para antes`}>↑</Button></form>
                <form action={A.moveImageAction}><H /><input type="hidden" name="imageId" value={img.id} /><input type="hidden" name="dir" value="down" /><Button size="sm" variant="ghost" type="submit" disabled={i === p.images.length - 1} aria-label={`Mover foto ${i + 1} para depois`}>↓</Button></form>
              </div>}
            </div>
            {canWrite && <form action={A.removeImageAction} className="mt-1"><H /><input type="hidden" name="imageId" value={img.id} /><ConfirmButton size="sm" message="Remover esta foto?">Remover</ConfirmButton></form>}
          </li>))}
      </ul>
      {canWrite && <ImageDropzone productId={p.id} />}
    </Section>
    {canWrite && <ProductVideosSection productId={p.id} videos={videos} canWrite={canWrite} H={H} />}</>}

    {tab === "medidas" && <Section title="Frete e medidas" description="Medidas do produto já embalado, por unidade vendida. Usadas para calcular o frete. Peça muito leve vendida em pacote (menos de 1 g por unidade): deixe o peso em branco e preencha o peso e as medidas do pacote na aba Venda.">
      <form action={A.updateProductAction} className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4"><H />
        {canWrite && p.status === "active" && <div className="sm:col-span-2 lg:col-span-4"><ImpactPanel action="product.edit_live" compact /></div>}
        <FieldLabel label="Peso (kg)" hint="Ex.: 0,250 para 250 g"><Input name="weightKg" inputMode="decimal" defaultValue={num(p.weightGrams, 1000)} disabled={!canWrite} /></FieldLabel>
        <FieldLabel label="Altura (cm)"><Input name="heightCm" inputMode="decimal" defaultValue={num(p.heightMm, 10)} disabled={!canWrite} /></FieldLabel>
        <FieldLabel label="Largura (cm)"><Input name="widthCm" inputMode="decimal" defaultValue={num(p.widthMm, 10)} disabled={!canWrite} /></FieldLabel>
        <FieldLabel label="Comprimento (cm)"><Input name="lengthCm" inputMode="decimal" defaultValue={num(p.lengthMm, 10)} disabled={!canWrite} /></FieldLabel>
        <FieldLabel label="Prazo para despachar (dias úteis)" hint="Vazio = prazo padrão da loja"><Input name="leadTimeDays" type="number" min={1} defaultValue={p.leadTimeDays ?? ""} disabled={!canWrite} /></FieldLabel>
        {canWrite && <div className="flex items-end sm:col-span-2 lg:col-span-3"><Button type="submit">Salvar medidas</Button></div>}
      </form>
      <p className="mt-3 text-xs text-slate-500">Para conferir o valor do frete com essas medidas, use <Link href="/admin/frete#testar" className="underline">Frete → Testar frete</Link>.</p>
    </Section>}

    {tab === "seo" && <>
      <Section title="Como aparece no Google" description="Opcional. Sem preenchimento, usamos o nome e o resumo do produto.">
        <form action={A.updateProductAction} className="grid gap-4 md:grid-cols-2"><H />
          <FieldLabel label="Endereço da página" hint="Só letras minúsculas, números e hífen."><Input name="slug" defaultValue={p.slug} pattern="[a-z0-9-]+" disabled={!canWrite} /></FieldLabel>
          <FieldLabel label="Título para buscadores"><Input name="seoTitle" defaultValue={p.seoTitle ?? ""} maxLength={70} disabled={!canWrite} /></FieldLabel>
          <FieldLabel label="Descrição para buscadores" className="md:col-span-2"><Input name="seoDescription" defaultValue={p.seoDescription ?? ""} maxLength={160} disabled={!canWrite} /></FieldLabel>
          <FieldLabel label="Palavras-chave"><Input name="seoKeywords" defaultValue={p.seoKeywords ?? ""} disabled={!canWrite} /></FieldLabel>
          <FieldLabel label="Endereço canônico (avançado)" hint="Deixe vazio, salvo orientação de SEO."><Input name="canonicalUrl" defaultValue={p.canonicalUrl ?? ""} disabled={!canWrite} /></FieldLabel>
          {canWrite && <div className="md:col-span-2"><Button type="submit">Salvar</Button></div>}
        </form>
        <div className="mt-4 rounded-md border border-slate-200 p-3 text-sm dark:border-slate-800" aria-label="Prévia no buscador">
          <p className="text-xs text-slate-500">Prévia no buscador</p>
          <p className="text-sky-800 dark:text-sky-300">{p.seoTitle || p.name}</p>
          <p className="text-xs text-emerald-800 dark:text-emerald-300">…/p/{p.slug}</p>
          <p className="text-xs text-slate-600 dark:text-slate-400">{p.seoDescription || p.shortDescription || "Sem descrição — o buscador escolherá um trecho da página."}</p>
        </div>
      </Section>
      <Section title="Identificadores externos" description="Códigos usados no Mercado Livre ou em planilhas antigas que apontam para este produto (usados na importação de vendas).">
        <ul className="mb-3 space-y-1 text-sm">{p.aliases.map((a) => (
          <li key={a.alias} className="flex flex-wrap items-center gap-2 border-b border-slate-100 py-1 dark:border-slate-800"><span className="font-mono text-xs">{a.alias}</span>
            <Badge tone={a.status === "resolved" ? "success" : "warning"}>{a.status === "resolved" ? "confirmado" : "a confirmar"}</Badge>
            {canWrite && <form action={A.removeAliasAction} className="ml-auto"><H /><input type="hidden" name="alias" value={a.alias} /><ConfirmButton size="sm" message="Remover este identificador?">Remover</ConfirmButton></form>}</li>))}
          {p.aliases.length === 0 && <li className="text-slate-500">Nenhum.</li>}</ul>
        {canWrite && <div className="mb-3"><ImpactPanel action="alias.change" compact /></div>}
        {canWrite && <form action={A.addAliasAction} className="flex flex-wrap items-end gap-2"><H /><FieldLabel label="Novo identificador"><Input name="alias" required /></FieldLabel><input type="hidden" name="source" value="manual" /><Button type="submit" variant="secondary">Adicionar</Button></form>}
      </Section>
    </>}
  </div>);
}

type Prod = Awaited<ReturnType<typeof getProduct>>;

async function VendaTab({ p, canWrite, H, su }: { p: Prod; canWrite: boolean; H: () => React.ReactNode; su: StepUpView }) {
  const site = await db.salesChannel.findUniqueOrThrow({ where: { code: "site" } });
  const prices = await db.channelPrice.findMany({ where: { productId: p.id, channelId: site.id } });
  const comps = p.kind === "bundle" ? await db.product.findMany({ where: { kind: "simple", deletedAt: null, id: { not: p.id } }, select: { id: true, sku: true, name: true }, orderBy: { name: "asc" } }) : [];
  // em qual opção a página do produto e o Google abrem HOJE (a mesma regra da loja — `offerForGoogle`) e qual é a 1ª à venda da lista
  const abre = p.offers.some((o) => o.isActive) ? await storeOpeningOffer(p.id) : null;
  const primeira = p.offers.find((o) => o.isActive);
  // setas (pedido do dono, 10/11 — OPCAO_PADRAO_PAINEL.md): cada botão leva a vizinha de AGORA; se a ordem mudar em outra tela, o servidor recusa
  const Seta = ({ i, dir }: { i: number; dir: "up" | "down" }) => { const o = p.offers[i]!; const viz = p.offers[dir === "up" ? i - 1 : i + 1];
    return (<form action={A.moveOfferAction}><H /><input type="hidden" name="offerId" value={o.id} /><input type="hidden" name="dir" value={dir} /><input type="hidden" name="swapWith" value={viz?.id ?? ""} />
      <Button size="sm" variant="secondary" type="submit" disabled={!viz} className="w-11 text-base" aria-label={`${dir === "up" ? "Subir" : "Descer"} “${o.label}”`}>{dir === "up" ? "↑" : "↓"}</Button></form>); };
  return (<>
    <Section title="Opções de venda e preços" description="Cada opção é uma forma de vender (ex.: 100 unidades). O preço vale para a loja própria; o Mercado Livre tem preço separado. A ordem da lista é a da página do produto: a primeira à venda com preço é a que aparece selecionada e a que vai para o Google Shopping.">
      {/* painel de impacto do preço (o mesmo da tela Preços — setChannelPrice) e da opção de venda */}
      {canWrite && <div className="mb-3 grid gap-2 md:grid-cols-2"><ImpactPanel action="price.set" /><div className="grid content-start gap-2">{p.offers.length > 1 && <ImpactPanel action="offer.order" compact />}<ImpactPanel action="offer.toggle" compact /><ImpactPanel action="offer.rename" compact /><ImpactPanel action="offer.add" compact /></div></div>}
      {/* a página não abre na 1ª da lista (a de cima sem preço, ou ordem ainda não escolhida aqui): diz onde abre e como mudar */}
      {primeira && abre?.id !== primeira.id && <Feedback kind="warning">{abre
        ? <>Hoje a página do produto e o Google Shopping abrem em “{abre.label}”, e não na primeira opção à venda da lista. Isso acontece quando a de cima está sem preço ou quando a ordem ainda não foi escolhida aqui.{canWrite && <> Use as setas para pôr em cima a opção que deve aparecer primeiro: quando a de cima muda, a página passa a abrir nela (se ela já está em cima, desça e suba de novo).</>}</>
        : <>Nenhuma opção à venda tem preço no site: o produto aparece sem preço na loja.</>}</Feedback>}
      <DataTable caption="Opções de venda">
        <THead>{canWrite && p.offers.length > 1 && <TH>Ordem</TH>}<TH>Opção</TH><TH>Unidades</TH><TH>Mín. por pedido</TH><TH>Preço no site</TH><TH>Situação</TH></THead>
        <TBody>{p.offers.map((o, i) => { const cp = prices.find((x) => x.offerId === o.id);
          return (<TR key={o.id}>
            {canWrite && p.offers.length > 1 && <TD label="Ordem"><div className="flex gap-1"><Seta i={i} dir="up" /><Seta i={i} dir="down" /></div></TD>}
            <TD label="Opção"><span className="font-medium">{o.label}</span>
              {/* Arq 41: renomear a opção (só o nome; preço, unidades e estoque não mudam). <details> abre por clique/toque/teclado — nada de hover */}
              {canWrite && <details className="mt-1 text-xs"><summary className="cursor-pointer text-ad-muted underline">Renomear</summary>
                <form action={A.renameOfferAction} className="mt-1 flex flex-wrap items-center gap-1"><H /><input type="hidden" name="offerId" value={o.id} />
                  <label className="sr-only" htmlFor={`rotulo-${o.id}`}>Novo nome da opção {o.label}</label>
                  <Input id={`rotulo-${o.id}`} name="label" required maxLength={60} defaultValue={o.label} className="w-52" />
                  <Button size="sm" type="submit" variant="secondary">Salvar nome</Button></form>
                <p className="mt-1 text-ad-muted"><b>Esta opção vende {o.packQty.toLocaleString("pt-BR")} {o.packQty === 1 ? "unidade" : "unidades"} por pacote.</b> O nome é o que o cliente lê como quantidade: se citar outro número, é recusado. Preço, unidades e estoque ficam como estão.</p></details>}
              {abre?.id === o.id && <span className="ml-1.5"><Badge tone="info">Aparece primeiro</Badge></span>}
              {abre?.id === o.id && <span className="block text-xs text-slate-500">A página do produto abre nesta opção e é ela que vai para o Google.</span>}
            </TD>
            <TD label="Unidades">{o.packQty}</TD>
            <TD label="Mín. por pedido">{o.minQty}{o.qtyStep > 1 && <span className="text-xs text-slate-500"> (de {o.qtyStep} em {o.qtyStep})</span>}</TD>
            {/* celular: a célula ocupa a largura toda do cartão (m="wide") e o formulário quebra linha — antes o botão "Salvar" ficava cortado na borda direita (390 px) */}
            <TD label="Preço no site" m="wide">{canWrite ? (
              <form action={A.setOfferPriceAction} className="flex flex-wrap items-center gap-1 md:flex-nowrap max-md:[&_input[name=stepUpCode]]:order-last max-md:[&_input[name=stepUpCode]]:basis-full"><H /><input type="hidden" name="offerId" value={o.id} />
                <label className="sr-only" htmlFor={`preco-${o.id}`}>Preço de {o.label}</label>
                <Input id={`preco-${o.id}`} name="price" inputMode="decimal" placeholder="0,00" defaultValue={brl(cp?.regularPriceCents)} className="w-28" />
                <StepUpField stepUp={su} id={`su-preco-${o.id}`} compact />
                <Button size="sm" type="submit" variant="secondary">Salvar</Button></form>)
              : (cp ? formatBRL(cp.regularPriceCents) : "—")}
              {cp?.promoPriceCents != null && <span className="block text-xs text-slate-500">promocional {formatBRL(cp.promoPriceCents)}</span>}
            </TD>
            <TD label="Situação"><Badge tone={o.isActive ? "success" : "neutral"}>{o.isActive ? "À venda" : "Desativada"}</Badge>
              {canWrite && <form action={A.toggleOfferAction} className="inline"><H /><input type="hidden" name="offerId" value={o.id} /><input type="hidden" name="isActive" value={String(!o.isActive)} /><Button size="sm" variant="link" type="submit">{o.isActive ? "desativar" : "reativar"}</Button></form>}
            </TD></TR>); })}</TBody>
      </DataTable>
      <p className="mt-2 text-xs text-slate-500">Promocional com data, atacado e preço por quantidade: <Link href={`/admin/precos`} className="underline">Preços</Link>. Toda alteração fica no histórico.</p>
      {canWrite && <form action={A.addOfferAction} className="mt-4 flex flex-wrap items-end gap-2"><H />
        <FieldLabel label="Nova opção"><Input name="label" required placeholder="Ex.: 500 unidades" /></FieldLabel>
        <FieldLabel label="Unidades por opção"><Input name="packQty" type="number" min={1} required className="w-28" /></FieldLabel>
        <FieldLabel label="Mín. por pedido"><Input name="minQty" type="number" min={1} defaultValue={1} className="w-24" /></FieldLabel>
        <Button type="submit" variant="secondary">Criar opção</Button></form>}
    </Section>
    {/* R-216 (PESO_DO_PACOTE.md): peça muito leve vendida em pacote — o frete usa o peso e as medidas do pacote inteiro, quando preenchidos */}
    {p.offers.length > 0 && <Section title="Peso e medidas do pacote (opcional)" description="Para peça muito leve vendida em pacote (ex.: 1.000 pixels = 90 g). Informe o pacote inteiro, como vai na caixa. Em branco, o frete usa o peso da unidade (aba Frete e medidas) vezes o tamanho do pacote.">
      {canWrite && <div className="mb-3"><ImpactPanel action="offer.package" compact /></div>}
      <ul className="grid gap-3">{p.offers.map((o) => { const v = offerPackage({ ...o, product: p });
        const usa = !v ? "sem peso e medidas: o frete desta opção não é calculado" : v.source === "package" ? `o peso do pacote, ${pesoTexto(v.weightGrams)}` : `o peso da unidade × ${o.packQty.toLocaleString("pt-BR")} = ${pesoTexto(v.weightGrams)}`;
        return (<li key={o.id} className="rounded-lg border border-slate-200 p-3 dark:border-slate-800">
          <p className="text-sm font-medium">{o.label}{!o.isActive && <span className="ml-1.5 text-xs font-normal text-slate-500">(desativada)</span>}</p>
          {/* r224 B-6c: peso acima de 30 kg (limite usual das transportadoras) pede conferência — costuma ser o peso da unidade × um pacote grande */}
          <p className={`mt-0.5 text-xs ${v && v.weightGrams <= PESO_ALTO_G ? "text-slate-600 dark:text-slate-400" : "text-amber-800 dark:text-amber-300"}`}>Hoje o frete usa: {usa}.{v && v.weightGrams > PESO_ALTO_G && <> Peso alto: confira o peso da unidade ou preencha o pacote abaixo.</>}</p>
          {canWrite ? <form action={A.setOfferPackageAction} className="mt-2 grid grid-cols-2 items-end gap-2 sm:grid-cols-5"><H /><input type="hidden" name="offerId" value={o.id} />
            <FieldLabel label="Peso do pacote (g)"><Input name="packageWeightGrams" inputMode="numeric" defaultValue={o.packageWeightGrams ?? ""} /></FieldLabel>
            <FieldLabel label="Altura (cm)"><Input name="packageHeightCm" inputMode="decimal" defaultValue={num(o.packageHeightMm, 10)} /></FieldLabel>
            <FieldLabel label="Largura (cm)"><Input name="packageWidthCm" inputMode="decimal" defaultValue={num(o.packageWidthMm, 10)} /></FieldLabel>
            <FieldLabel label="Comprimento (cm)"><Input name="packageLengthCm" inputMode="decimal" defaultValue={num(o.packageLengthMm, 10)} /></FieldLabel>
            <Button type="submit" variant="secondary" aria-label={`Salvar o pacote de “${o.label}”`}>Salvar</Button></form>
            : o.packageWeightGrams != null && <p className="mt-1 text-xs">Pacote: {pesoTexto(o.packageWeightGrams)}, {num(o.packageHeightMm, 10)} × {num(o.packageWidthMm, 10)} × {num(o.packageLengthMm, 10)} cm</p>}
        </li>); })}</ul>
    </Section>}
    {p.kind === "bundle" && <Section title="Composição do kit" description="Quais peças formam o kit e quantas de cada. Informe somente quando a composição estiver confirmada.">
      {p.bundleItems.length === 0 && <EmptyState title="Composição ainda não informada" description="Sem ela o kit não pode ser publicado nem ter custo calculado." />}
      <ul className="mb-3 space-y-1 text-sm">{p.bundleItems.map((b) => (
        <li key={b.componentProductId} className="flex items-center gap-2 border-b border-slate-100 py-1 dark:border-slate-800">
          <span>{b.quantity} × {b.component.name} <span className="font-mono text-xs text-slate-500">{b.component.sku}</span></span>
          {canWrite && <form action={A.removeBundleComponentAction} className="ml-auto flex items-center gap-1"><H /><input type="hidden" name="componentProductId" value={b.componentProductId} /><StepUpField stepUp={su} id={`su-kit-${b.componentProductId}`} compact /><ConfirmButton size="sm" message="Remover esta peça do kit?">Remover</ConfirmButton></form>}
        </li>))}</ul>
      {canWrite && <div className="mb-3"><ImpactPanel action="bundle.change" compact /></div>}
      {canWrite && <form action={A.addBundleComponentAction} className="flex flex-wrap items-end gap-2"><H />
        <FieldLabel label="Peça"><Select name="componentProductId" required defaultValue=""><option value="" disabled>Escolha…</option>{comps.map((c) => <option key={c.id} value={c.id}>{c.name} ({c.sku})</option>)}</Select></FieldLabel>
        <FieldLabel label="Quantidade no kit"><Input name="quantity" type="number" min={1} defaultValue={1} className="w-24" /></FieldLabel>
        <StepUpField stepUp={su} id="su-kit-novo" compact />
        <Button type="submit" variant="secondary">Adicionar ao kit</Button></form>}
    </Section>}
  </>);
}

async function EstoqueTab({ productId, kind, stockMin, canAdjust, user, H }: { productId: string; kind: string; stockMin: number; canAdjust: boolean; user: Parameters<typeof listMovements>[0]; H: () => React.ReactNode }) {
  const [s, movs] = await Promise.all([getStock(productId), listMovements(user, productId, 15)]);
  const derivado = s.source === "from_components";
  return (<>
    <div className="grid gap-3 sm:grid-cols-4">
      {[["Em estoque", s.onHand], ["Reservado para pedidos", s.reserved], ["Disponível para vender", s.available], ["Alerta abaixo de", stockMin]].map(([l, v]) => (
        <Card key={String(l)} className="p-4"><p className="text-xs text-slate-500">{l}</p><p className="mt-1 text-2xl font-semibold tabular-nums">{String(v)}</p></Card>))}
    </div>
    {s.available <= stockMin && <p className="mt-2 text-sm text-amber-800 dark:text-amber-300">Estoque no mínimo ou abaixo.</p>}
    {derivado ? <Section title="Estoque do kit" description="Calculado pelas peças que o compõem — ajuste o estoque de cada peça.">
      <ul className="text-sm">{(s.components ?? []).map((c) => <li key={c.productId}>{c.quantityPerKit} × {c.sku}: {plural(c.available, "disponível", "disponíveis")}</li>)}</ul>
    </Section> : canAdjust && <Section title="Ajustar estoque" description="Cada ajuste vira um registro no histórico — nada é apagado.">
      <form action={A.adjustStockAction} className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4"><H />
        <div className="sm:col-span-2 lg:col-span-4"><ImpactPanel action="inventory.adjust" /></div>
        <FieldLabel label="Tipo"><Select name="kind" defaultValue="entrada">
          <option value="entrada">Entrada (chegou mercadoria)</option><option value="saida">Saída (perda, uso, amostra)</option><option value="correcao">Correção (contei e o certo é…)</option></Select></FieldLabel>
        <FieldLabel label="Quantidade" hint="Na correção, informe o total contado."><Input name="quantity" type="number" min={0} required /></FieldLabel>
        <FieldLabel label="Motivo"><Input name="reason" required minLength={3} placeholder="Ex.: compra do fornecedor" /></FieldLabel>
        <FieldLabel label="Observação (opcional)"><Input name="note" /></FieldLabel>
        <div className="sm:col-span-2 lg:col-span-4"><Button type="submit">Registrar ajuste</Button></div>
      </form>
    </Section>}
    <Section title="Últimas movimentações">
      <DataTable caption="Movimentações de estoque">
        <THead><TH>Quando</TH><TH>Tipo</TH><TH>Quantidade</TH><TH>Motivo</TH></THead>
        <TBody>{movs.map((m) => (<TR key={m.id}>
          <TD label="Quando"><span className="text-xs">{m.createdAt.toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo", dateStyle: "short", timeStyle: "short" })}</span></TD>
          <TD label="Tipo">{movementTypeLabels[m.type] ?? "Movimento"}</TD>
          <TD label="Quantidade"><span className={m.quantity < 0 ? "text-red-700" : "text-emerald-700"}>{m.quantity > 0 ? "+" : ""}{m.quantity}</span></TD>
          <TD label="Motivo"><span className="text-xs">{m.note ?? "—"}</span></TD></TR>))}</TBody>
      </DataTable>
      {movs.length === 0 && <EmptyState title="Nenhuma movimentação" description={kind === "bundle" ? "Kits usam o estoque das peças." : "Registre a primeira entrada acima."} />}
      <p className="mt-2 text-xs text-slate-500">Histórico completo e estornos em <Link href={`/admin/estoque/${productId}`} className="underline">Estoque</Link>.</p>
    </Section>
  </>);
}

/**
 * Desempenho do produto (Etapa 23C.2): "muita gente olha? coloca no carrinho? desiste onde? compra? está melhor que antes?"
 * Funil do produto (site), vendas de todos os canais, estoque e período anterior. Tudo leva ao detalhe.
 */
async function DesempenhoTab({ productId, user, sp }: { productId: string; user: Parameters<typeof getProductAnalytics>[0]; sp: Record<string, string | undefined> }) {
  let f = analyticsInput.parse({ periodo: sp.periodo, de: sp.de, ate: sp.ate }); let erro: string | null = null;
  try { resolveRange(f); } catch (e) { if (!(e instanceof ValidationError)) throw e; erro = e.message; f = analyticsInput.parse({}); }
  const a = await getProductAnalytics(user, productId, f);
  const per = { periodo: f.periodo, de: f.de, ate: f.ate };
  const c = a.current, pv = a.previous;
  const Item = ({ label, value, href, children }: { label: string; value: string; href?: string; children?: React.ReactNode }) => {
    const body = <><p className="text-xs text-slate-500">{label}</p><p className="mt-1 text-lg font-semibold tabular-nums">{value}</p>{children}</>;
    return href ? <Link href={href} className="block rounded-lg border border-slate-200 bg-white p-3 hover:border-sky-400 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-600 dark:border-slate-800 dark:bg-slate-900">{body}</Link> : <Card className="p-3">{body}</Card>;
  };
  return (<>
    {erro && <Feedback kind="error">{erro}</Feedback>}
    <PeriodFilter base={`/admin/produtos/${productId}`} f={{ ...f, aba: "desempenho" } as never} />
    <section aria-label="Desempenho do produto" className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
      <Item label="Sessões que viram o produto" value={String(c.funnel.steps[0].sessions)} href={`/admin/analytics/etapa/view${qs({ ...per, produto: productId })}`}><Delta cur={c.funnel.steps[0].sessions} prev={pv.funnel.steps[0].sessions} /></Item>
      <Item label="Adicionaram ao carrinho" value={`${c.funnel.steps[1].sessions} · ${pct1(c.funnel.steps[1].rateFromPrevious)}`} href={`/admin/analytics/etapa/cart${qs({ ...per, produto: productId })}`}><Delta cur={c.funnel.steps[1].rateFromPrevious} prev={pv.funnel.steps[1].rateFromPrevious} kind="ratio" /></Item>
      <Item label="Conversão (viu → comprou)" value={pct1(c.funnel.finalConversion)} href={`/admin/analytics${qs({ ...per, produto: productId })}`}><Delta cur={c.funnel.finalConversion} prev={pv.funnel.finalConversion} kind="ratio" /></Item>
      <Item label="Estoque disponível" value={String(a.stock.available)} href={`/admin/produtos/${productId}?aba=estoque`}><p className="text-xs text-slate-500">{a.stock.reserved} reservado</p></Item>
      <Item label="Unidades vendidas (todos os canais)" value={String(c.sales.units)} href={`/admin/indicadores/itens${qs({ ...per, produto: productId })}`}><Delta cur={c.sales.units} prev={pv.sales.units} /></Item>
      {a.visibility.canFin && <Item label="Receita (todos os canais)" value={formatBRL(c.sales.revenueCents ?? 0)} href={`/admin/indicadores/faturamento${qs({ ...per, produto: productId })}`}><Delta cur={c.sales.revenueCents} prev={pv.sales.revenueCents} /></Item>}
      {a.visibility.canCost && <Item label={c.sales.costEstimated && c.sales.profitCents != null ? "Lucro (estimado)" : "Lucro"} value={c.sales.profitCents == null ? "indisponível" : formatBRL(c.sales.profitCents)} href={`/admin/indicadores/lucro${qs({ ...per, produto: productId })}`}><p className="text-xs text-slate-500">{c.sales.marginRatio == null ? (c.sales.units ? "há venda sem custo cadastrado" : "sem vendas no período") : `margem ${pct1(c.sales.marginRatio)}`}</p></Item>}
    </section>
    <Section title="Onde as sessões param" description="Funil deste produto na loja própria. O Mercado Livre não fornece visitas nem carrinho.">
      <FunnelView funnel={c.funnel} previous={pv.funnel} stepHref={(s) => `/admin/analytics/etapa/${s}${qs({ ...per, produto: productId })}`} />
    </Section>
  </>);
}
