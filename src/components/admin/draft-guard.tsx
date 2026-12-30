"use client";
import { createContext, useCallback, useContext, useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { usePathname, useSearchParams } from "next/navigation";
import { Button, Feedback } from "./ui";
import {
  announceSignOut, claimOwner, clearDraftsOfOthers, clearPending, createDraftController, draftTimeLabel, isDraftableField, purgeExpired, resolveSubmitted, type DraftController, type DraftFields, type DraftStorage, type Recover,
} from "@/lib/draft-store";

/**
 * Rascunho local do painel (R-234 parte B — docs/03-funcionalidades/RASCUNHO_LOCAL.md). A lógica é pura e testada em `src/lib/draft-store.ts`;
 * aqui ficam só as peças do navegador: a pessoa dona do rascunho (contexto), a gravação a cada pausa de 1 s, a faixa "Recuperamos o que você digitava…",
 * o aviso de "Sem internet" (que também desliga o Salvar) e a limpeza ao sair.
 */
const Scope = createContext<string | null>(null);
/**
 * Põe a PESSOA do painel no contexto (vem da sessão do servidor, no layout). Sem ela nenhum formulário guarda ou lê rascunho.
 * r284 M1 (aprovado pelo dono): quem entra apaga só o que NÃO é dele; a sessão vencida NÃO apaga o texto da própria pessoa.
 * r286 B3/M3: quem entra vira o DONO do navegador (as abas de outra pessoa param de gravar; entrar de novo na mesma aba volta a gravar, sem recarregar).
 */
export function DraftScope({ userId, children }: { userId: string; children: ReactNode }) {
  useEffect(() => { claimOwner(storage(), userId); clearDraftsOfOthers(storage(), userId); }, [userId]);
  return <Scope.Provider value={userId}>{children}</Scope.Provider>;
}

const storage = (): DraftStorage | null => { try { return typeof window === "undefined" ? null : window.localStorage; } catch { return null; } };
/** O armazenamento da ABA: só ela sabe qual texto acabou de enviar (r286 M1). */
const sessionStore = (): DraftStorage | null => { try { return typeof window === "undefined" ? null : window.sessionStorage; } catch { return null; } };

/**
 * No layout do painel (precisa de <Suspense>): (1) limpa o que venceu ao abrir qualquer tela; (2) "Sair" apaga TUDO e ninguém mais grava (formulário
 * marcado `data-sign-out`); (3) o servidor respondeu ao envio desta aba: `?msg=`/`?ok=` → SÓ o texto que esta aba enviou sai; `?erro=` → ele fica,
 * marcado "não deu certo" (r286 M1: a resposta de outra tela não apaga o texto de uma que falhou). Não desenha nada.
 */
export function DraftLifecycle() {
  const userId = useContext(Scope);
  const search = useSearchParams();
  const pathname = usePathname();
  useEffect(() => {
    purgeExpired(storage(), Date.now());
    // r287 M1: qualquer envio de formulário do painel apaga a marca do envio anterior (o documento ouve primeiro; o formulário que guarda texto
    // longo deixa a marca nova logo depois). Assim a resposta de um envio nunca é tomada como resposta de outro.
    const onSubmit = (e: Event) => { clearPending(sessionStore()); if ((e.target as Element | null)?.closest?.("form[data-sign-out]")) announceSignOut(storage()); };
    document.addEventListener("submit", onSubmit, true);
    return () => document.removeEventListener("submit", onSubmit, true);
  }, []);
  const q = search.toString();
  // r287 M1: com resposta na URL acerta o texto enviado; sem resposta (recarregou, abriu pelo endereço, foi para outra tela) a marca se perdeu: apaga
  useEffect(() => { resolveSubmitted(storage(), sessionStore(), userId, q, Date.now()); }, [q, pathname, userId]);
  return null;
}

const onlineStore = {
  subscribe: (cb: () => void) => { window.addEventListener("online", cb); window.addEventListener("offline", cb); return () => { window.removeEventListener("online", cb); window.removeEventListener("offline", cb); }; },
  get: () => navigator.onLine,
  server: () => true,
};
export const useOnline = () => useSyncExternalStore(onlineStore.subscribe, onlineStore.get, onlineStore.server);

export type DraftResult = { ok?: boolean; error?: string } | null | undefined;
type Options = { name: string; read: () => DraftFields; apply: (f: DraftFields) => void; result?: DraftResult;
  /** Versão do registro que a tela mostra (guia). Sem ela vale a impressão dos textos que a tela mostrava (r284 M3). */
  baseId?: () => string | undefined };

/**
 * O gancho: `read` devolve os campos de texto longo de agora; `apply` põe um texto de volta na tela (só quando a pessoa clica em "Restaurar").
 * `schedule()` avisa que algo mudou (grava depois de 1 s parado); `submitNow()` grava na hora antes de enviar; `succeeded(fields?)` apaga ao salvar.
 */
export function useDraftGuard({ name, read, apply, result, baseId }: Options) {
  const userId = useContext(Scope);
  const pathname = usePathname();
  const ctrl = useRef<DraftController | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const latest = useRef({ read, apply });
  latest.current = { read, apply };
  const baseRef = useRef(baseId); baseRef.current = baseId;
  const [recover, setRecover] = useState<Recover | null>(null);
  const [enabled, setEnabled] = useState(false);
  /** Só vale "guardado" quando a última gravação deu certo (r284 B3). */
  const [stored, setStored] = useState(false);
  /** "Restaurar" não trocou o campo porque o que a pessoa digitou ali não ficou guardado (r286 M2). O segundo clique troca mesmo (r287 B2). */
  const [kept, setKept] = useState(false);
  const keptRef = useRef(false);
  const showKept = (v: boolean) => { keptRef.current = v; setKept(v); };
  /** Texto da loja que ficou sem guardar por ter dado de pessoa (r284 B2). */
  const [skipped, setSkipped] = useState<string[]>([]);
  const online = useOnline();

  const flush = useCallback(() => {
    if (timer.current) { clearTimeout(timer.current); timer.current = null; }
    const cur = latest.current.read();
    if (ctrl.current && Object.keys(cur).length) { setStored(ctrl.current.save(cur)); setSkipped(ctrl.current.skipped); }   // tela já desmontada devolve {}: nunca apaga por isso
  }, []);

  useEffect(() => {
    const c = createDraftController({ storage: storage(), userId, scope: `${pathname}#${name}`, now: Date.now, session: sessionStore(), baseId: () => baseRef.current?.() });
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
  /**
   * Salvou: some só o texto que foi ENVIADO (o do envio desta aba, ou o que o chamador diz); o que se digitou enquanto o salvamento andava continua
   * guardado (r287 B3) e um texto que a faixa ainda oferece também (r286 B2).
   */
  const succeeded = useCallback((fields?: DraftFields) => {
    if (timer.current) { clearTimeout(timer.current); timer.current = null; }
    const c = ctrl.current; if (!c) return;
    const screen = latest.current.read();
    c.succeeded(fields ?? c.sent ?? screen, screen); setRecover(c.offer()); showKept(false);
  }, []);

  const lastResult = useRef(result);
  useEffect(() => {
    if (result === lastResult.current) return;
    lastResult.current = result;
    if (result?.ok) succeeded();
    else if (result?.error) ctrl.current?.failed();
  }, [result, succeeded]);

  /** Restaurar TROCA (r286 M2/B2): o texto oferecido vai para a tela e o que estava na tela passa a ser o oferecido. Nada se perde. */
  const restore = useCallback(() => {
    const c = ctrl.current; if (!c) return;
    flush();                                                     // o que está na tela entra no armazenamento ANTES da troca
    const r = c.offer(); if (!r) { setRecover(null); return; }
    // r287 B2: campo vazio troca direto; se o que foi digitado não ficou guardado, a frase avisa e o SEGUNDO clique troca mesmo
    if (!keptRef.current && !c.canOverwrite(latest.current.read(), r.fields)) { showKept(true); return; }
    showKept(false);
    latest.current.apply(r.fields); c.accept(); setRecover(c.offer()); setStored(true);
  }, [flush]);
  const discard = useCallback(() => { ctrl.current?.discard(); setRecover(ctrl.current?.offer() ?? null); showKept(false); }, []);
  return { recover, enabled, stored, skipped, kept, online, schedule, submitNow, succeeded, restore, discard };
}

type Guard = ReturnType<typeof useDraftGuard>;

/**
 * Frases novas: as da r284 já têm o "sim" do dono (29/12); `kept` é PROPOSTA da r286 e espera o "sim". Ficam todas aqui para trocar num lugar só.
 * As outras (Recuperamos…, Sem internet…) são as já aprovadas.
 */
export const DRAFT_TEXT = {
  stale: "Este texto foi alterado depois que você começou a escrever. Se você restaurar e salvar, o seu texto entra no lugar do que está salvo agora.",
  restore: "Restaurar meu texto",
  restoreAnyway: "Restaurar mesmo assim",
  skipped: "Este texto não fica guardado neste aparelho, porque parece ter dados de uma pessoa (e-mail, telefone ou CPF). Salve para não perder.",
  /** PROPOSTA r286 (depende do "sim" do dono): só aparece quando o que foi digitado NÃO ficou guardado; o segundo clique em Restaurar troca mesmo (r287 B2). */
  kept: "Não trocamos o texto, porque o que você digitou aqui não ficou guardado. Salve ou copie o seu texto e clique de novo.",
} as const;

/** A faixa âmbar do desenho aprovado (rascunho-* e semnet-*). */
export function DraftNotices({ guard }: { guard: Guard }) {
  const [now] = useState(() => Date.now());
  const { recover, stored, kept, online, restore, discard } = guard;
  return (<div data-draft-notices className="md:col-span-2">
    {!online && (
      <Feedback kind="warning"><strong>Sem internet.</strong> Não clique em Salvar agora.{stored || recover ? " Os textos longos que você digitou estão guardados neste aparelho." : ""} Quando a internet voltar, este aviso some.</Feedback>
    )}
    {recover && (
      <Feedback kind="warning">
        <p><strong>Recuperamos o que você digitava às {draftTimeLabel(recover.savedAt, now)}.</strong>{" "}
          {recover.failedAt ? `A última vez que você tentou salvar foi às ${draftTimeLabel(recover.failedAt, now)} e não deu certo.` : "Esse texto não chegou a ser salvo."}</p>
        {recover.stale && <p className="mt-1" data-draft-stale><strong>{DRAFT_TEXT.stale}</strong></p>}
        {kept && <p className="mt-1" data-draft-kept><strong>{DRAFT_TEXT.kept}</strong></p>}
        <div className="mt-2 flex flex-wrap gap-2">
          <Button type="button" size="sm" onClick={restore}>{recover.stale ? DRAFT_TEXT.restoreAnyway : DRAFT_TEXT.restore}</Button>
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
    // põe o texto oferecido nos campos (o que estava digitado já foi guardado e passa a ser o oferecido) e abre a parte fechada que recebeu texto (r286 M2, r284 B5)
    apply: (saved) => { for (const el of fields()) { const v = saved[keyOf(el)]; if (v === undefined) continue; setNative(el, v); for (let d = el.closest("details"); d; d = d.parentElement?.closest("details") ?? null) d.setAttribute("open", ""); } },
  });
  const { schedule, submitNow, online, skipped } = guard;
  const onlineRef = useRef(online); onlineRef.current = online;

  useEffect(() => {
    const f = form(); if (!f) return;
    const onInput = (e: Event) => { if (fields().includes(e.target as HTMLTextAreaElement)) schedule(); };
    const onSubmit = (e: Event) => { if (!onlineRef.current) { e.preventDefault(); e.stopImmediatePropagation(); return; } submitNow(); };
    f.addEventListener("input", onInput); f.addEventListener("submit", onSubmit, true);
    return () => { f.removeEventListener("input", onInput); f.removeEventListener("submit", onSubmit, true); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [schedule, submitNow]);

  // texto da loja que NÃO foi guardado (tem dado de pessoa): o aviso pequeno fica colado ao campo e o leitor de tela o lê com ele (aria-describedby)
  const skippedKey = skipped.join("|");
  useEffect(() => {
    const f = form(); if (!f || !skippedKey) return;
    const undo: (() => void)[] = [];
    for (const nome of skippedKey.split("|")) {
      const el = Array.from(f.querySelectorAll<HTMLTextAreaElement>("textarea")).find((t) => t.name === nome); if (!el) continue;
      const id = `draft-skipped-${nome}`;
      const p = document.createElement("p");
      p.id = id; p.setAttribute("data-draft-skipped", nome); p.className = "mt-1 text-xs text-ad-warning"; p.textContent = DRAFT_TEXT.skipped;
      el.insertAdjacentElement("afterend", p);
      const antes = el.getAttribute("aria-describedby");
      el.setAttribute("aria-describedby", antes ? `${antes} ${id}` : id);
      undo.push(() => { p.remove(); if (antes) el.setAttribute("aria-describedby", antes); else el.removeAttribute("aria-describedby"); });
    }
    return () => undo.forEach((u) => u());
  }, [skippedKey]);

  // sem internet: o Salvar fica desligado (só o que NÓS desligamos volta a ligar)
  useEffect(() => {
    const f = form(); if (!f) return;
    const buttons = Array.from(f.querySelectorAll<HTMLButtonElement | HTMLInputElement>('button[type="submit"], button:not([type]), input[type="submit"]'));
    if (!online) for (const b of buttons) { if (!b.disabled) { b.disabled = true; b.setAttribute("data-draft-off", ""); } }
    else for (const b of buttons) { if (b.hasAttribute("data-draft-off")) { b.disabled = false; b.removeAttribute("data-draft-off"); } }
  }, [online]);

  return (<><span ref={anchor} hidden data-draft-anchor /><DraftNotices guard={guard} /></>);
}
