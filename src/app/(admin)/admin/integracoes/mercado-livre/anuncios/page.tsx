import Link from "next/link";
import { requireCurrentUser } from "@/lib/auth";
import { formatBRL } from "@/lib/money";
import { listMirrorListings, parseListingFilter } from "@/modules/marketplace/ml-mirror.service";
import { PageHeader, Card, Badge, FilterTabs, EmptyState, Input, btnGhost } from "@/components/admin/ui";
import { ML_STATUS, mlLogistic } from "../labels";

export const dynamic = "force-dynamic";

/**
 * Anúncios do Mercado Livre (Etapa 1, PR E1-b — MERCADO_LIVRE_INTEGRACAO.md §6.2): o ESPELHO lido do ML, com as variações e o produto da
 * loja de cada uma. Só leitura: nada aqui muda o ML, o estoque ou o preço da loja. Cartões (computador e celular iguais, sem hover).
 */
export default async function MlListingsPage({ searchParams }: { searchParams: Promise<{ filtro?: string; q?: string }> }) {
  const user = await requireCurrentUser();
  const sp = await searchParams;
  const filter = parseListingFilter(sp.filtro);
  const q = (sp.q ?? "").slice(0, 80);
  const { rows, counts, lastScanAt } = await listMirrorListings(user, { filter, search: q });
  const href = (f: string) => `/admin/integracoes/mercado-livre/anuncios?filtro=${f}${q ? `&q=${encodeURIComponent(q)}` : ""}`;

  return (<div>
    <PageHeader title="Anúncios do Mercado Livre" breadcrumbs={[{ label: "Integrações", href: "/admin/integracoes" }, { label: "Anúncios do Mercado Livre" }]}
      description={`Lido do Mercado Livre — nada é mudado lá por esta tela. Última leitura completa: ${lastScanAt ? lastScanAt.toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo", dateStyle: "short", timeStyle: "short" }) : "ainda não"}.`} />
    <FilterTabs label="Filtrar anúncios" current={filter} items={[
      { label: "Todos", value: "todos", href: href("todos"), count: counts.todos },
      { label: "Sem produto da loja", value: "sem-produto", href: href("sem-produto"), count: counts["sem-produto"] },
      { label: "Com divergência", value: "divergencia", href: href("divergencia"), count: counts.divergencia },
      { label: "Full", value: "full", href: href("full"), count: counts.full },
      { label: "Pausados", value: "pausados", href: href("pausados"), count: counts.pausados },
    ]} />
    <form className="mb-4 flex flex-wrap items-end gap-2" role="search">
      <input type="hidden" name="filtro" value={filter} />
      <label className="grid gap-1 text-xs text-ad-muted">Buscar por título, número do anúncio ou código
        <Input name="q" defaultValue={q} placeholder="ex.: P3.9, MLB123…" className="w-72 max-w-full" /></label>
      <button className={btnGhost}>Buscar</button>
    </form>

    {rows.length === 0 ? <EmptyState title="Nenhum anúncio aqui" description="Os anúncios aparecem depois da primeira leitura do Mercado Livre (Integrações › Ler agora)." /> : (
      <ul className="grid gap-3">{rows.map((l) => {
        const st = ML_STATUS[l.externalStatus ?? ""] ?? { label: l.externalStatus ?? "—", tone: "neutral" as const };
        const lg = mlLogistic(l.logisticType);
        const permalink = (l.raw as { permalink?: string } | null)?.permalink ?? null;
        return (<li key={l.id}><Card className="p-4">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div className="min-w-0">
              <p className="font-mono text-xs text-ad-muted">{l.externalId}</p>
              <h2 className="font-medium leading-snug">{l.externalTitle}</h2>
            </div>
            <div className="flex flex-wrap gap-1"><Badge tone={st.tone}>{st.label}</Badge>{lg && <Badge tone={lg.full ? "info" : "neutral"}>{lg.label}</Badge>}
              {l.skuMismatch && <Badge tone="warning">Código divergente</Badge>}</div>
          </div>
          <dl className="mt-3 grid gap-x-6 gap-y-1 text-sm sm:grid-cols-2">
            <div><dt className="inline text-ad-muted">Preço no ML: </dt><dd className="inline tabular-nums">{l.externalPriceCents != null ? formatBRL(l.externalPriceCents) : "—"}{l.externalPromoPriceCents != null && <span className="text-ad-muted"> (promoção)</span>}</dd></div>
            <div><dt className="inline text-ad-muted">Preço no site: </dt><dd className="inline tabular-nums">{l.sitePriceCents != null ? formatBRL(l.sitePriceCents) : "—"}</dd></div>
            <div><dt className="inline text-ad-muted">Quantidade no ML: </dt><dd className="inline tabular-nums">{l.externalStock ?? "—"}{lg?.full && <span className="text-ad-muted"> (no armazém do ML — não conta no estoque da loja)</span>}</dd></div>
          </dl>
          <ul className="mt-3 grid gap-2 border-t border-ad-line pt-3 text-sm">{l.variants.map((v) => (
            <li key={v.id} className="flex flex-wrap items-baseline justify-between gap-2">
              <span className="min-w-0">{v.variationKey ? <><b>{v.attributesLabel ?? `Variação ${v.variationKey}`}</b> · </> : null}
                <span className="text-ad-muted">código no ML: </span><span className="font-mono">{v.sellerSku ?? v.sellerCustomField ?? "sem código"}</span>
                {v.skuMismatch && <span className="text-ad-warning"> (o outro campo diz {v.sellerCustomField})</span>}
                {v.variationKey && <span className="text-ad-muted"> · {v.externalStock ?? "—"} no ML</span>}</span>
              <span>{v.product ? <><span className="text-ad-muted">Produto da loja: </span><Link className="ui-link" href={`/admin/produtos/${v.product.id}`}>{v.product.sku}</Link>
                {v.product.allowBackorder && <Badge tone="neutral">Sob encomenda</Badge>}</>
                : <Badge tone="warning">Sem produto da loja</Badge>}</span>
            </li>))}</ul>
          {permalink && <p className="mt-3 text-xs"><a className="ui-link" href={permalink} target="_blank" rel="noopener noreferrer">Abrir no Mercado Livre ↗</a></p>}
        </Card></li>);
      })}</ul>)}
    <p className="mt-4 text-xs text-ad-muted">Para ligar um anúncio a um produto da loja: abra o produto em Produtos, aba &quot;Busca (SEO)&quot;, e adicione o código do ML como &quot;Identificador externo&quot;; a próxima leitura liga sozinha (um vínculo já feito nunca é trocado pela leitura). Produto marcado &quot;Sob encomenda&quot; fica fora do estoque único (Etapa 2).</p>
  </div>);
}
