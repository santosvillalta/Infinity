"use client";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { startTransition } from "react";
import { ArrowRight, MessageCircle, Package, ShoppingBag } from "lucide-react";
import { ERROR_TEXT, isPurchasePath } from "@/lib/error-screen";

/**
 * R-234 parte A: corpo da tela de erro da LOJA (usado por `(storefront)/error.tsx` e por `app/error.tsx`). Sem banco nem serviços.
 * Nunca mostra a mensagem do erro. Páginas de compra e pagamento têm texto próprio: manda NÃO pagar de novo e não fala de carrinho.
 */
export function StoreError({ reset }: { reset: () => void }) {
  const pathname = usePathname() ?? "/";
  const router = useRouter();
  const purchase = isPurchasePath(pathname);
  const T = ERROR_TEXT.store;
  const paths = purchase
    ? [{ href: "/meus-pedidos", label: "Ver meus pedidos", hint: "Confira se o pedido já aparece por lá", icon: ShoppingBag },
       { href: "/institucional/contato", label: "Falar com o atendimento", hint: "Conte o que aconteceu e a gente confere", icon: MessageCircle }]
    : [{ href: "/c", label: "Ver todos os produtos", hint: "Pixels, módulos, placas e componentes", icon: Package },
       { href: "/institucional/contato", label: "Falar com o atendimento", hint: "Tire dúvidas antes de comprar", icon: MessageCircle }];
  return (
    <div role="alert" className="mx-auto max-w-2xl py-10 sm:py-16" data-testid="erro-loja">
      <p className="text-sm font-semibold uppercase tracking-[0.14em] text-st-muted">{T.eyebrow}</p>
      <h1 className="mt-2 text-3xl font-semibold tracking-tight sm:text-4xl">{T.title}</h1>
      <p className="mt-3 text-st-muted">{purchase ? T.purchase.body : T.default.body}</p>
      <div className="mt-6 flex flex-wrap gap-2">
        {/* refresh() pede a página de novo ao servidor; reset() redesenha a tela depois (só reset() não refaz a leitura do servidor) */}
        <button type="button" className="st-btn st-btn-primary" onClick={() => startTransition(() => { router.refresh(); reset(); })}>{T.retry}</button>
        <Link href="/" className="st-btn st-btn-secondary">{T.home}</Link>
      </div>
      <ul className="mt-8 grid gap-3">
        {paths.map((p) => { const I = p.icon; return (<li key={p.href}>
          <Link href={p.href} className="st-tile"><span className="st-tile-icon grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-st-soft"><I className="h-5 w-5" aria-hidden /></span>
            <span className="min-w-0 flex-1"><span className="block font-medium">{p.label}</span><span className="block text-sm text-st-muted">{p.hint}</span></span>
            <ArrowRight className="st-shift h-4 w-4 text-st-muted" aria-hidden /></Link></li>); })}
      </ul>
    </div>
  );
}
