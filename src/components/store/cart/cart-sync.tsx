"use client";
import { createContext, useCallback, useContext, useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { Loader2 } from "lucide-react";
import { adjustCartToStockAction, updateCartQuantityAction } from "@/app/(storefront)/carrinho/actions";
import { quantityNoun } from "@/components/store/product/purchase-model";
import { createQuantitySync, type QuantitySync } from "./quantity-sync";

/** A mesma frase que a ação devolve quando não consegue gravar. */
const NO_ANSWER = "Não foi possível atualizar o carrinho. Tente de novo.";
const errorKey = (id: string) => `infinity:erro-carrinho:${id}`;

export type Feedback = { n: number; error?: string; notice?: string; saved?: number };
type Value = { store: QuantitySync; feedback: Record<string, Feedback>; tell: (id: string, f: Omit<Feedback, "n">) => void; leaving: boolean };
const Ctx = createContext<Value | null>(null);
export function useCartSync() { const v = useContext(Ctx); if (!v) throw new Error("fora do CartSyncProvider"); return v; }

/** Erro que sobreviveu à releitura da página (sem resposta): mostra uma vez. */
export function takeKeptError(id: string): string | null {
  try { const msg = sessionStorage.getItem(errorKey(id)); if (msg) sessionStorage.removeItem(errorKey(id)); return msg; } catch { return null; }
}

/**
 * R-243 — o carrinho inteiro espera junto. Guarda a fila das quantidades, segura a saída para o checkout (ou outra página da loja) até a
 * gravação responder e nunca fica preso: sem resposta em 10 s, avisa e relê o carrinho. Nenhum preço é calculado aqui.
 */
export function CartSyncProvider({ children }: { children: ReactNode }) {
  const router = useRouter();
  const [feedback, setFeedback] = useState<Record<string, Feedback>>({});
  const [leaving, setLeaving] = useState<string | null>(null);
  const failed = useRef(false);
  const tell = useCallback((id: string, f: Omit<Feedback, "n">) => setFeedback((all) => ({ ...all, [id]: { ...f, n: (all[id]?.n ?? 0) + 1 } })), []);
  const [store] = useState(() => createQuantitySync({
    save: (id, quantity) => updateCartQuantityAction(id, quantity),
    onSaved: (id, quantity) => tell(id, { saved: quantity }),
    onRefused: (id, message) => { failed.current = true; tell(id, { error: message }); },
    onNoAnswer: (id) => {
      failed.current = true;
      tell(id, { error: NO_ANSWER });
      try { sessionStorage.setItem(errorKey(id), NO_ANSWER); } catch { /* sem armazenamento: a releitura mostra só o número */ }
      // não se sabe o que gravou: relê do servidor — só recarrega se ele responder, para não trocar o carrinho por uma página de erro
      void fetch(window.location.pathname, { method: "HEAD", cache: "no-store", signal: AbortSignal.timeout(5_000) })
        .then((r) => { if (r.ok) window.location.reload(); }).catch(() => undefined);
    },
  }));
  useSyncExternalStore(store.subscribe, store.version, () => 0);
  const pending = store.pending();

  useEffect(() => {
    // link para outra página da loja com mudança pendente: grava primeiro, segue depois
    const onClick = (e: MouseEvent) => {
      if (!store.pending() || e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      const a = (e.target as Element).closest?.("a[href]") as HTMLAnchorElement | null;
      if (!a || (a.target && a.target !== "_self") || a.hasAttribute("download")) return;
      const url = new URL(a.href);
      if (url.origin !== window.location.origin || url.pathname === window.location.pathname) return;
      e.preventDefault(); e.stopPropagation();
      failed.current = false;
      setLeaving(url.pathname + url.search);
      store.flushAll();
    };
    const onUnload = (e: BeforeUnloadEvent) => { if (store.pending()) { e.preventDefault(); e.returnValue = ""; } };
    window.addEventListener("click", onClick, true);
    window.addEventListener("beforeunload", onUnload);
    return () => {
      window.removeEventListener("click", onClick, true);
      window.removeEventListener("beforeunload", onUnload);
      store.flushAll();   // "voltar" do navegador: o que faltava gravar vai mesmo assim
    };
  }, [store]);

  useEffect(() => {
    if (leaving === null || pending) return;
    if (!failed.current) router.push(leaving);
    setLeaving(null);
  }, [leaving, pending, router]);

  return <Ctx.Provider value={{ store, feedback, tell, leaving: leaving !== null }}>{children}</Ctx.Provider>;
}

const Busy = () => <><Loader2 className="h-4 w-4 shrink-0 animate-spin" aria-hidden />Atualizando…</>;

/** Valor calculado pelo servidor que ainda é o antigo: no lugar dele, "Atualizando…", sem mudar a altura. Sem `id`, o carrinho inteiro. */
export function WhileSaving({ id, inline = false, align = "end", className = "", children }: { id?: string; inline?: boolean; align?: "start" | "end"; className?: string; children: ReactNode }) {
  const { store } = useCartSync();
  const busy = store.pending(id);
  const Tag = inline ? "span" : "div";
  return (<Tag className={`relative block ${className}`} aria-busy={busy || undefined}>
    <Tag className={`block ${busy ? "invisible" : ""}`}>{children}</Tag>
    {busy && <span className={`absolute inset-0 flex items-center gap-1.5 whitespace-nowrap text-sm font-normal text-st-muted ${align === "end" ? "justify-end" : "justify-start"}`}><Busy /></span>}
  </Tag>);
}

/** Texto do botão de checkout enquanto a gravação pedida pelo clique não responde. */
export function CheckoutLabel({ children }: { children: ReactNode }) {
  const { leaving } = useCartSync();
  return (<span className="relative inline-flex items-center justify-center">
    <span className={`inline-flex items-center gap-2 ${leaving ? "invisible" : ""}`}>{children}</span>
    {leaving && <span className="absolute inset-0 flex items-center justify-center gap-1.5 whitespace-nowrap"><Busy /></span>}
  </span>);
}

export type StockFix = { offerId: string; productName: string; quantity: number; target: number; packQty: number; baseUnit: { one: string; many: string } };

/** BAIXA 2 da r274: o estoque caiu em uma ou várias linhas → UM ajuste no servidor (conta uma alteração no limite), com o aviso em cada linha. */
export function CartStockAdjust({ fixes }: { fixes: StockFix[] }) {
  const { tell } = useCartSync();
  const tried = useRef("");
  const signature = fixes.map((f) => `${f.offerId}:${f.target}`).join(",");
  useEffect(() => {
    if (!signature || tried.current === signature) return;
    tried.current = signature;
    const only = (f: StockFix, n: number) => `${n.toLocaleString("pt-BR")} ${quantityNoun(n, f.packQty, f.baseUnit)}`;
    // o aviso só vale depois que o servidor CONFIRMOU o ajuste; se recusar, fica só a mensagem de erro
    void adjustCartToStockAction().then((r) => {
      for (const f of fixes) tell(f.offerId, r.error ? { error: r.error } : { notice: `O estoque diminuiu: ajustamos ${f.productName} para ${only(f, f.target)} (você tinha ${only(f, f.quantity)}).` });
    }).catch(() => { for (const f of fixes) tell(f.offerId, { error: NO_ANSWER }); });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [signature]);
  return null;
}
