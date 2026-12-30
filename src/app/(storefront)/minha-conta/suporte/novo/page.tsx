import Link from "next/link";
import { ArrowLeft, Lock } from "lucide-react";
import { requireCustomer } from "@/lib/customer-session";
import { productForQuestion, supportContextOptions } from "@/modules/support/support.service";
import { NewProductQuestion, NewSupportCase } from "@/components/store/account/support-ui";
import { ItemThumb } from "@/components/store/account/item-thumb";
import { dateBR } from "@/components/store/account/order-ui";
import { SUPPORT_CATEGORIES, SUPPORT_INTENTS, supportConfig } from "@config/support";
import { brand } from "@config/brand-text";

export const dynamic = "force-dynamic";
export const metadata = { title: "Nova conversa", robots: { index: false } };

/**
 * Nova conversa (26A.2). `?tipo=&assunto=&pedido=&devolucao=1` só PRÉ-SELECIONAM a tela (vindos do pedido); o servidor
 * valida tipo/assunto (enums), o dono do pedido e resolve a devolução — o navegador nunca envia UUID nem prioridade.
 * `?produto=<slug>` ("Tire sua dúvida sobre este produto"): tela própria, com o produto já ligado; produto fora da loja ou slug
 * inválido = a tela comum (sem erro). Sem sessão, o login volta para esta mesma URL (`safeBack` aceita só este formato).
 */
export default async function NewCase({ searchParams }: { searchParams: Promise<{ tipo?: string; pedido?: string; assunto?: string; devolucao?: string; produto?: string }> }) {
  const sp = await searchParams;
  const product = await productForQuestion(sp.produto);
  const me = await requireCustomer(product ? `/minha-conta/suporte/novo?produto=${product.slug}` : "/minha-conta/suporte/novo");
  const limits = { maxFiles: supportConfig.attachments.maxPerMessage, maxBytes: supportConfig.attachments.maxBytes, maxChars: supportConfig.messageMax };
  if (product?.slug) return (<div className="grid grid-cols-[minmax(0,1fr)] max-w-3xl gap-6">
    <Link href={`/p/${product.slug}`} className="-mb-2 inline-flex min-h-10 w-fit items-center gap-1 text-sm text-st-muted hover:text-st-ink"><ArrowLeft className="h-4 w-4" aria-hidden />Voltar para o produto</Link>
    <header><h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">Tire sua dúvida sobre este produto</h1>
      <p className="mt-1 text-st-muted">Só você e a equipe {brand.name} veem esta conversa. A equipe responde aqui e avisa você por e-mail.</p></header>
    <section className="grid gap-5 rounded-2xl border border-st-line bg-st-surface p-4 sm:p-6">
      <div className="flex items-center gap-3.5 rounded-2xl border border-st-line bg-st-bg p-3">
        <ItemThumb thumb={product.thumb} size="md" />
        <div className="min-w-0"><p className="font-semibold [overflow-wrap:anywhere]">{product.name}</p>
          <p className="text-sm text-st-muted">Código {product.sku}</p></div>
      </div>
      <p className="flex flex-wrap gap-2 text-sm"><span className="rounded-full bg-st-soft px-3 py-1.5">Assunto: Produto</span><span className="rounded-full bg-st-soft px-3 py-1.5">Tipo: Dúvida</span></p>
      <NewProductQuestion productSlug={product.slug} limits={limits} />
      <p className="flex gap-2 rounded-xl bg-st-soft px-3.5 py-3 text-sm text-st-muted"><Lock className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
        O aviso por e-mail não traz o texto da resposta: ele fica guardado aqui, na sua conta.</p>
    </section>
  </div>);

  const orders = await supportContextOptions(me.id, sp.pedido);
  return (<div className="grid grid-cols-[minmax(0,1fr)] max-w-3xl gap-6">
    <Link href="/minha-conta/suporte" className="-mb-2 inline-flex min-h-10 w-fit items-center gap-1 text-sm text-st-muted hover:text-st-ink"><ArrowLeft className="h-4 w-4" aria-hidden />Atendimento</Link>
    <header><h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">Nova conversa</h1>
      <p className="mt-1 text-st-muted">Este é um canal de conversa com a equipe {brand.name}: você envia a mensagem, a equipe responde aqui (e avisa por e-mail) e você pode responder quantas vezes precisar.</p></header>
    <section className="rounded-2xl border border-st-line bg-st-surface p-4 sm:p-6">
      <NewSupportCase intents={SUPPORT_INTENTS.map(({ code, label, hint }) => ({ code, label, hint }))}
        categories={SUPPORT_CATEGORIES.map(({ code, label, needsOrder }) => ({ code, label, needsOrder }))}
        orders={orders.map((o) => ({ number: o.number, hasReturn: o.hasReturn, label: `Pedido #${o.number} · ${dateBR(o.placedAt)}${o.hasReturn ? " · com devolução" : ""}` }))}
        initial={{ intent: sp.tipo, category: sp.assunto, order: sp.pedido, aboutReturn: sp.devolucao === "1" }}
        limits={limits} />
    </section>
    <p className="text-xs text-st-muted">Uma conversa não cancela pedido, não estorna e não cria devolução sozinha. Para isso, use as opções na página do pedido — ou pergunte aqui que a equipe orienta.</p>
  </div>);
}
