"use client";
import { createContext, useCallback, useContext, useEffect, useRef, useState, useSyncExternalStore, useTransition, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { Loader2 } from "lucide-react";
import { adjustCartToStockAction, removeCartLineAction, updateCartQuantityAction } from "@/app/(storefront)/carrinho/actions";
import { quantityNoun } from "@/components/store/product/purchase-model";
import { createQuantitySync, type QuantitySync } from "./quantity-sync";
import { forgetNotInCart, keepError, keepLost, takeKeptLost } from "./kept-notices";

/** A mesma frase que a ação devolve quando não consegue gravar. */
const NO_ANSWER = "Não foi possível atualizar o carrinho. Tente de novo.";
/** releitura que não volta neste prazo deixa de segurar o checkout */
const REREAD_LIMIT_MS = 15_000;
/** quanto tempo se insiste até o servidor mostrar o que foi pedido (a gravação pode estar no caminho) */
const SETTLE_LIMIT_MS = 10_000;

/**
 * M1 da r293: o que ainda gravava quando o carrinho fechou. Vive fora do componente para a PRÓXIMA abertura saber que a cópia que o
 * navegador guardou (voltar/avançar) pode estar velha e reler do servidor antes de aceitar cliques.
 */
type Owed = { settled: boolean; want: Map<string, number | null>; /** linhas cuja gravação ficou sem resposta depois de o carrinho fechar */ lost: Set<string> };
let owed: Owed | null = null;

function leaveBehind(store: QuantitySync) {
  if (!store.pending()) return;
  const left: Owed = { settled: false, want: store.wanted(), lost: new Set() };
  owed = left;
  store.leave();
  void store.settle().then(() => { left.settled = true; });
}

/** `down` = a pergunta nem chegou (sem internet, ou servidor que não aceita a conexão). Loja lenta estoura o prazo e NÃO conta. */
const ifServerAnswers = (then: () => void, down?: () => void) => fetch(window.location.pathname, { method: "HEAD", cache: "no-store", signal: AbortSignal.timeout(5_000) })
  .then((r) => { if (r.ok) then(); }, (e) => { if (e instanceof TypeError) down?.(); }).catch(() => undefined);

/** `tries` = releituras feitas; `asked` = vezes que se perguntou se o servidor responde; `final` = não precisa de outra releitura */
const IDLE = { tries: 0, asked: 0, asking: false, final: false, since: 0 };

export type Feedback = { n: number; error?: string; notice?: string; saved?: number };
type Value = { store: QuantitySync; feedback: Record<string, Feedback>; tell: (id: string, f: Omit<Feedback, "n">) => void; leaving: boolean;
  /** relendo o carrinho do servidor: nenhum número na tela vale até terminar, e a tela fica coberta (menos sem internet, com o aviso à vista) */
  syncing: boolean;
  /** falta reler, mesmo com a tela descoberta por falta de internet */
  rereading: boolean;
  /** a linha diz o aviso que está mostrando (`null` = nenhum): só ele atravessa uma recarga */
  showing: (id: string, message: string | null) => void };
const Ctx = createContext<Value | null>(null);
export function useCartSync() { const v = useContext(Ctx); if (!v) throw new Error("fora do CartSyncProvider"); return v; }

/** Carrinho vazio: nenhum aviso guardado tem onde aparecer. */
export function ForgetCartNotices() {
  useEffect(() => forgetNotInCart([]), []);
  return null;
}

/**
 * R-243 — o carrinho inteiro espera junto. Guarda a fila das quantidades, segura a saída para o checkout (ou outra página da loja) até a
 * gravação responder e nunca fica preso: sem resposta em 10 s, avisa e relê o carrinho. Nenhum preço é calculado aqui.
 * `server` = o número de cada linha como o servidor mandou.
 */
export function CartSyncProvider({ server, children }: { server: Record<string, number>; children: ReactNode }) {
  const router = useRouter();
  const [feedback, setFeedback] = useState<Record<string, Feedback>>({});
  const [leaving, setLeaving] = useState<string | null>(null);
  const [syncing, setSyncing] = useState(() => owed !== null);
  const [late, setLate] = useState(false);
  /** item 8: gravação sem resposta E loja fora de alcance — fica só o aviso, com os botões na tela */
  const [offline, setOffline] = useState(false);
  const unanswered = useRef(false);
  const [round, setRound] = useState(0);
  const [reading, startReading] = useTransition();
  const failed = useRef(false);
  const mounted = useRef(true);
  const read = useRef({ ...IDLE });
  /** quem espera a releitura terminar para mandar a próxima gravação */
  const afterRead = useRef<(() => void)[]>([]);
  /** avisos que estão na tela, por linha */
  const onScreen = useRef(new Map<string, string>());
  const showing = useCallback((id: string, message: string | null) => { if (message) onScreen.current.set(id, message); else onScreen.current.delete(id); }, []);
  const release = useCallback(() => { afterRead.current.splice(0).forEach((free) => free()); }, []);
  const tell = useCallback((id: string, f: Omit<Feedback, "n">) => setFeedback((all) => ({ ...all, [id]: { ...f, n: (all[id]?.n ?? 0) + 1 } })), []);
  // navegar para a própria página relê do servidor e solta a fila do Next quando uma gravação travou — sem recarregar e sem "quer sair?"
  const reread = useCallback(() => { startReading(() => { router.replace(window.location.pathname + window.location.search, { scroll: false }); }); }, [router]);

  const [store] = useState(() => createQuantitySync({
    save: (id, quantity) => updateCartQuantityAction(id, quantity),
    remove: (id) => removeCartLineAction(id),
    onSaved: (id, quantity) => tell(id, { saved: quantity }),
    onRefused: (id, message) => { failed.current = true; if (mounted.current) tell(id, { error: message }); else keepError(id, message); },
    onNoAnswer: (id) => {
      failed.current = true;
      tell(id, { error: NO_ANSWER });
      // Com a tela fechada não há o que reler: a próxima abertura relê e compara com o que foi pedido.
      if (!mounted.current) { owed?.lost.add(id); return; }
      // não se sabe o que gravou: cobre o número desde já e relê do servidor (só quando ele responder).
      // A próxima gravação só sai quando a releitura TERMINA: o Next 15.5 perde a ação enviada enquanto uma navegação interrompe outra.
      return new Promise<void>((free) => {
        afterRead.current.push(free);
        setTimeout(free, REREAD_LIMIT_MS);
        unanswered.current = true;
        Object.assign(read.current, { tries: 0, final: true, asked: 0 });   // pergunta já: sem rede, a resposta vem na hora
        setSyncing(true); setRound((r) => r + 1);
      });
    },
  }));
  useSyncExternalStore(store.subscribe, store.version, () => 0);
  const latest = useRef({ syncing });
  latest.current = { syncing };
  const pending = store.pending();
  const covered = syncing && !offline;
  const held = covered && !late;
  const holding = useRef(held);
  holding.current = held;

  useEffect(() => { if (!reading) release(); }, [reading, release]);
  useEffect(() => release, [release]);

  // relê até o servidor mostrar o que foi pedido, ou até as gravações terminarem, ou até o prazo
  const seen = Object.entries(server).join();
  useEffect(() => {
    const state = read.current;
    if (!syncing || reading || state.asking) return;
    const missing = [...(owed?.want ?? [])].filter(([id, q]) => (server[id] ?? null) !== q).map(([id]) => id);
    if (state.tries > 0 && (state.final || !missing.length)) {
      // gravação da saída sem resposta E a loja não mostra o que foi pedido: avisa (só a falta de resposta não basta — o
      // navegador descarta a resposta quando há navegação no meio, mesmo de uma gravação que valeu)
      for (const id of missing) if (owed?.lost.has(id)) tell(id, { error: NO_ANSWER });
      owed = null; read.current = { ...IDLE }; unanswered.current = false; setSyncing(false); return;
    }
    if (!state.since) state.since = Date.now();
    const wait = setTimeout(() => {
      state.asking = true;
      // navegar sem o servidor trocaria o carrinho pela página de erro: pergunta antes, e tenta de novo até ele responder
      void ifServerAnswers(() => {
        if (!mounted.current) return;
        setOffline(false);
        state.tries += 1;
        state.final ||= owed === null || owed.settled || Date.now() - state.since >= SETTLE_LIMIT_MS;
        reread();
      }, () => {
        // só com o aviso à vista: a tela guardada pelo navegador, sem aviso, continua coberta (o número pode ser velho)
        if (!mounted.current || !unanswered.current) return;
        setOffline(true);
        release();                                     // nenhuma releitura vai sair: a próxima gravação não espera por ela
      }).finally(() => { state.asking = false; setRound((r) => r + 1); });
    }, state.asked === 0 ? 0 : state.asked > 10 ? 5_000 : 1_000);
    state.asked += 1;
    return () => clearTimeout(wait);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [syncing, reading, seen, round, reread]);

  useEffect(() => {
    if (!syncing) { setLate(false); return; }
    const reload = () => {
      if (!mounted.current || !latest.current.syncing) return;   // a releitura terminou enquanto se perguntava ao servidor
      // a recarga apaga a memória da tela: o aviso que está nela e o que ficou sem resposta na saída vão para o navegador
      for (const [id, message] of onScreen.current) keepError(id, message);
      for (const id of owed?.lost ?? []) keepLost(id, owed?.want.get(id) ?? null);
      window.location.reload();
    };
    const limit = setTimeout(() => { setLate(true); void ifServerAnswers(reload); }, REREAD_LIMIT_MS);
    return () => clearTimeout(limit);
  }, [syncing]);

  // depois da recarga: avisa só se a loja não mostra o que tinha sido pedido (uma gravação que valeu não gera aviso)
  useEffect(() => {
    forgetNotInCart(Object.keys(server));
    for (const [id, want] of takeKeptLost()) if (server[id] !== want) tell(id, { error: NO_ANSWER });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    mounted.current = true;
    const busy = () => store.pending() || holding.current;
    const goAfterSaving = (to: string) => { failed.current = false; setLeaving(to); store.settle().catch(() => undefined); };
    // link para outra página da loja com mudança pendente: grava primeiro, segue depois
    const onClick = (e: MouseEvent) => {
      if (!busy() || e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      const a = (e.target as Element).closest?.("a[href]") as HTMLAnchorElement | null;
      if (!a || (a.target && a.target !== "_self") || a.hasAttribute("download")) return;
      const url = new URL(a.href);
      if (url.origin !== window.location.origin || (url.pathname === window.location.pathname && url.hash)) return;
      e.preventDefault(); e.stopPropagation();
      goAfterSaving(url.pathname + url.search);
    };
    // B5 da r293: a busca do topo é um formulário GET — sai da página como um link, então grava antes também
    const onSubmit = (e: SubmitEvent) => {
      const form = e.target as HTMLFormElement;
      if (!busy() || e.defaultPrevented || (form.getAttribute("method") ?? "get").toLowerCase() !== "get") return;
      const url = new URL(form.action, window.location.href);
      if (url.origin !== window.location.origin) return;
      e.preventDefault();
      url.search = new URLSearchParams([...new FormData(form)].map(([k, v]) => [k, String(v)])).toString();
      goAfterSaving(url.pathname + url.search);
    };
    const onUnload = (e: BeforeUnloadEvent) => { if (store.pending()) { e.preventDefault(); e.returnValue = ""; } };
    const onHide = () => leaveBehind(store);
    // tela guardada inteira pelo navegador (voltar no celular): o que está nela é de quando saiu
    const onShow = (e: PageTransitionEvent) => {
      if (!e.persisted) return;
      owed ??= { settled: true, want: new Map(), lost: new Set() };
      read.current = { ...IDLE };
      unanswered.current = false; setOffline(false);
      setSyncing(true); setRound((r) => r + 1);
    };
    window.addEventListener("click", onClick, true);
    window.addEventListener("submit", onSubmit, true);
    window.addEventListener("beforeunload", onUnload);
    window.addEventListener("pagehide", onHide);
    window.addEventListener("pageshow", onShow);
    return () => {
      mounted.current = false;
      window.removeEventListener("click", onClick, true);
      window.removeEventListener("submit", onSubmit, true);
      window.removeEventListener("beforeunload", onUnload);
      window.removeEventListener("pagehide", onHide);
      window.removeEventListener("pageshow", onShow);
      leaveBehind(store);   // "voltar" do navegador: o que faltava gravar vai mesmo assim
    };
  }, [store]);

  useEffect(() => {
    if (leaving === null || pending || held) return;
    if (!failed.current) router.push(leaving);
    setLeaving(null);
  }, [leaving, pending, held, router]);

  return <Ctx.Provider value={{ store, feedback, tell, showing, leaving: leaving !== null, syncing: covered, rereading: syncing }}>{children}</Ctx.Provider>;
}

const Busy = () => <><Loader2 className="h-4 w-4 shrink-0 animate-spin" aria-hidden />Atualizando…</>;

type CoverProps = { inline?: boolean; align?: "start" | "end"; className?: string; children: ReactNode };
/** No lugar do conteúdo, "Atualizando…", sem mudar a altura. */
function Cover({ busy, inline = false, align = "end", className = "", children }: CoverProps & { busy: boolean }) {
  const Tag = inline ? "span" : "div";
  return (<Tag className={`relative block ${className}`} aria-busy={busy || undefined}>
    <Tag className={`block ${busy ? "invisible" : ""}`}>{children}</Tag>
    {busy && <span className={`absolute inset-0 flex items-center gap-1.5 whitespace-nowrap text-sm font-normal text-st-muted ${align === "end" ? "justify-end" : "justify-start"}`}><Busy /></span>}
  </Tag>);
}

/** Valor calculado pelo servidor que ainda é o antigo. Sem `id`, o carrinho inteiro. */
export function WhileSaving({ id, ...props }: CoverProps & { id?: string }) {
  const { store, syncing } = useCartSync();
  return <Cover busy={syncing || store.pending(id)} {...props} />;
}

/** O que o cliente mesmo escolheu (o número do campo): só é coberto quando a tela inteira está sendo relida. */
export function WhileSyncing(props: CoverProps) {
  const { syncing } = useCartSync();
  return <Cover busy={syncing} {...props} />;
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
  const { tell, rereading: syncing } = useCartSync();      // o ajuste espera a releitura de verdade, não a tela descoberta
  const tried = useRef("");
  const signature = syncing ? "" : fixes.map((f) => `${f.offerId}:${f.target}`).join(",");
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
