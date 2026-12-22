import Link from "next/link";
import { SuccessToast } from "@/components/admin/toast";
import { notFound } from "next/navigation";
import { Check, MessageCircle } from "lucide-react";
import { requireCurrentUser } from "@/lib/auth";
import { db } from "@/lib/db";
import { getQuote, canQuoteTransition } from "@/modules/quotes/quotes.service";
import { NotFoundError } from "@/lib/errors";
import { formatBRL } from "@/lib/money";
import { Section, Alert, Button, Input, Select, FieldLabel, Badge, PageHeader, StatusBadge, EmptyState } from "@/components/admin/ui";
import { ConfirmButton } from "@/components/admin/confirm-button";
import { addItemAction, updateItemAction, removeItemAction, termsAction, statusAction, convertAction } from "../actions";
import type { QuoteStatus } from "@/generated/prisma/enums";
import { quoteStatusLabels } from "@config/labels";
import { AFFECTED_MODULES, groupByCode, issueByCode, PANEL_ENVIRONMENTS } from "@config/maintenance";
import { toCivilDate } from "@/lib/dates";
import { env } from "@config/env";
import { storeDefaults } from "@config/store";
import { getSetting } from "@/modules/settings/settings.service";
import { quoteNoticeLink, quoteWhatsappNotice } from "@/modules/quotes/quote-notice";
import { quotePublicAccessOpen } from "@/modules/customers/customer-auth.service";
import { historyLabel } from "../labels";
import { ImpactPanel } from "@/components/admin/impact-panel";
import { StepUpField } from "@/components/admin/step-up-field";
import { stepUpView } from "@/modules/auth/step-up";
import type { AdminActionKey } from "@config/admin-actions";
import { StaffConversationPanel } from "@/components/admin/staff-conversation";

/** R-102: campo de valor travado depois do aceite — aparência de bloqueado (não só `readOnly`), para não parecer editável. */
const LOCKED = "cursor-not-allowed bg-ad-subtle text-ad-muted";

const brl = (c?: number | null) => (c == null ? "" : (c / 100).toFixed(2).replace(".", ","));
const NEXT: QuoteStatus[] = ["in_progress", "sent", "rejected", "expired"];
const STEPS: { s: QuoteStatus; label: string }[] = [{ s: "new_", label: "Recebido" }, { s: "in_progress", label: "Em análise" }, { s: "sent", label: "Enviado" }, { s: "accepted", label: "Aceito" }, { s: "converted", label: "Virou pedido" }];
const NEXT_LABEL: Partial<Record<QuoteStatus, string>> = { in_progress: "Começar análise", sent: "Marcar como enviado ao cliente", expired: "Marcar como expirado", rejected: "Recusar orçamento" };

/**
 * Orçamento (26A.3c — visual): etapas no topo, cliente, itens com total por linha, condições com resumo, próximos passos.
 * "Recusar" pede confirmação; é reconsiderável (26A: recusado → em análise, histórico preservado). Mesmas Server Actions.
 */
