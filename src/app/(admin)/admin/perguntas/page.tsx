import Link from "next/link";
import { requireCurrentUser } from "@/lib/auth";
import { hasPermission } from "@/modules/auth/rbac";
import { listQuestionsForStaff, productQuestionsEnabled } from "@/modules/product-feedback/questions.service";
import { Badge, Button, ButtonLink, Card, EmptyState, FilterTabs, PageHeader, Textarea } from "@/components/admin/ui";
import { PageFeedback } from "@/components/admin/page-feedback";
import { ImpactPanel } from "@/components/admin/impact-panel";
import { ProductThumb } from "@/components/admin/product-thumb";
import { productQuestions as cfg, QUESTION_REJECT_REASONS, type QuestionStatus } from "@config/product-feedback";
import { editAnswerAction, privateQuestionAction, publishQuestionAction, rejectQuestionAction, toggleQuestionsAction, unpublishQuestionAction } from "./actions";

export const dynamic = "force-dynamic";
export const metadata = { title: "Perguntas" };

const fmt = (d: Date | null) => (d ? new Date(d).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo", dateStyle: "short", timeStyle: "short" }) : "—");
function ago(d: Date, now: Date) {
  const min = Math.max(0, Math.round((now.getTime() - new Date(d).getTime()) / 60_000));
  if (min < 60) return min <= 1 ? "agora" : `há ${min} minutos`;
  const h = Math.round(min / 60); if (h < 24) return h === 1 ? "há 1 hora" : `há ${h} horas`;
  const days = Math.round(h / 24); return days === 1 ? "ontem" : `há ${days} dias`;
}
const STATUS: Record<QuestionStatus, { label: string; tone: "neutral" | "success" | "warning" | "info" | "danger" }> = {
  pending: { label: "Para responder", tone: "warning" }, published: { label: "Publicada", tone: "success" }, private: { label: "Respondida em particular", tone: "info" },
  rejected: { label: "Recusada", tone: "neutral" }, removed: { label: "Apagada (pelo cliente ou pelo prazo)", tone: "neutral" }, unpublished: { label: "Tirada da loja", tone: "neutral" },
};

function Reasons({ name }: { name: string }) {
  return (<fieldset className="grid gap-2"><legend className="mb-1 text-sm font-medium">Motivo (o cliente vê só este motivo, nunca o texto)</legend>
    {QUESTION_REJECT_REASONS.map((r, i) => (<label key={r.code} className="flex min-h-11 cursor-pointer items-center gap-3 rounded-lg border border-ad-line px-3 text-sm">
      <input type="radio" name={name} value={r.code} required defaultChecked={i === 0} className="h-4 w-4" />{r.label}</label>))}
  </fieldset>);
}

/**
 * PERGUNTAS (PR 2 — docs/03-funcionalidades/PRODUTO_DUVIDAS_PERGUNTAS_AVALIACOES.md §2.2). Nada vai à loja antes da resposta.
 * Ações por botão (nada por hover); o texto do cliente é TEXTO (React escapa); sem e-mail/nome do cliente na tela.
 */
export default async function QuestionsPage({ searchParams }: { searchParams: Promise<{ ver?: string; page?: string; msg?: string; erro?: string; aviso?: string }> }) {
  const user = await requireCurrentUser();
  const header = <PageHeader title="Perguntas" breadcrumbs={[{ label: "Clientes" }, { label: "Perguntas" }]}
    description="Perguntas que os clientes fazem na página dos produtos. Nada aparece na loja antes de você responder, e nunca com o nome de quem perguntou." />;
  if (!hasPermission(user, "product_feedback.moderate")) return (<div>{header}<EmptyState title="Sem permissão" description="A tela Perguntas é da Administração e do Atendimento." /></div>);
  const sp = await searchParams;
  const [q, on] = await Promise.all([listQuestionsForStaff(user, { ver: sp.ver, page: sp.page }), productQuestionsEnabled()]);
  const now = new Date(); const ver = q.filter.ver;
  const hidden = (id: string, version: number, slug: string | null) => (<><input type="hidden" name="id" value={id} /><input type="hidden" name="version" value={version} />
    <input type="hidden" name="$ver" value={ver} />{slug && <input type="hidden" name="$slug" value={slug} />}</>);

  return (<div>
    {header}
    <PageFeedback sp={sp} />
    <Card className="mb-4 flex flex-wrap items-center justify-between gap-3 p-4 text-sm">
      <div className="min-w-0"><p className="font-semibold">{on ? "Perguntas ligadas na loja" : "Perguntas desligadas na loja"}</p>
        <p className="text-ad-muted">{on ? "A página de cada produto mostra \"Perguntas e respostas\" e o formulário para quem tem conta."
          : "Ninguém consegue perguntar e nada aparece na loja. Ligue depois de colar o texto novo da Política de Privacidade."}</p></div>
      {hasPermission(user, "settings.write") && <form action={toggleQuestionsAction} className="grid gap-2">
        <input type="hidden" name="on" value={on ? "0" : "1"} /><input type="hidden" name="$ver" value={ver} />
        <ImpactPanel action="store.product_questions" compact />
        <Button type="submit" variant={on ? "secondary" : "primary"} className="min-h-11">{on ? "Desligar perguntas na loja" : "Ligar perguntas na loja"}</Button></form>}
    </Card>
    <details className="mb-4 rounded-xl border border-ad-line bg-ad-raised p-4 text-sm">
      <summary className="inline-flex min-h-10 cursor-pointer items-center font-medium">O que cada botão faz</summary>
      <div className="mt-3 grid gap-3 lg:grid-cols-2">
        <ImpactPanel action="product_question.publish" compact /><ImpactPanel action="product_question.private" compact />
        <ImpactPanel action="product_question.reject" compact /><ImpactPanel action="product_question.edit_answer" compact />
        <ImpactPanel action="product_question.unpublish" compact /></div>
    </details>
    <FilterTabs current={ver} items={[{ label: "Para responder", value: "responder", href: "/admin/perguntas", count: q.counts.responder },
      { label: "Publicadas", value: "publicadas", href: "/admin/perguntas?ver=publicadas", count: q.counts.publicadas },
      { label: "Recusadas e particulares", value: "recusadas", href: "/admin/perguntas?ver=recusadas", count: q.counts.recusadas }]} />
    {q.items.length === 0
      ? <EmptyState title={ver === "responder" ? "Nenhuma pergunta esperando resposta" : "Nada nesta aba"} description={ver === "responder" ? "Quando um cliente perguntar, a pergunta aparece aqui e você recebe um aviso por e-mail (no máximo um por hora)." : "Troque a aba acima para ver as outras."} />
      : <ol className="grid gap-3" aria-label="Perguntas">{q.items.map((it) => { const st = STATUS[it.status]; return (
        <li key={it.id}><Card className="grid gap-3 p-4">
          <div className="flex items-center gap-3">
            <ProductThumb thumb={it.product.thumb} />
            <div className="min-w-0 flex-1"><p className="font-semibold [overflow-wrap:anywhere]">{it.product.name}</p>
              <p className="text-xs text-ad-muted">Código {it.product.sku} · pergunta nº {it.number} · {ago(it.createdAt, now)}{it.hasCustomer ? "" : " · conta do cliente excluída"}</p></div>
            <Badge tone={st.tone}>{st.label}</Badge>
          </div>
          <p className="whitespace-pre-line rounded-lg bg-ad-subtle px-3.5 py-3 text-[15px] leading-relaxed [overflow-wrap:anywhere]">{it.body}</p>

          {it.status === "pending" && <>
            <form action={publishQuestionAction} className="grid gap-2">{hidden(it.id, it.version, it.product.slug)}
              <label className="grid gap-1"><span className="text-sm font-medium">Resposta (aparece na loja junto com a pergunta)</span>
                <Textarea name="answer" required minLength={cfg.answerMin} maxLength={cfg.answerMax} rows={3} placeholder="Ex.: Sim, aceita varreduras de 1/1 a 1/32." /></label>
              <p className="text-xs text-ad-muted">Não prometa prazo, preço ou estoque: a página do produto já mostra isso.</p>
              <div className="flex flex-wrap gap-2"><Button type="submit" variant="primary" className="min-h-11">Responder e publicar</Button></div>
            </form>
            <div className="flex flex-wrap gap-2 border-t border-ad-line pt-3">
              {it.hasCustomer && <form action={privateQuestionAction}>{hidden(it.id, it.version, null)}
                <Button type="submit" variant="secondary" className="min-h-11">Responder em particular</Button></form>}
              <details className="w-full sm:w-auto"><summary className="inline-flex min-h-11 cursor-pointer items-center rounded-lg border border-ad-danger/40 px-4 text-sm font-semibold text-ad-danger">Recusar…</summary>
                <form action={rejectQuestionAction} className="mt-3 grid max-w-xl gap-3">{hidden(it.id, it.version, null)}<Reasons name="reason" />
                  <div><Button type="submit" variant="danger" className="min-h-11">Confirmar recusa</Button></div></form></details>
            </div>
          </>}

          {it.status === "published" && <>
            <div className="rounded-lg border-l-4 border-ad-line-strong px-3.5 py-2 text-sm"><p className="text-xs font-semibold text-ad-muted">Resposta publicada · {fmt(it.answeredAt)}{it.answeredBy ? ` · ${it.answeredBy}` : ""}</p>
              <p className="whitespace-pre-line [overflow-wrap:anywhere]">{it.answer}</p></div>
            <div className="flex flex-wrap gap-2">
              {it.product.slug && <a href={`/p/${it.product.slug}#perguntas`} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-11 items-center rounded-lg border border-ad-line-strong px-4 text-sm font-medium hover:bg-ad-subtle">Ver na loja</a>}
              <details className="w-full sm:w-auto"><summary className="inline-flex min-h-11 cursor-pointer items-center rounded-lg border border-ad-line-strong px-4 text-sm font-medium">Corrigir resposta</summary>
                <form action={editAnswerAction} className="mt-3 grid max-w-xl gap-2">{hidden(it.id, it.version, it.product.slug)}
                  <Textarea name="answer" required minLength={cfg.answerMin} maxLength={cfg.answerMax} rows={3} defaultValue={it.answer ?? ""} aria-label="Resposta corrigida" />
                  <div><Button type="submit" variant="secondary" className="min-h-11">Salvar resposta</Button></div></form></details>
              <details className="w-full sm:w-auto"><summary className="inline-flex min-h-11 cursor-pointer items-center rounded-lg border border-ad-danger/40 px-4 text-sm font-semibold text-ad-danger">Tirar da loja…</summary>
                <form action={unpublishQuestionAction} className="mt-3 grid max-w-xl gap-3">{hidden(it.id, it.version, it.product.slug)}<Reasons name="reason" />
                  <div><Button type="submit" variant="danger" className="min-h-11">Tirar da loja</Button></div></form></details>
            </div>
          </>}

          {it.reasonLabel && (it.status === "rejected" || it.status === "unpublished") && <p className="text-sm text-ad-muted">Motivo: {it.reasonLabel}</p>}
          {it.caseNumber && <p className="text-sm"><Link className="ui-link" href={`/admin/atendimento/${it.caseNumber}`}>Abrir a conversa nº {it.caseNumber} no Atendimento</Link></p>}
        </Card></li>); })}</ol>}
    {q.pages > 1 && <nav aria-label="Páginas" className="mt-4 flex flex-wrap gap-2">
      {Array.from({ length: q.pages }, (_, i) => i + 1).map((p) => (
        <ButtonLink key={p} href={`/admin/perguntas?ver=${ver}&page=${p}`} variant={p === q.filter.page ? "primary" : "secondary"} size="sm" aria-current={p === q.filter.page ? "page" : undefined}>{p}</ButtonLink>))}</nav>}
  </div>);
}
