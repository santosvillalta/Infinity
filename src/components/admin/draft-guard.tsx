"use client";
import { createContext, useCallback, useContext, useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { usePathname } from "next/navigation";
import { Button, Feedback } from "./ui";
import {
  clearAllDrafts, createDraftController, draftTimeLabel, isDraftableField, purgeExpired, type DraftController, type DraftFields, type DraftStorage, type Recover,
} from "@/lib/draft-store";

/**
 * Rascunho local do painel (R-234 parte B — docs/03-funcionalidades/RASCUNHO_LOCAL.md). A lógica é pura e testada em `src/lib/draft-store.ts`;
 * aqui ficam só as peças do navegador: a pessoa dona do rascunho (contexto), a gravação a cada pausa de 1 s, a faixa "Recuperamos o que você digitava…",
 * o aviso de "Sem internet" (que também desliga o Salvar) e a limpeza ao sair.
 */
const Scope = createContext<string | null>(null);
/** Põe a PESSOA do painel no contexto (vem da sessão do servidor, no layout). Sem ela nenhum formulário guarda ou lê rascunho. */
export function DraftScope({ userId, children }: { userId: string; children: ReactNode }) {
  return <Scope.Provider value={userId}>{children}</Scope.Provider>;
}

const storage = (): DraftStorage | null => { try { return typeof window === "undefined" ? null : window.localStorage; } catch { return null; } };

/** No layout do painel: limpa o que venceu ao abrir qualquer tela e apaga TUDO ao clicar em "Sair" (formulário marcado `data-sign-out`). Não desenha nada. */
export function DraftLifecycle() {
  useEffect(() => {
    purgeExpired(storage(), Date.now());
    const onSubmit = (e: Event) => { if ((e.target as Element | null)?.closest?.("form[data-sign-out]")) clearAllDrafts(storage()); };
    document.addEventListener("submit", onSubmit, true);
    return () => document.removeEventListener("submit", onSubmit, true);
  }, []);
  return null;
}
/** Na tela de entrada (sem sessão): quem chegou aqui saiu ou foi desconectado — nenhum rascunho fica para trás. */
export function DraftSweepWhenSignedOut() {
  useEffect(() => { clearAllDrafts(storage()); }, []);
  return null;
}

const onlineStore = {
  subscribe: (cb: () => void) => { window.addEventListener("online", cb); window.addEventListener("offline", cb); return () => { window.removeEventListener("online", cb); window.removeEventListener("offline", cb); }; },
  get: () => navigator.onLine,
  server: () => true,
};
export const useOnline = () => useSyncExternalStore(onlineStore.subscribe, onlineStore.get, onlineStore.server);

export type DraftResult = { ok?: boolean; error?: string } | null | undefined;
type Options = { name: string; read: () => DraftFields; apply: (f: DraftFields) => void; result?: DraftResult };

/**
 * O gancho: `read` devolve os campos de texto longo de agora; `apply` põe um texto de volta na tela (só quando a pessoa clica em "Restaurar").
 * `schedule()` avisa que algo mudou (grava depois de 1 s parado); `submitNow()` grava na hora antes de enviar; `succeeded(fields?)` apaga ao salvar.
 */
export function useDraftGuard({ name, read, apply, result }: Options) {
  const userId = useContext(Scope);
  const pathname = usePathname();
  const ctrl = useRef<DraftController | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const latest = useRef({ read, apply });
  latest.current = { read, apply };
  const [recover, setRecover] = useState<Recover | null>(null);
  const [enabled, setEnabled] = useState(false);
  const online = useOnline();

  const flush = useCallback(() => {
    if (timer.current) { clearTimeout(timer.current); timer.current = null; }
    const cur = latest.current.read();
    if (ctrl.current && Object.keys(cur).length) ctrl.current.save(cur);   // tela já desmontada devolve {}: nunca apaga por isso
  }, []);

  useEffect(() => {
    const c = createDraftController({ storage: storage(), userId, scope: `${pathname}#${name}`, now: Date.now });
    ctrl.current = c; setEnabled(c.enabled);
    setRecover(c.start(latest.current.read(), window.location.search).recover);
    // sair da página só grava se há digitação pendente: o navegador pode devolver o texto de antes ao recarregar, e isso não pode renovar as 12 horas
    const onLeave = () => { if (timer.current) flush(); };
    const onHide = () => { if (document.visibilityState === "hidden" && timer.current) flush(); };
    document.addEventListener("visibilitychange", onHide); window.addEventListener("pagehide", onLeave);
    return () => {
      document.removeEventListener("visibilitychange", onHide); window.removeEventListener("pagehide", onLeave);
      if (timer.current) flush();
      ctrl.current = null;
    };
  }, [userId, pathname, name, flush]);

  const schedule = useCallback(() => {
    if (!ctrl.current) return;
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(flush, 1000);
  }, [flush]);
  const submitNow = useCallback(() => {
    if (timer.current) { clearTimeout(timer.current); timer.current = null; }
    const cur = latest.current.read();
    if (ctrl.current && Object.keys(cur).length) ctrl.current.submit(cur);
  }, []);
  const succeeded = useCallback((fields?: DraftFields) => {
    if (timer.current) { clearTimeout(timer.current); timer.current = null; }
    ctrl.current?.succeeded(fields ?? latest.current.read()); setRecover(null);
  }, []);

  const lastResult = useRef(result);
  useEffect(() => {
    if (result === lastResult.current) return;
    lastResult.current = result;
    if (result?.ok) succeeded();
    else if (result?.error) ctrl.current?.failed();
  }, [result, succeeded]);

  const restore = useCallback(() => {
    const r = recover; if (!r || !ctrl.current) return;
    ctrl.current.accepted(); latest.current.apply(r.fields); setRecover(null);
  }, [recover]);
  const discard = useCallback(() => { ctrl.current?.discard(); setRecover(null); }, []);
  return { recover, enabled, online, schedule, submitNow, succeeded, restore, discard };
}

type Guard = ReturnType<typeof useDraftGuard>;

/** A faixa âmbar do desenho aprovado (rascunho-* e semnet-*). */
export function DraftNotices({ guard }: { guard: Guard }) {
  const [now] = useState(() => Date.now());
  const { recover, enabled, online, restore, discard } = guard;
  return (<div data-draft-notices className="md:col-span-2">
    {!online && (
      <Feedback kind="warning"><strong>Sem internet.</strong> Não clique em Salvar agora.{enabled ? " Os textos longos que você digitou estão guardados neste aparelho." : ""} Quando a internet voltar, este aviso some.</Feedback>
    )}
    {recover && (
      <Feedback kind="warning">
        <p><strong>Recuperamos o que você digitava às {draftTimeLabel(recover.savedAt, now)}.</strong>{" "}
          {recover.failedAt ? `A última vez que você tentou salvar foi às ${draftTimeLabel(recover.failedAt, now)} e não deu certo.` : "Esse texto não chegou a ser salvo."}</p>
        <div className="mt-2 flex flex-wrap gap-2">
          <Button type="button" size="sm" onClick={restore}>Restaurar meu texto</Button>
          <Button type="button" size="sm" variant="secondary" onClick={discard}>Descartar</Button>
        </div>
      </Feedback>
    )}
  </div>);
}

const keyOf = (el: HTMLTextAreaElement | HTMLInputElement) => el.name || el.id || "";
/** O React só enxerga a mudança de um campo controlado se ela vier pelo setter nativo seguido de um evento `input`. */
function setNative(el: HTMLTextAreaElement | HTMLInputElement, value: string) {
  const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
  Object.getOwnPropertyDescriptor(proto, "value")?.set?.call(el, value);
  el.dispatchEvent(new Event("input", { bubbles: true }));
}

/**
 * Coloque DENTRO do `<form>`: guarda as caixas de texto longo (`textarea`, e `input` marcado `data-draft`) pelo `name` (ou `id`).
 * Nunca guarda senha, código, CPF/CNPJ, e-mail, telefone ou endereço (ver `isDraftableField`). `result` = resposta da última ação, quando o formulário tem uma.
 */
export function FormDraftGuard({ name, result }: { name: string; result?: DraftResult }) {
  const anchor = useRef<HTMLSpanElement>(null);
  const form = () => anchor.current?.closest("form") ?? null;
  const fields = (): (HTMLTextAreaElement | HTMLInputElement)[] => {
    const f = form(); if (!f) return [];
    const seen = new Set<string>();
    return Array.from(f.querySelectorAll<HTMLTextAreaElement | HTMLInputElement>("textarea, input[data-draft]")).filter((el) => {
      const k = keyOf(el);
      if (!k || seen.has(k) || !isDraftableField({ tagName: el.tagName, type: el.type, name: el.name, id: el.id, draft: el.hasAttribute("data-draft"), autocomplete: el.autocomplete, noDraft: !!el.closest("[data-no-draft]") })) return false;
      seen.add(k); return true;
    });
  };
  const guard = useDraftGuard({
    name, result,
    read: () => Object.fromEntries(fields().map((el) => [keyOf(el), el.value])),
    apply: (saved) => { for (const el of fields()) { const v = saved[keyOf(el)]; if (v !== undefined) setNative(el, v); } },
  });
  const { schedule, submitNow, online } = guard;
  const onlineRef = useRef(online); onlineRef.current = online;

  useEffect(() => {
    const f = form(); if (!f) return;
    const onInput = (e: Event) => { if (fields().includes(e.target as HTMLTextAreaElement)) schedule(); };
    const onSubmit = (e: Event) => { if (!onlineRef.current) { e.preventDefault(); e.stopImmediatePropagation(); return; } submitNow(); };
    f.addEventListener("input", onInput); f.addEventListener("submit", onSubmit, true);
    return () => { f.removeEventListener("input", onInput); f.removeEventListener("submit", onSubmit, true); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [schedule, submitNow]);

  // sem internet: o Salvar fica desligado (só o que NÓS desligamos volta a ligar)
  useEffect(() => {
    const f = form(); if (!f) return;
    const buttons = Array.from(f.querySelectorAll<HTMLButtonElement | HTMLInputElement>('button[type="submit"], button:not([type]), input[type="submit"]'));
    if (!online) for (const b of buttons) { if (!b.disabled) { b.disabled = true; b.setAttribute("data-draft-off", ""); } }
    else for (const b of buttons) { if (b.hasAttribute("data-draft-off")) { b.disabled = false; b.removeAttribute("data-draft-off"); } }
  }, [online]);

  return (<><span ref={anchor} hidden data-draft-anchor /><DraftNotices guard={guard} /></>);
}
