import Link from "next/link";
import { requireCustomer } from "@/lib/customer-session";
import { listMyQuestions } from "@/modules/product-feedback/questions.service";
import { removeMyQuestionAction } from "./actions";
import { brand } from "@config/brand-text";

export const dynamic = "force-dynamic";
export const metadata = { title: "Minhas perguntas", robots: { index: false } };

const dateBR = (d: Date) => new Date(d).toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo" });
/** mensagem da ação: só textos fixos do servidor */
const MSGS = new Set(["Pergunta apagada. Se ela estava publicada, já saiu da página do produto.", "Não encontramos essa pergunta na sua conta.", "Não foi possível apagar agora. Tente de novo em instantes."]);

/**
 * Perguntas públicas que a PRÓPRIA pessoa fez (PR 2 — desenho §2.1/§6): situação, a resposta publicada e "Apagar" (texto apagado de
 * verdade). Só da conta da sessão (dono no serviço).
 */
export default async function MyQuestionsPage({ searchParams }: { searchParams: Promise<{ msg?: string }> }) {
  const me = await requireCustomer("/minha-conta/perguntas");
  const sp = await searchParams;
  const items = await listMyQuestions(me.id);
  return (<div className="grid grid-cols-[minmax(0,1fr)] max-w-3xl gap-6">
    <header><h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">Minhas perguntas</h1>
      <p className="mt-1 text-st-muted">Perguntas que você fez na página dos produtos. Elas aparecem na loja, sem o seu nome, depois que {brand.the} responde. Você pode apagar quando quiser.</p></header>
    {sp.msg && MSGS.has(sp.msg) && <p role="status" className="rounded-2xl bg-st-soft p-4 text-sm">{sp.msg}</p>}
    {items.length === 0
      ? <div className="rounded-2xl border border-dashed border-st-line-strong p-5"><p className="font-semibold">Você ainda não fez perguntas</p>
          <p className="mt-1 text-sm text-st-muted">Na página de um produto, use &quot;Perguntas e respostas&quot; para perguntar em público, ou &quot;Tire sua dúvida sobre este produto&quot; para falar em particular.</p></div>
      : <ol className="grid gap-3">{items.map((q) => (
        <li key={q.number} className="grid gap-2.5 rounded-2xl border border-st-line bg-st-surface p-4 sm:p-5">
          <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
            <p className="font-semibold [overflow-wrap:anywhere]">{q.productSlug ? <Link href={`/p/${q.productSlug}#perguntas`} className="ui-link">{q.productName}</Link> : q.productName}</p>
            <span className="text-xs text-st-muted">{dateBR(q.createdAt)}</span></div>
          <p className="text-sm"><span className="rounded-full bg-st-soft px-2.5 py-1 font-medium">{q.statusLabel}</span>{q.reasonLabel && <span className="ml-2 text-st-muted">Motivo: {q.reasonLabel}</span>}</p>
          {q.body !== null && <p className="whitespace-pre-line [overflow-wrap:anywhere]">{q.body}</p>}
          {q.answer && <p className="whitespace-pre-line rounded-xl border-l-4 border-st-line-strong bg-st-soft px-3.5 py-2.5 text-sm [overflow-wrap:anywhere]"><b className="block text-xs">Resposta {brand.of}</b>{q.answer}</p>}
          {q.caseNumber && <p className="text-sm"><Link href={`/minha-conta/suporte/${q.caseNumber}`} className="ui-link">Ver a conversa particular</Link>
            {q.status === "private" && <span className="text-st-muted"> — o texto da pergunta está lá e segue as regras do Atendimento.</span>}</p>}
          {q.canRemove && <details className="text-sm"><summary className="inline-flex min-h-11 cursor-pointer items-center font-medium text-st-muted">Apagar esta pergunta…</summary>
            <form action={removeMyQuestionAction} className="mt-2 grid gap-2 rounded-xl bg-st-soft p-3"><input type="hidden" name="numero" value={q.number} />
              <p>O texto é apagado de verdade e, se estiver publicada, sai da página do produto. Não dá para desfazer.</p>
              <div><button type="submit" className="st-btn st-btn-secondary min-h-11">Apagar pergunta</button></div></form></details>}
        </li>))}</ol>}
  </div>);
}
