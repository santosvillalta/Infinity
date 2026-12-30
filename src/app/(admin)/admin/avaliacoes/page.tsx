import { requireCurrentUser } from "@/lib/auth";
import { hasPermission } from "@/modules/auth/rbac";
import { listReviewsForStaff, productReviewsEnabled } from "@/modules/product-feedback/reviews.service";
import { Badge, Button, ButtonLink, Card, EmptyState, FilterTabs, PageHeader, Textarea } from "@/components/admin/ui";
import { PageFeedback } from "@/components/admin/page-feedback";
import { ImpactPanel } from "@/components/admin/impact-panel";
import { ProductThumb } from "@/components/admin/product-thumb";
import { productReviews as cfg, RATING_LABELS, REVIEW_HIDE_REASONS } from "@config/product-feedback";
import { reviewInviteStats, reviewInvitesState } from "@/modules/product-feedback/review-invites.service";
import { hideReviewTextAction, replyReviewAction, showReviewTextAction, toggleReviewInvitesAction, toggleReviewsAction } from "./actions";
import { brand } from "@config/brand-text";

export const dynamic = "force-dynamic";
export const metadata = { title: "Avaliações" };

const fmt = (d: Date | null) => (d ? new Date(d).toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo" }) : "—");
function Stars({ n }: { n: number }) {
  return (<span className="inline-flex items-center gap-1.5"><span aria-hidden className="tracking-tight text-amber-600 dark:text-amber-400">{"★".repeat(n)}<span className="text-ad-line-strong">{"★".repeat(5 - n)}</span></span>
    <span className="text-sm font-semibold">{n} · {RATING_LABELS[n - 1]}</span></span>);
}

/**
 * AVALIAÇÕES (PR 3 — docs/03-funcionalidades/PRODUTO_DUVIDAS_PERGUNTAS_AVALIACOES.md §2.2/§5). Regra do CDC à vista: avaliação negativa
 * verdadeira não se esconde; só o TEXTO pode ser ocultado, com motivo da lista, e a nota continua na média. Não há "apagar" nem "mudar nota".
 */
export default async function ReviewsPage({ searchParams }: { searchParams: Promise<{ ver?: string; page?: string; msg?: string; erro?: string; aviso?: string }> }) {
  const user = await requireCurrentUser();
  const header = <PageHeader title="Avaliações" breadcrumbs={[{ label: "Clientes" }, { label: "Avaliações" }]}
    description="Feitas por quem comprou e recebeu. Aparecem na loja na hora; você pode responder." />;
  if (!hasPermission(user, "product_feedback.moderate")) return (<div>{header}<EmptyState title="Sem permissão" description="A tela Avaliações é da Administração e do Atendimento." /></div>);
  const sp = await searchParams;
  const [q, on, inv, invStats] = await Promise.all([listReviewsForStaff(user, { ver: sp.ver, page: sp.page }), productReviewsEnabled(), reviewInvitesState(), reviewInviteStats()]);
  const ver = q.filter.ver;
  const hidden = (id: string, version: number, slug: string | null) => (<><input type="hidden" name="id" value={id} /><input type="hidden" name="version" value={version} />
    <input type="hidden" name="$ver" value={ver} />{slug && <input type="hidden" name="$slug" value={slug} />}</>);

  return (<div>
    {header}
    <PageFeedback sp={sp} />
    <p className="mb-4 flex gap-2 rounded-xl bg-ad-info-bg px-4 py-3 text-sm leading-relaxed text-ad-info" role="note">
      <span><b>Regra da loja (Código de Defesa do Consumidor):</b> avaliação negativa verdadeira não pode ser escondida. Só o <b>texto</b> pode ser ocultado,
        e só por um dos motivos da lista. A nota continua contando na média. Não existe apagar avaliação nem mudar a nota.</span></p>
    <Card className="mb-4 flex flex-wrap items-center justify-between gap-3 p-4 text-sm">
      <div className="min-w-0"><p className="font-semibold">{on ? "Avaliações ligadas na loja" : "Avaliações desligadas na loja"}</p>
        <p className="text-ad-muted">{on ? "As estrelas aparecem na página dos produtos e quem recebeu a compra pode avaliar. O e-mail que pede a avaliação tem o interruptor próprio logo abaixo."
          : "Nada aparece na loja e ninguém avalia. Ligue depois de colar o texto novo da Política de Privacidade."}</p></div>
      {hasPermission(user, "settings.write") && <form action={toggleReviewsAction} className="grid gap-2">
        <input type="hidden" name="on" value={on ? "0" : "1"} /><input type="hidden" name="$ver" value={ver} />
        <ImpactPanel action="store.product_reviews" compact />
        <Button type="submit" variant={on ? "secondary" : "primary"} className="min-h-11">{on ? "Desligar avaliações na loja" : "Ligar avaliações na loja"}</Button></form>}
    </Card>
    <Card className="mb-4 grid gap-3 p-4 text-sm" aria-labelledby="pedir-avaliacao">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0"><p id="pedir-avaliacao" className="font-semibold">{inv.on ? "Pedido de avaliação por e-mail: ligado" : "Pedido de avaliação por e-mail: desligado"}</p>
          <p className="text-ad-muted">{inv.on
            ? `Cada pedido recebe UM e-mail, 7 dias depois de entregue (ou 10 dias depois do envio, quando não sabemos a data de entrega), com um botão "Avaliar" por produto. Vale para quem comprou com ou sem conta. Ligado em ${fmt(inv.since)}.`
            : "Desligado: nenhum e-mail pedindo avaliação é enviado. Vale para quem comprou com ou sem conta."}{inv.on && !on ? " Atenção: as avaliações estão desligadas na loja, então nenhum e-mail sai até você ligá-las." : ""}</p></div>
        {hasPermission(user, "settings.write") && <form action={toggleReviewInvitesAction} className="grid gap-2">
          <input type="hidden" name="on" value={inv.on ? "0" : "1"} /><input type="hidden" name="$ver" value={ver} />
          <ImpactPanel action="store.review_invites" compact />
          <Button type="submit" variant={inv.on ? "secondary" : "primary"} className="min-h-11" disabled={!inv.on && !on}>{inv.on ? "Desligar o pedido por e-mail" : "Ligar o pedido por e-mail"}</Button>
          {!inv.on && !on && <p className="text-xs text-ad-muted">Ligue primeiro as avaliações na loja.</p>}</form>}
      </div>
      <p className="rounded-xl bg-ad-info-bg px-3.5 py-2.5 leading-relaxed text-ad-info" role="note"><b>Nenhum pedido antigo recebe.</b> Ao ligar, o sistema anota a data e a hora: só pedidos entregues <b>depois</b> disso entram — os com conta e os sem conta.
        Quem já recebeu a compra nos últimos 30 dias, antes de você ligar, <b>não</b> recebe o e-mail (cuidado: entrega antiga que a equipe só <b>confirmar</b> depois de ligar conta como entrega nova). Pedido cancelado, estornado, em devolução ou não pago nunca recebe. Quem clica em &quot;Não quero receber pedidos de avaliação&quot; não recebe mais nenhum.</p>
      <p className="text-ad-muted">Últimos 30 dias: <b>{invStats.sent}</b> enviados · <b>{invStats.waiting}</b> aguardando ou com falha · <b>{invStats.optOuts}</b> pessoas pediram para sair da lista.</p>
    </Card>
    <details className="mb-4 rounded-xl border border-ad-line bg-ad-raised p-4 text-sm">
      <summary className="inline-flex min-h-10 cursor-pointer items-center font-medium">O que cada botão faz</summary>
      <div className="mt-3 grid gap-3 lg:grid-cols-3"><ImpactPanel action="product_review.reply" compact /><ImpactPanel action="product_review.hide_text" compact /><ImpactPanel action="product_review.show_text" compact /></div>
    </details>
    <FilterTabs current={ver} items={[{ label: "Todas", value: "todas", href: "/admin/avaliacoes", count: q.counts.todas },
      { label: "Sem resposta", value: "sem-resposta", href: "/admin/avaliacoes?ver=sem-resposta", count: q.counts["sem-resposta"] },
      { label: "Notas 1 e 2", value: "notas-baixas", href: "/admin/avaliacoes?ver=notas-baixas", count: q.counts["notas-baixas"] },
      { label: "Texto oculto", value: "texto-oculto", href: "/admin/avaliacoes?ver=texto-oculto", count: q.counts["texto-oculto"] }]} />
    {q.items.length === 0
      ? <EmptyState title="Nenhuma avaliação nesta aba" description={ver === "todas" ? "Quando um cliente que recebeu a compra avaliar, a avaliação aparece aqui." : "Troque a aba acima para ver as outras."} />
      : <ol className="grid gap-3" aria-label="Avaliações">{q.items.map((it) => (
        <li key={it.id}><Card className="grid gap-3 p-4">
          <div className="flex items-center gap-3">
            <ProductThumb thumb={it.product.thumb} />
            <div className="min-w-0 flex-1"><p className="font-semibold [overflow-wrap:anywhere]">{it.product.name}</p>
              <p className="text-xs text-ad-muted">{it.displayName} · compra verificada{it.orderNumber ? ` (pedido nº ${it.orderNumber})` : ""} · {fmt(it.createdAt)}{it.edited ? " · editada" : ""}</p></div>
          </div>
          <Stars n={it.rating} />
          {it.body && <p className={`whitespace-pre-line rounded-lg px-3.5 py-3 text-[15px] leading-relaxed [overflow-wrap:anywhere] ${it.hiddenReason ? "border border-dashed border-ad-line-strong text-ad-muted" : "bg-ad-subtle"}`}>{it.body}</p>}
          {it.hiddenReason && <p><Badge>{`Texto oculto na loja · motivo: ${it.hiddenReason}${it.hiddenBy ? ` · por ${it.hiddenBy}` : ""} em ${fmt(it.hiddenAt)}`}</Badge></p>}
          {it.editedAfterHidden && <p role="note" className="rounded-lg bg-ad-warning-bg px-3.5 py-2.5 text-sm text-ad-warning"><b>O cliente editou depois de ocultado.</b> O texto continua oculto na loja.
            Confira o texto acima: se estiver tudo certo, clique em &quot;Mostrar o texto de novo&quot;; se não, use &quot;Manter oculto…&quot; (o cliente recebe o motivo de novo).</p>}
          {it.reply && <div className="rounded-lg border-l-4 border-ad-line-strong px-3.5 py-2 text-sm"><p className="text-xs font-semibold text-ad-muted">{`Resposta ${brand.of} · ${fmt(it.replyAt)}`}</p>
            <p className="whitespace-pre-line [overflow-wrap:anywhere]">{it.reply}</p></div>}
          <form action={replyReviewAction} className="grid gap-2">{hidden(it.id, it.version, it.product.slug)}
            <label className="grid gap-1"><span className="text-sm font-medium">{it.reply ? "Corrigir a resposta pública" : `Resposta pública ${brand.of}`}</span>
              <Textarea name="reply" required minLength={cfg.replyMin} maxLength={cfg.replyMax} rows={2} defaultValue={it.reply ?? ""} placeholder="Ex.: Obrigado pelo retorno! Mandamos o passo a passo pelo atendimento." /></label>
            <p className="text-xs text-ad-muted">A resposta é pública: não escreva o nome completo, o telefone nem o pedido do cliente.</p>
            <div className="flex flex-wrap gap-2"><Button type="submit" variant="primary" className="min-h-11">{it.reply ? "Salvar resposta" : "Publicar resposta"}</Button>
              {it.product.slug && <a href={`/p/${it.product.slug}#avaliacoes`} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-11 items-center rounded-lg border border-ad-line-strong px-4 text-sm font-medium hover:bg-ad-subtle">Ver na loja</a>}</div>
          </form>
          <div className="border-t border-ad-line pt-3">
            {it.hiddenReason && <form action={showReviewTextAction} className={it.editedAfterHidden ? "mb-3" : undefined}>{hidden(it.id, it.version, it.product.slug)}<Button type="submit" variant="secondary" className="min-h-11">Mostrar o texto de novo</Button></form>}
            {it.body && (!it.hiddenReason || it.editedAfterHidden) && <details><summary className="inline-flex min-h-11 cursor-pointer items-center rounded-lg border border-ad-danger/40 px-4 text-sm font-semibold text-ad-danger">{it.hiddenReason ? "Manter oculto…" : "Ocultar texto…"}</summary>
                <form action={hideReviewTextAction} className="mt-3 grid max-w-xl gap-3">{hidden(it.id, it.version, it.product.slug)}
                  <fieldset className="grid gap-2"><legend className="mb-1 text-sm font-medium">Motivo (o cliente recebe só o motivo; a nota continua valendo)</legend>
                    {REVIEW_HIDE_REASONS.map((r, i) => (<label key={r.code} className="flex min-h-11 cursor-pointer items-center gap-3 rounded-lg border border-ad-line px-3 text-sm">
                      <input type="radio" name="reason" value={r.code} required defaultChecked={i === 0} className="h-4 w-4" />{r.label}</label>))}</fieldset>
                  <p className="text-xs text-ad-muted">Nota baixa, crítica ao produto, ao prazo ou ao atendimento não são motivo.</p>
                  <div><Button type="submit" variant="danger" className="min-h-11">{it.hiddenReason ? "Manter o texto oculto" : "Ocultar o texto"}</Button></div></form></details>}
          </div>
        </Card></li>))}</ol>}
    {q.pages > 1 && <nav aria-label="Páginas" className="mt-4 flex flex-wrap gap-2">
      {Array.from({ length: q.pages }, (_, i) => i + 1).map((p) => (
        <ButtonLink key={p} href={`/admin/avaliacoes?ver=${ver}&page=${p}`} variant={p === q.filter.page ? "primary" : "secondary"} size="sm" aria-current={p === q.filter.page ? "page" : undefined}>{p}</ButtonLink>))}</nav>}
  </div>);
}
