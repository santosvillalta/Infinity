"use client";
import { useActionState } from "react";
import { ShoppingBag } from "lucide-react";
import { addSharedCartAction, type SharedCartState } from "@/app/(storefront)/separado/[codigo]/actions";

export function AddSharedCartButton({ code }: { code: string }) {
  const [state, action, pending] = useActionState<SharedCartState, FormData>(addSharedCartAction, {});
  return (
    <form action={action}>
      <input type="hidden" name="code" value={code} />
      {state.error && <p role="alert" className="mb-3 rounded-xl bg-amber-50 px-3.5 py-2.5 text-sm text-amber-900 dark:bg-amber-950 dark:text-amber-200">{state.error}</p>}
      <button type="submit" disabled={pending} aria-busy={pending} data-testid="separado-colocar" className="st-btn st-btn-primary min-h-12 w-full text-base disabled:opacity-60">
        <ShoppingBag className="h-4 w-4" aria-hidden />{pending ? "Colocando…" : "Colocar no meu carrinho"}
      </button>
    </form>
  );
}
