import Link from "next/link";
import { optOutStatus } from "@/modules/product-feedback/review-invites.service";
import { confirmReviewOptOutAction } from "../../actions";

export const dynamic = "force-dynamic";
export const metadata = { title: "Pedidos de avaliação", robots: { index: false, follow: false } };

/**
 * "Não quero receber pedidos de avaliação" (R-218; r230 M-1). Abrir o link NÃO descadastra: esta página só LÊ (um scanner de e-mail ou a prévia do link abrem o
 * endereço sozinhos). O descadastro é o POST do botão (server action `confirmReviewOptOutAction`) ou o 1 clique do `List-Unsubscribe-Post` (rota `/api/avaliar/descadastro`).
 * Link adulterado: nada acontece e a página diz isso. Vale para todo e-mail de convite futuro, com ou sem conta; não derruba links de avaliar já enviados.
 */
export default async function ReviewOptOutPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const st = await optOutStatus(token);
  const shell = (title: string, children: React.ReactNode) => (<div className="mx-auto grid w-full max-w-3xl gap-4 px-4 py-8 sm:px-6">
    <h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">{title}</h1>{children}</div>);
  const back = <div><Link href="/" className="st-btn st-btn-secondary min-h-12">Voltar para a loja</Link></div>;
  if (st === "invalid") return shell("Este link não é válido", <>
    <p role="status" className="rounded-2xl border border-st-line bg-st-surface p-5 text-[0.95rem] text-st-muted">Não conseguimos confirmar este link, então nada foi alterado. Se quiser sair da lista, fale com a gente pelo Atendimento.</p>{back}</>);
  if (st === "done") return shell("Pronto, não vamos mais pedir avaliações", <>
    <p role="status" className="rounded-2xl border border-st-line bg-st-surface p-5 text-[0.95rem] text-st-muted">Você não vai mais receber e-mails pedindo avaliação das suas compras. Os e-mails sobre os seus pedidos continuam normalmente.</p>{back}</>);
  return shell("Não quer mais receber pedidos de avaliação?", <>
    <p className="rounded-2xl border border-st-line bg-st-surface p-5 text-[0.95rem] text-st-muted">Se você confirmar, deixamos de mandar este e-mail depois das suas compras. Os e-mails sobre os seus pedidos continuam normalmente.</p>
    <form action={confirmReviewOptOutAction} className="flex flex-wrap gap-3"><input type="hidden" name="token" value={token} />
      <button type="submit" className="st-btn st-btn-primary min-h-12">Não quero mais receber</button>
      <Link href="/" className="st-btn st-btn-secondary min-h-12">Voltar para a loja</Link></form></>);
}
