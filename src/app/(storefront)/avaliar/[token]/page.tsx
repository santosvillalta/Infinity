import Link from "next/link";
import { redirect } from "next/navigation";
import { inviteReviewView } from "@/modules/product-feedback/review-invites.service";
import { ItemThumb } from "@/components/store/account/item-thumb";
import { ReviewForm } from "@/components/store/account/review-form";
import { productReviews as cfg, RATING_LABELS } from "@config/product-feedback";
import { saveInviteReviewAction } from "../actions";

export const dynamic = "force-dynamic";
export const metadata = { title: "Avaliar produto", robots: { index: false, follow: false } };

const MSG = {
  used: { title: "Você já avaliou este produto", text: "Este link já foi usado. Obrigado por contar como foi a sua compra!" },
  expired: { title: "Este link venceu", text: "O link de avaliação vale por 30 dias. Se você tem conta na loja, entre e avalie em \"Avaliações\"." },
  unavailable: { title: "Este link não está disponível", text: "A avaliação deste produto não está aberta agora, ou o pedido mudou. Se você tem conta na loja, veja em \"Avaliações\"." },
} as const;

/**
 * Avaliar pelo link do e-mail (R-218 — docs/03-funcionalidades/CONVITE_AVALIACAO_EMAIL.md). Funciona sem conta: o token do link é a prova (assinado, uso único por pedido e
 * produto, 30 dias). Token mal formado ou adulterado cai no fluxo normal de login. Nada de dado pessoal na tela além do nome do produto e do número do pedido.
 */
export default async function InviteReviewPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const v = await inviteReviewView(token);
  if (v.state === "invalid") redirect("/minha-conta/avaliacoes");                    // sem token válido: fluxo normal de login
  if (v.state !== "ok") return (<div className="mx-auto grid w-full max-w-3xl gap-4 px-4 py-8 sm:px-6">
    <h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">{MSG[v.state].title}</h1>
    <p className="rounded-2xl border border-st-line bg-st-surface p-5 text-[0.95rem] text-st-muted">{MSG[v.state].text}</p>
    <div><Link href="/minha-conta/avaliacoes" className="st-btn st-btn-secondary min-h-12">Ir para Avaliações</Link></div></div>);
  return (<div className="mx-auto grid w-full max-w-3xl gap-6 px-4 py-8 sm:px-6">
    <header><h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">Como foi sua compra?</h1>
      <p className="mt-1 text-st-muted">Conte para outros clientes o que você achou. Leva um minuto.</p></header>
    <section className="grid gap-5 rounded-2xl border border-st-line bg-st-surface p-4 sm:p-6">
      <div className="flex items-center gap-3.5 rounded-2xl border border-st-line bg-st-bg p-3"><ItemThumb thumb={v.thumb} size="md" />
        <div className="min-w-0"><p className="font-semibold [overflow-wrap:anywhere]">{v.productName}</p><p className="text-sm text-st-muted">Pedido nº {v.orderNumber}</p></div></div>
      <ReviewForm productSlug={v.productSlug} labels={RATING_LABELS} nameExample={v.nameExample} max={cfg.bodyMax} token={token} action={saveInviteReviewAction}
        initial={v.defaultAnonymous ? { rating: 0, body: "", anonymous: true } : undefined} />
    </section></div>);
}
