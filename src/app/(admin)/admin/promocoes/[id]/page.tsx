import Link from "next/link";
import { plural } from "@/lib/pt-format";
import { notFound } from "next/navigation";
import { requireCurrentUser } from "@/lib/auth";
import { NotFoundError } from "@/lib/errors";
import { hasPermission } from "@/modules/auth/rbac";
import { draftOf, getPromotion, previewPromotion } from "@/modules/promotions/promotions.service";
import { promotionPerformance } from "@/modules/promotions/promotion-performance";
import { statusOf } from "@/modules/promotions/promotion-model";
import { PROMOTION_STATUS } from "@config/promotions";
import { PageHeader, Section, Card, Badge, ButtonLink, BackLink, StatCard, EmptyState } from "@/components/admin/ui";
import { PageFeedback } from "@/components/admin/page-feedback";
import { OpsAction } from "@/components/admin/ops-action";
import { ImpactPanel } from "@/components/admin/impact-panel";
import { StepUpField } from "@/components/admin/step-up-field";
import { stepUpView } from "@/modules/auth/step-up";
import { discardDraftAction, endPromotionAction, pausePromotionAction, resumePromotionAction, unschedulePromotionAction } from "../actions";
import { brl, discountLabel, fmtDateTime, pct } from "../format";

export const dynamic = "force-dynamic";
export const metadata = { title: "Promoção" };

const HIST: Record<string, string> = {
  "promotion.created": "Criada (tela antiga)", "promotion.updated": "Alterada (tela antiga)", "promotion.draft_created": "Rascunho criado", "promotion.draft_updated": "Rascunho alterado",
  "promotion.published": "Publicada", "promotion.updated_live": "Alterada já publicada", "promotion.paused": "Pausada", "promotion.resumed": "Reativada",
  "promotion.ended": "Encerrada", "promotion.unscheduled": "Agendamento cancelado (voltou a rascunho)", "promotion.draft_discarded": "Rascunho descartado",
};
const REC_TONE = { insufficient: "neutral", continue: "success", adjust: "warning", stop: "danger", watch: "info" } as const;

/**
 * Detalhe da promoção: o que é, o que faz AGORA (prévia de impacto recalculada), como foi (janela × base) e o que fazer
 * (recomendação determinística). Ações com barreira (classe + reversibilidade + confirmação). Nada muda sem confirmação.
 */
