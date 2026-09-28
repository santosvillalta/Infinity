import Link from "next/link";
import { AlertCircle, LogOut } from "lucide-react";
import { logoutAction } from "@/app/(storefront)/entrar/actions";

/** E-mail da PRÓPRIA pessoa, parcialmente oculto (tela compartilhada/print): "fa•••@exemplo.com". */
export function maskEmail(email: string) {
  const [user, domain] = email.split("@");
  if (!domain) return "•••";
  return `${user.slice(0, Math.min(2, user.length))}•••@${domain}`;
}

/**
 * Recurso inexistente OU de outra conta (25.1 — UX segura): a MESMA tela nos dois casos, sem nada do recurso pedido.
 * Só mostra dados da conta CONECTADA (a própria pessoa) e o caminho para trocar de conta — o erro mais comum é estar
 * logado com outro e-mail. IDOR intacto: quem decide é o `where` com o dono no service.
 */
export function NotAccessible({ title, hint, backHref, backLabel, me }: { title: string; hint: string; backHref: string; backLabel: string; me: { name: string; email: string } }) {
  const first = me.name.trim().split(/\s+/)[0] || "cliente";
  return (<div className="rounded-2xl border border-st-line bg-st-surface p-6 text-center sm:p-8">
    <AlertCircle className="mx-auto h-6 w-6" aria-hidden />
    <h1 className="mt-3 text-xl font-semibold">{title}</h1>
    <p className="mt-1 text-sm text-st-muted">{hint}</p>
    <p className="mx-auto mt-4 max-w-md rounded-xl bg-st-soft px-4 py-3 text-sm" data-testid="conta-conectada">
      Você está conectado como <b>{first}</b> <span className="break-all text-st-muted">({maskEmail(me.email)})</span>.
      Se a compra foi feita com outro e-mail, saia e entre com a conta usada nela.
    </p>
    <div className="mt-5 flex flex-col items-center justify-center gap-2 sm:flex-row">
      <Link href={backHref} className="st-btn st-btn-primary min-h-12">{backLabel}</Link>
      <form action={logoutAction}><button className="st-btn st-btn-secondary min-h-12"><LogOut className="h-4 w-4" aria-hidden />Sair e entrar com outra conta</button></form>
    </div>
  </div>);
}
