import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { requireCustomer } from "@/lib/customer-session";
import { supportContextOptions } from "@/modules/support/support.service";
import { NewSupportCase } from "@/components/store/account/support-ui";
import { dateBR } from "@/components/store/account/order-ui";
import { SUPPORT_CATEGORIES, SUPPORT_INTENTS, supportConfig } from "@config/support";

export const dynamic = "force-dynamic";
export const metadata = { title: "Nova conversa", robots: { index: false } };

/**
 * Nova conversa (26A.2). `?tipo=&assunto=&pedido=&devolucao=1` só PRÉ-SELECIONAM a tela (vindos do pedido); o servidor
 * valida tipo/assunto (enums), o dono do pedido e resolve a devolução — o navegador nunca envia UUID nem prioridade.
 */
export default async function NewCase({ searchParams }: { searchParams: Promise<{ tipo?: string; pedido?: string; assunto?: string; devolucao?: string }> }) {
  const me = await requireCustomer("/minha-conta/suporte/novo");
  const sp = await searchParams;
  const orders = await supportContextOptions(me.id, sp.pedido);
  return (<div className="grid max-w-3xl gap-6">
    <Link href="/minha-conta/suporte" className="-mb-2 inline-flex min-h-10 w-fit items-center gap-1 text-sm text-st-muted hover:text-st-ink"><ArrowLeft className="h-4 w-4" aria-hidden />Atendimento</Link>
    <header><h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">Nova conversa</h1>
      <p className="mt-1 text-st-muted">Este é um canal de conversa com a equipe Infinity: você envia a mensagem, a equipe responde aqui (e avisa por e-mail) e você pode responder quantas vezes precisar.</p></header>
    <section className="rounded-2xl border border-st-line bg-st-surface p-4 sm:p-6">
      <NewSupportCase intents={SUPPORT_INTENTS.map(({ code, label, hint }) => ({ code, label, hint }))}
        categories={SUPPORT_CATEGORIES.map(({ code, label, needsOrder }) => ({ code, label, needsOrder }))}
        orders={orders.map((o) => ({ number: o.number, hasReturn: o.hasReturn, label: `Pedido #${o.number} · ${dateBR(o.placedAt)}${o.hasReturn ? " · com devolução" : ""}` }))}
        initial={{ intent: sp.tipo, category: sp.assunto, order: sp.pedido, aboutReturn: sp.devolucao === "1" }}
        limits={{ maxFiles: supportConfig.attachments.maxPerMessage, maxBytes: supportConfig.attachments.maxBytes, maxChars: supportConfig.messageMax }} />
    </section>
    <p className="text-xs text-st-muted">Uma conversa não cancela pedido, não estorna e não cria devolução sozinha. Para isso, use as opções na página do pedido — ou pergunte aqui que a equipe orienta.</p>
  </div>);
}