export default async function PromotionDetail({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<Record<string, string | undefined>> }) {
  const user = await requireCurrentUser();
  const [{ id }, sp] = await Promise.all([params, searchParams]);
  const now = new Date();
  const p = await getPromotion(user, id).catch((e) => { if (e instanceof NotFoundError) notFound(); throw e; });
  const st = statusOf(p, now); const S = PROMOTION_STATUS[st];
  const canWrite = hasPermission(user, "products.write");
  const [perf, pv] = await Promise.all([promotionPerformance(user, p.id, now),
    canWrite && st !== "ended" ? previewPromotion(user, draftOf(p), { excludeId: p.id, now }).catch(() => null) : Promise.resolve(null)]);
  const hidden = <><input type="hidden" name="id" value={p.id} /><input type="hidden" name="version" value={p.version} /></>;
  const scope = p.scope === "all" ? "Loja inteira" : p.scope === "category" ? `Categoria: ${p.category?.name ?? "—"}` : plural(p.items.length, "produto", "produtos");

  return (<div>
    <BackLink href="/admin/promocoes?aba=promocoes">Central de promoções</BackLink>
    <PageHeader title={p.name} description={p.description ?? undefined}
      meta={<><Badge tone={S.tone}>{S.label}</Badge><span className="text-sm text-ad-muted">{S.hint}</span>{p.origin === "suggestion" && <Badge tone="info">Criada a partir de sugestão</Badge>}</>}
      actions={canWrite ? <>{st !== "ended" && <ButtonLink href={`/admin/promocoes/${p.id}/editar`} variant="secondary" size="sm">Editar</ButtonLink>}
        <ButtonLink href={`/admin/promocoes/nova?duplicar=${p.id}`} variant="ghost" size="sm">Duplicar</ButtonLink></> : undefined} />
    <PageFeedback sp={sp} />

    <div className="grid grid-cols-1 gap-5 lg:grid-cols-[minmax(0,1fr)_22rem]">
      <div className="grid min-w-0 content-start gap-5">
        <section aria-label="Resumo" className="grid grid-cols-2 gap-3 md:grid-cols-4">
          <StatCard label="Desconto" value={discountLabel(p.type, p.value)} />
          <StatCard label="Vale para" value={<span className="text-base">{scope}</span>} />
          <StatCard label="Período" value={<span className="text-base">{fmtDateTime(p.startsAt)}</span>} hint={`até ${fmtDateTime(p.endsAt)}`} />
          <StatCard label="Vendas com a promoção" value={perf.influenced?.units ?? 0} hint={`${plural(perf.influenced?.orders ?? 0, "pedido", "pedidos")}${perf.visibility.canFin && perf.influenced ? ` · ${brl(perf.influenced.revenueCents)}` : ""}`} />
        </section>

        <Section title="Desempenho" description="Janela da promoção × o mesmo número de dias logo antes dela, nos produtos do escopo (site). Associação, não causa." className="mt-0">
          {!perf.current ? <EmptyState title="Ainda não começou" description="O desempenho aparece quando a promoção estiver valendo." /> : <>
            <div className="grid gap-3 sm:grid-cols-3">
              <StatCard label="Unidades" value={perf.current.units} hint={`antes: ${perf.baseline!.units}`} />
              <StatCard label="Sessões de visita" value={perf.current.viewSessions} hint={`antes: ${perf.baseline!.viewSessions} · conversão ${pct(perf.current.conversion)} (antes ${pct(perf.baseline!.conversion)})`} />
              {perf.visibility.canFin && <StatCard label="Faturamento" value={brl(perf.current.revenueCents)} hint={`antes: ${brl(perf.baseline!.revenueCents)}${perf.visibility.canCost ? ` · margem ${pct(perf.current.marginRatio)} (antes ${pct(perf.baseline!.marginRatio)})` : ""}`} />}
            </div>
            <p className="mt-3 text-xs text-ad-muted">Desconto concedido nas vendas com a promoção: {perf.visibility.canFin ? brl(perf.influenced?.discountCents) : "—"}. Pedidos anteriores à Etapa 26A.4 não registram a promoção aplicada.</p>
            {perf.perProduct.length > 0 && <div className="mt-3 overflow-x-auto"><table className="w-full min-w-[28rem] text-left text-sm" aria-label="Impacto por produto">
              <thead className="text-xs text-ad-muted"><tr><th className="py-1.5 font-medium">Produto</th><th className="py-1.5 font-medium">Unidades</th><th className="py-1.5 font-medium">Antes</th>{perf.visibility.canFin && <th className="py-1.5 font-medium">Faturamento</th>}{perf.visibility.canCost && <th className="py-1.5 font-medium">Margem</th>}</tr></thead>
              <tbody>{perf.perProduct.map((x) => <tr key={x.product.id} className="border-t border-ad-line"><td className="py-1.5"><Link className="hover:underline" href={`/admin/produtos/${x.product.id}`}>{x.product.name}</Link></td><td className="py-1.5 tabular-nums">{x.units}</td><td className="py-1.5 tabular-nums">{x.baseUnits}</td>{perf.visibility.canFin && <td className="py-1.5 tabular-nums">{brl(x.revenueCents)}</td>}{perf.visibility.canCost && <td className="py-1.5 tabular-nums">{pct(x.marginRatio)}</td>}</tr>)}</tbody></table></div>}
          </>}
          <div className="mt-4 rounded-lg border border-ad-line bg-ad-subtle p-3 text-sm"><p className="flex flex-wrap items-center gap-2 font-medium">Recomendação: <Badge tone={REC_TONE[perf.recommendation.code]}>{perf.recommendation.label}</Badge></p>
            <p className="mt-1 text-ad-ink-2">{perf.recommendation.reason}</p></div>
        </Section>

        {pv && <Section title={st === "draft" ? "Impacto se for publicada agora" : "Impacto atual"} description="Recalculado agora pelo servidor." className="mt-0">
          <p className="text-sm">{plural(pv.productsAffected, "produto", "produtos")} · {plural(pv.offersAffected, "opção", "opções")} de venda · desconto médio {pct(pv.summary.avgDiscount)}{pv.showCost ? ` · menor margem ${pct(pv.summary.minMargin)}` : ""}</p>
          {[...pv.blockers, ...pv.acks, ...pv.warnings].length > 0 && <ul className="mt-2 grid gap-1 text-sm">{[...pv.blockers, ...pv.acks, ...pv.warnings].slice(0, 10).map((f) => (
            <li key={f.code} className={f.level === "block" ? "text-ad-danger" : f.level === "ack" ? "text-ad-warning" : "text-ad-ink-2"}>• {f.message}</li>))}</ul>}
        </Section>}

        <Section title="Histórico" className="mt-0">
          <ol className="grid gap-1 text-sm">{p.history.map((h, i) => <li key={i}><span className="text-ad-muted">{fmtDateTime(h.createdAt)}</span> — {HIST[h.action] ?? h.action} · <span className="text-ad-muted">{h.actorName}</span></li>)}</ol>
        </Section>
      </div>

      <div className="grid min-w-0 content-start gap-4">
        <Card className="p-4 text-sm">
          <p className="text-xs font-semibold uppercase tracking-wide text-ad-muted">Produtos</p>
          {p.scope === "products" ? <ul className="mt-2 grid gap-1">{p.items.slice(0, 30).map((x) => <li key={x.productId}><Link className="hover:underline" href={`/admin/produtos/${x.productId}`}>{x.product.name}</Link> <span className="text-xs text-ad-muted">{x.product.sku}</span></li>)}</ul>
            : <p className="mt-2">{scope}</p>}
          {p.createdBy && <p className="mt-3 text-xs text-ad-muted">Criada por {p.createdBy.name}</p>}
        </Card>
        {canWrite && <div className="grid gap-3">
          {st === "draft" && <>
            <ButtonLink href={`/admin/promocoes/${p.id}/editar`}>Revisar e publicar</ButtonLink>
            <OpsAction action={discardDraftAction} title="Descartar rascunho" submitLabel="Descartar" danger actionKey="promotion.discard">{hidden}</OpsAction>
          </>}
          {(st === "active" || st === "scheduled") && <OpsAction action={pausePromotionAction} title="Pausar" submitLabel="Pausar promoção" actionKey="promotion.pause">{hidden}</OpsAction>}
          {st === "scheduled" && <OpsAction action={unschedulePromotionAction} title="Cancelar agendamento" submitLabel="Voltar a rascunho" actionKey="promotion.unschedule">{hidden}</OpsAction>}
          {(st === "active" || st === "paused") && <OpsAction action={endPromotionAction} title="Encerrar agora" submitLabel="Encerrar promoção" danger actionKey="promotion.end">{hidden}</OpsAction>}
          {st === "paused" && pv && <OpsAction action={resumePromotionAction} title="Reativar" submitLabel="Reativar promoção" actionKey="promotion.resume"
            warning={pv.blockers.length ? `Não é possível reativar: ${pv.blockers[0].message}` : undefined}>
            {hidden}<input type="hidden" name="fingerprint" value={pv.fingerprint} />
            {pv.acks.map((a) => <label key={a.code} className="flex items-start gap-2 text-sm"><input type="checkbox" name="ack" value={a.code} className="mt-0.5 size-4" />{a.message}</label>)}
            <StepUpField stepUp={stepUpView(user)} id="su-reativar" />
          </OpsAction>}
          {st === "ended" && <ImpactPanel action="promotion.end" compact />}
        </div>}
        {!canWrite && <p className="text-sm text-ad-muted">Seu acesso permite só ver as promoções.</p>}
      </div>
    </div>
  </div>);
}