export default async function QuoteDetailPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ erro?: string; ok?: string }> }) {
  const user = await requireCurrentUser();
  const su = stepUpView(user);   // B1 (revisão do #69, P-2): enviar ao cliente e converter em pedido pedem o código
  const { id } = await params; const { erro, ok } = await searchParams;
  let q; try { q = await getQuote(user, id); } catch (e) { if (e instanceof NotFoundError) notFound(); throw e; }
  const offers = await db.productOffer.findMany({ where: { isActive: true, product: { status: "active", deletedAt: null } }, include: { product: { select: { sku: true, name: true } } }, orderBy: { product: { sku: "asc" } }, take: 200 });
  const editable = !["converted", "rejected"].includes(q.status);
  const H = () => <><input type="hidden" name="quoteId" value={q.id} /><input type="hidden" name="from" value={q.status} /></>;
  const stepIdx = STEPS.findIndex((x) => x.s === q.status);
  const ended = q.status === "rejected" || q.status === "expired";
  // R-102: aceito também reabre (só para mudar valores) — com confirmação, porque apaga a aprovação do cliente
  const reopenable = ended || q.status === "accepted";
  // R-102: depois do "Aprovar" do cliente, valores travados (validade e nota interna continuam)
  const valuesEditable = editable && q.status !== "accepted";
  const moves = NEXT.filter((s) => s !== q.status && canQuoteTransition(q.status, s));
  // B-10: mensagem pronta para o WhatsApp — "atualizado" vem da situação do aviso deste envio, a mesma fonte do e-mail
  // (revisão do PR #55, MÉDIA-1: contar no histórico da tela, que tem 30 linhas, errava com muitas edições entre os envios)
  const wa = quoteWhatsappNotice({ name: q.name, phone: q.phone, email: q.email, number: q.number, updated: q.notice.updated, link: quoteNoticeLink(env.NEXT_PUBLIC_SITE_URL, q.number), storeName: await getSetting("store.name", storeDefaults.name) });
  const fmt = (d: Date) => d.toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo", dateStyle: "short", timeStyle: "short" });
  // painel de impacto de cada mudança de situação (config/admin-actions.ts): enviar depende da consulta do site (e-mail ou não)
  // revisão do #59 (B5): no ACEITO, recusar/expirar desfazem a aprovação do cliente — variantes próprias (Sensível/Compensável)
  const accepted = q.status === "accepted";
  const statusImpact = (s: QuoteStatus): AdminActionKey => s === "sent" ? (quotePublicAccessOpen() ? "quote.send" : "quote.send_offline")
    : s === "expired" ? (accepted ? "quote.expire_accepted" : "quote.expire") : s === "rejected" ? (accepted ? "quote.reject_accepted" : "quote.reject")
    : accepted ? "quote.reopen" : "quote.start";

  return (<div>
    <PageHeader title={`Orçamento #${q.number}`} breadcrumbs={[{ label: "Orçamentos", href: "/admin/orcamentos" }, { label: `#${q.number}` }]}
      meta={<><StatusBadge value={q.status} dict={quoteStatusLabels} />{q.kind === "maintenance" ? <Badge tone="info">manutenção</Badge> : <Badge>produtos</Badge>}
        {q.convertedOrder && <Link href={`/admin/pedidos/${q.convertedOrder.id}`} className="text-sm underline">Pedido #{q.convertedOrder.number}</Link>}</>} />
    {erro && <Alert kind="error">{erro}</Alert>}{ok && <SuccessToast text="Atualizado." />}
    {q.totals.pendingItems > 0 && <Alert kind="warn">{q.totals.pendingItems} item(ns) sem preço — defina antes de enviar ao cliente.</Alert>}

    {/* etapas: concluída = verde com ✓, atual = cor cheia, futura = cinza; recusado/expirado = faixa própria */}
    <ol aria-label="Etapas do orçamento" className="mb-2 grid grid-cols-5 gap-1.5">{STEPS.map((x, i) => {
      const done = !ended && stepIdx > i; const cur = !ended && stepIdx === i;
      return (<li key={x.s} aria-current={cur ? "step" : undefined} className="min-w-0">
        <div className="h-1.5 rounded-full" style={{ background: done ? "var(--ad-success)" : cur ? "var(--ad-c-revenue)" : "var(--ad-line)" }} />
        <p className={`mt-1 flex items-center gap-1 truncate text-xs ${cur ? "font-semibold text-ad-ink" : done ? "text-ad-success" : "text-ad-muted"}`}>{done && <Check aria-hidden className="h-3 w-3 shrink-0" />}<span className="truncate">{x.label}</span></p></li>); })}</ol>
    {ended && <p className={`mb-2 rounded-lg px-3 py-2 text-sm ${q.status === "rejected" ? "bg-ad-danger-bg text-ad-danger" : "bg-ad-neutral-bg text-ad-neutral"}`}>
      {q.status === "rejected" ? "Orçamento recusado — edição travada. Se o cliente voltar, reabra para análise (a recusa fica no histórico)." : "Orçamento expirado — pode voltar para análise se o cliente ainda quiser."}</p>}

    <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_20rem]">
      <div className="min-w-0">
        <Section title="Cliente" className="mt-4">
          <dl className="grid gap-x-4 gap-y-1 text-sm sm:grid-cols-[8rem_minmax(0,1fr)]">
            <dt className="text-ad-muted">Nome</dt><dd className="break-words">{q.name}{q.company ? ` · ${q.company}` : ""}</dd>
            <dt className="text-ad-muted">E-mail</dt><dd className="break-all">{q.email}</dd>
            <dt className="text-ad-muted">Telefone</dt><dd>{q.phone}</dd>
            {q.zip && <><dt className="text-ad-muted">CEP</dt><dd>{q.zip}</dd></>}
          </dl>
          {q.message && <div className="mt-3 rounded-lg bg-ad-subtle p-3 text-sm"><p className="mb-1 text-xs font-medium text-ad-muted">{q.kind === "maintenance" ? "Relato do cliente" : "Mensagem original do cliente"} · enviada em {q.createdAt.toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo" })}</p>
            <p className="whitespace-pre-line break-words">{q.message}</p>
            {/* relatos por item citam descrição e quantidade DO PEDIDO; não acompanham edições da equipe nos itens abaixo */}
            {q.kind !== "maintenance" && /\n• Item \d+ — /.test(q.message) && <p className="mt-2 border-t border-ad-line pt-2 text-xs text-ad-muted">Texto do cliente, como enviado: cada relato identifica o item pela descrição e quantidade do pedido. Não muda quando a equipe edita, remove ou inclui itens — confira os itens atuais abaixo. Relato não é diagnóstico.</p>}</div>}
        </Section>

        {/* 24A.4: solicitação de manutenção — sintomas OBSERVADOS pelo cliente (não é diagnóstico), painel e fotos */}
        {q.kind === "maintenance" && <Section title="Manutenção — o que o cliente informou" description="Sintomas observados pelo cliente — não é diagnóstico.">
          <div className="grid gap-4 text-sm md:grid-cols-2">
            <div><p className="mb-2 font-medium">Sintomas marcados</p>
              <ul className="flex flex-wrap gap-1.5">{q.issues.map((i) => { const def = issueByCode(i.issueCode);
                return <li key={i.issueCode}><Badge tone="warning" title={groupByCode(i.groupCode)?.label ?? i.groupCode}>{def?.label ?? i.issueCode}</Badge></li>; })}</ul></div>
            <div><p className="mb-2 font-medium">Painel</p>
              {q.maintenance ? <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-0.5">
                {[["Modelo", q.maintenance.panelModel], ["Marca", q.maintenance.brand], ["Pitch", q.maintenance.pitch],
                  ["Ambiente", PANEL_ENVIRONMENTS.find((e) => e.code === q.maintenance!.environment)?.label ?? null],
                  ["Módulos afetados", AFFECTED_MODULES.find((e) => e.code === q.maintenance!.affectedModules)?.label ?? null]]
                  .map(([k, v]) => <div key={k} className="contents"><dt className="text-ad-muted">{k}</dt><dd>{v ?? <span className="text-ad-muted">não informado</span>}</dd></div>)}</dl>
                : <p className="text-ad-muted">Não informado.</p>}</div>
          </div>
          <p className="mb-2 mt-4 text-sm font-medium">Fotos ({q.attachments.length})</p>
          {q.attachments.length ? <div className="flex flex-wrap gap-2">{q.attachments.map((a, n) => (
            <a key={a.id} href={`/admin/orcamentos/anexos/${a.id}`} target="_blank" rel="noopener noreferrer" className="block h-28 w-28 overflow-hidden rounded-lg border border-ad-line">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={`/admin/orcamentos/anexos/${a.id}`} alt={`Foto ${n + 1} enviada pelo cliente`} className="h-full w-full object-cover" /></a>))}</div>
            : <p className="text-sm text-ad-muted">Nenhuma foto enviada.</p>}
        </Section>}

        <Section title="Itens" description={valuesEditable ? "Ajuste quantidade e preço unitário de cada item; o total é recalculado no servidor." : undefined}>
          {valuesEditable && <div className="mb-3"><ImpactPanel action={q.status === "sent" ? "quote.edit_sent" : "quote.edit"} compact /></div>}
          {q.items.length === 0 ? <EmptyState title="Nenhum item ainda" description={editable ? "Adicione produtos do catálogo ou itens livres abaixo." : undefined} />
            : <ul className="grid gap-2">{q.items.map((i) => (<li key={i.id} className="rounded-lg border border-ad-line p-3" style={{ borderLeft: `3px solid var(--ad-${i.totalCents == null ? "warning" : "success"})` }}>
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="min-w-0"><p className="break-words font-medium">{i.description}</p>{i.product && <p className="font-mono text-xs text-ad-muted">{i.product.sku}</p>}</div>
                <p className="text-right">{i.totalCents != null ? <span className="font-semibold tabular-nums">{formatBRL(i.totalCents)}</span> : <Badge tone="warning">sem preço</Badge>}
                  {!valuesEditable && i.unitPriceCents != null && <span className="block text-xs text-ad-muted">{i.quantity} × {formatBRL(i.unitPriceCents)}</span>}</p>
              </div>
              {valuesEditable && <div className="mt-2 flex flex-wrap items-end gap-2">
                <form action={updateItemAction} className="flex flex-wrap items-end gap-2"><H /><input type="hidden" name="itemId" value={i.id} />
                  <FieldLabel label="Qtd."><Input name="quantity" type="number" min={1} defaultValue={i.quantity} className="w-24" /></FieldLabel>
                  <FieldLabel label="Preço un. (R$)"><Input name="unitPrice" inputMode="decimal" defaultValue={brl(i.unitPriceCents)} placeholder="0,00" className="w-32" /></FieldLabel>
                  {q.status === "sent" && <StepUpField stepUp={su} id={`su-item-${i.id}`} compact />}
                  <Button type="submit" size="sm" variant="secondary">Salvar item</Button></form>
                <form action={removeItemAction} className="flex items-center gap-1"><H /><input type="hidden" name="itemId" value={i.id} />{q.status === "sent" && <StepUpField stepUp={su} id={`su-remover-${i.id}`} compact />}<Button type="submit" size="sm" variant="ghost">Remover</Button></form>
              </div>}
            </li>))}</ul>}
          {/* grade pela largura do PRÓPRIO bloco (@container), não da tela: com menu + resumo ao lado, a coluna fica estreita
              mesmo no computador. Estreito: 2 colunas (Produto e Descrição na linha toda); a partir de 32rem: Produto | Descrição
              (a maior) e Qtd. | Preço | botão. */}
          {valuesEditable && <div className="@container mt-4"><form action={addItemAction} className="grid grid-cols-2 items-end gap-3 rounded-lg bg-ad-subtle p-3 @lg:grid-cols-6"><H />
            <FieldLabel label="Produto" className="col-span-2"><Select name="offerId"><option value="">— item livre —</option>{offers.map((o) => <option key={o.id} value={o.id}>{o.product.sku} · {o.product.name} ({o.label})</option>)}</Select></FieldLabel>
            <FieldLabel label="Descrição" className="col-span-2 @lg:col-span-4"><Input name="description" placeholder="só para item livre" /></FieldLabel>
            <FieldLabel label="Qtd." className="@lg:col-span-1"><Input name="quantity" type="number" min={1} defaultValue={1} /></FieldLabel>
            <FieldLabel label="Preço un. (R$)" className="@lg:col-span-2"><Input name="unitPrice" inputMode="decimal" /></FieldLabel>
            {/* R-02 §14 (C-1): enviado, adicionar item também pede o código — o campo fica no próprio formulário */}
            {q.status === "sent" && <div className="col-span-2 @lg:col-span-6"><StepUpField stepUp={su} id="su-adicionar" /></div>}
            <Button type="submit" variant="secondary" className="col-span-2 @lg:col-span-3 @lg:justify-self-end">Adicionar item</Button></form></div>}
        </Section>

        <Section title="Condições">
          {/* R-102: depois do "Aprovar" do cliente, valores travados — para mudar, reabrir e reenviar */}
          {q.status === "accepted" && <p className="mb-3 text-xs text-ad-muted" data-testid="valores-travados">O cliente já aprovou: itens, desconto e frete não mudam. Para mudar, use “Reabrir para análise” e envie de novo.</p>}
          {editable && <div className="mb-3"><ImpactPanel action={!valuesEditable ? "quote.edit_accepted" : q.status === "sent" ? "quote.edit_sent" : "quote.edit"} compact /></div>}
          <form action={termsAction} className="grid items-start gap-3 sm:grid-cols-2 lg:grid-cols-3"><H />
            <FieldLabel label="Desconto (R$)"><Input name="discount" inputMode="decimal" defaultValue={brl(q.discountCents)} disabled={!editable} readOnly={!valuesEditable} className={valuesEditable ? undefined : LOCKED} /></FieldLabel>
            <FieldLabel label="Frete (R$)" hint="obrigatório para enviar · 0 = retirada ou por conta do cliente"><Input name="shipping" inputMode="decimal" defaultValue={brl(q.shippingCents)} disabled={!editable} readOnly={!valuesEditable} className={valuesEditable ? undefined : LOCKED} /></FieldLabel>
            <FieldLabel label="Válido até"><Input name="validUntil" type="date" defaultValue={q.validUntil ? toCivilDate(q.validUntil) : ""} disabled={!editable} /></FieldLabel>
            <FieldLabel label="Nota interna" hint="não vai ao cliente" className="sm:col-span-2"><Input name="adminNotes" defaultValue={q.adminNotes ?? ""} disabled={!editable} /></FieldLabel>
            {editable && q.status === "sent" && <div className="sm:col-span-2 lg:col-span-3"><StepUpField stepUp={su} id="su-condicoes" /></div>}
            {editable && <div><Button type="submit" variant="secondary">Salvar condições</Button></div>}</form>
        </Section>
      </div>

      <aside className="grid content-start gap-5 lg:sticky lg:top-4">
        <Section title="Resumo" className="mt-4">
          <dl className="grid gap-1.5 text-sm">
            <div className="flex justify-between gap-2"><dt className="text-ad-muted">Itens</dt><dd className="tabular-nums">{formatBRL(q.totals.subtotalCents)}</dd></div>
            <div className="flex justify-between gap-2"><dt className="text-ad-muted">Desconto</dt><dd className="tabular-nums text-ad-success">− {formatBRL(q.totals.discountCents)}</dd></div>
            <div className="flex justify-between gap-2"><dt className="text-ad-muted">Frete</dt><dd className={q.shippingCents == null ? "text-ad-warning" : "tabular-nums"}>{q.shippingCents == null ? "não definido" : formatBRL(q.totals.shippingCents)}</dd></div>
            <div className="mt-1 flex justify-between gap-2 border-t border-ad-line pt-2 text-base font-semibold"><dt>Total</dt><dd className="tabular-nums">{q.totals.totalCents != null ? formatBRL(q.totals.totalCents) : "—"}</dd></div>
          </dl>
          {q.totals.pendingItems > 0 && <p className="mt-2 text-xs text-ad-warning">Total incompleto: {q.totals.pendingItems} item(ns) sem preço.</p>}
          {q.validUntil && <p className="mt-2 text-xs text-ad-muted">Válido até {q.validUntil.toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo" })}</p>}
        </Section>

        <Section title="Próximo passo" className="mt-0">
          {moves.length === 0 && <p className="text-sm text-ad-muted">{q.status === "converted" ? "Orçamento já virou pedido." : "Nenhuma ação disponível."}</p>}
          {q.status === "accepted" && <p className="mb-2 text-sm text-ad-muted">Cliente aprovou — converta em pedido abaixo.</p>}
          {/* R-73(e): o envio exige o frete (o servidor recusa sem ele); o aviso evita a ida e volta */}
          {moves.includes("sent") && q.shippingCents == null && <p className="mb-2 text-xs text-ad-warning" data-testid="falta-frete">Falta definir o frete para enviar.</p>}
          {/* B-10, decisão do dono (C1 — R-111): o destino do aviso à vista, para a equipe conferir o e-mail com o cliente antes de enviar */}
          {moves.includes("sent") && quotePublicAccessOpen() && <p className="mb-2 rounded-lg bg-ad-subtle px-3 py-2 text-sm" data-testid="aviso-destino">O aviso vai para <b className="break-all font-semibold">{q.email}</b> — confira com o cliente.</p>}
          <div className="grid gap-2">
            {moves.filter((s) => s !== "rejected").map((s) => (
              <form key={s} action={statusAction} className="grid gap-2"><H /><input type="hidden" name="status" value={s} />
                <ImpactPanel action={statusImpact(s)} compact={s === "in_progress" ? !accepted : s !== "sent" && !accepted} />
                {s === "sent" && <StepUpField stepUp={su} id="su-enviar" />}
                {s === "in_progress" && q.status === "accepted"
                  ? <ConfirmButton size="md" variant="secondary" message="Reabrir apaga a aprovação do cliente. Depois de mudar os valores, envie de novo: ele precisa aprovar outra vez. Reabrir?">Reabrir para análise</ConfirmButton>
                  : <Button type="submit" className="w-full" variant={s === "sent" || s === "in_progress" ? "primary" : "secondary"}>{s === "in_progress" && reopenable ? "Reabrir para análise" : NEXT_LABEL[s] ?? quoteStatusLabels[s]?.label}</Button>}</form>))}
            {moves.includes("rejected") && <details className="group">
              <summary className="flex min-h-11 cursor-pointer list-none items-center justify-center rounded-lg border border-ad-danger/40 px-4 text-sm font-medium text-ad-danger hover:bg-ad-danger-bg sm:min-h-9">Recusar orçamento…</summary>
              <form action={statusAction} className="mt-2 grid gap-2 rounded-lg border border-ad-danger/25 bg-ad-danger-bg/50 p-3 text-sm"><H /><input type="hidden" name="status" value="rejected" />
                <ImpactPanel action={statusImpact("rejected")} compact={!accepted} />
                <p>Recusar encerra a negociação e trava a edição. Se o cliente voltar, dá para <b>reabrir para análise</b> — a recusa continua registrada no histórico.</p>
                <Button type="submit" size="sm" variant="danger">Confirmar recusa</Button></form>
            </details>}
          </div>
          {moves.includes("sent") && <p className="mt-2 text-xs text-ad-muted">{quotePublicAccessOpen()
            ? "Ao enviar, o cliente recebe um e-mail com o link do orçamento (sem valores; ele vê os valores com o código)."
            : "A consulta de orçamentos do site está fechada: ao enviar, nenhum e-mail sai — combine com o cliente diretamente."}</p>}
          {q.status === "sent" && <p className="mt-2 text-xs text-ad-muted">Aguardando resposta do cliente em /orcamento.</p>}
          {/* B-10: situação do aviso ao cliente e o WhatsApp com a mensagem pronta (nada é enviado sozinho) */}
          {q.status === "sent" && <div className="mt-3 grid gap-2 border-t border-ad-line pt-3 text-sm" data-testid="aviso-cliente">
            <p className={q.notice.state === "failed" ? "text-ad-danger" : q.notice.state === "skipped" ? "text-ad-warning" : "text-ad-muted"}>
              {q.notice.state === "sent" ? `Aviso por e-mail enviado em ${fmt(q.notice.at)}.`
                : q.notice.state === "failed" ? "O aviso por e-mail falhou — avise pelo WhatsApp."
                : q.notice.state === "skipped" ? "Aviso por e-mail não enviado: a consulta de orçamentos do site está fechada. Combine com o cliente diretamente."
                : "Aviso por e-mail não registrado para este envio."}</p>
            {/* revisão do PR #55 (BAIXA-2): com a consulta fechada, a mensagem levaria um link que não abre — sem botão */}
            {q.notice.state === "skipped" ? null : wa.href
              ? <div className="grid gap-2"><ImpactPanel action="quote.whatsapp" compact /><a href={wa.href} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-11 items-center justify-center gap-2 rounded-lg border border-ad-line px-4 text-sm font-medium hover:bg-ad-subtle sm:min-h-9"><MessageCircle className="h-4 w-4" aria-hidden />Avisar pelo WhatsApp</a></div>
              : <p className="text-xs text-ad-warning">Avisar pelo WhatsApp: telefone não reconhecido para WhatsApp ({q.phone}).</p>}
          </div>}
        </Section>
      </aside>
    </div>

    {q.status === "accepted" && <Section title="Converter em pedido" description="Usa os preços deste orçamento, reserva o estoque e cria o pedido aguardando pagamento.">
      <form action={convertAction} className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3"><H />
        <div className="sm:col-span-2 lg:col-span-3"><ImpactPanel action="quote.convert" /></div>
        <FieldLabel label="Nome"><Input name="name" defaultValue={q.name} required /></FieldLabel>
        <FieldLabel label="E-mail"><Input name="email" type="email" defaultValue={q.email} required /></FieldLabel>
        <FieldLabel label="Telefone"><Input name="phone" defaultValue={q.phone} required /></FieldLabel>
        <FieldLabel label="CEP"><Input name="zip" defaultValue={q.zip ?? ""} required /></FieldLabel>
        <FieldLabel label="Rua"><Input name="street" required /></FieldLabel>
        <FieldLabel label="Número"><Input name="number" required /></FieldLabel>
        <FieldLabel label="Complemento"><Input name="complement" /></FieldLabel>
        <FieldLabel label="Bairro"><Input name="district" required /></FieldLabel>
        <FieldLabel label="Cidade"><Input name="city" required /></FieldLabel>
        <FieldLabel label="UF"><Input name="state" maxLength={2} required /></FieldLabel>
        <div className="sm:col-span-2 lg:col-span-3"><StepUpField stepUp={su} id="su-converter" /></div>
        <div className="sm:col-span-2 lg:col-span-3"><Button type="submit">Criar pedido</Button></div></form>
    </Section>}

    {/* "Falar com o cliente": a conversa deste orçamento (pedir informações; nada aqui muda valores — R-102) */}
    <StaffConversationPanel user={user} entity={{ kind: "quote", id: q.id }} />

    <Section title="Histórico">
      {q.history.length === 0 ? <p className="text-sm text-ad-muted">Sem registros.</p>
        : <ol className="grid gap-2 border-l-2 border-ad-line pl-4 text-sm">{q.history.map((h) => <li key={h.id} className="relative">
          <span aria-hidden className="absolute -left-[1.3rem] top-1.5 h-2.5 w-2.5 rounded-full" style={{ background: "var(--ad-c-revenue)" }} />
          <span title={h.action}>{historyLabel(h.action)}</span> <span className="text-xs text-ad-muted">· {h.createdAt.toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo", dateStyle: "short", timeStyle: "short" })}</span></li>)}</ol>}
    </Section>
  </div>);
}
