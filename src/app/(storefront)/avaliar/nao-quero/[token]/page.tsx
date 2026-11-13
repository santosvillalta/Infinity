import Link from "next/link";
import { optOutReviewInvites } from "@/modules/product-feedback/review-invites.service";

export const dynamic = "force-dynamic";
export const metadata = { title: "Pedidos de avaliação", robots: { index: false, follow: false } };

/**
 * "Não quero receber pedidos de avaliação" (R-218). 1 clique: abrir o link já descadastra (idempotente; guarda só o HMAC do e-mail). Link adulterado não grava nada e diz
 * isso com franqueza. Vale para todo e-mail de convite futuro, com ou sem conta. Não derruba links de avaliar já enviados.
 */
export default async function ReviewOptOutPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const ok = await optOutReviewInvites(token);
  return (<div className="mx-auto grid w-full max-w-3xl gap-4 px-4 py-8 sm:px-6">
    <h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">{ok ? "Pronto, não vamos mais pedir avaliações" : "Este link não é válido"}</h1>
    <p role="status" className="rounded-2xl border border-st-line bg-st-surface p-5 text-[0.95rem] text-st-muted">{ok
      ? "Você não vai mais receber e-mails pedindo avaliação das suas compras. Os e-mails sobre os seus pedidos continuam normalmente."
      : "Não conseguimos confirmar este link, então nada foi alterado. Se quiser sair da lista, fale com a gente pelo Atendimento."}</p>
    <div><Link href="/" className="st-btn st-btn-secondary min-h-12">Voltar para a loja</Link></div></div>);
}
