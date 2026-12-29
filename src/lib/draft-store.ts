/**
 * Rascunho local do painel (R-234 parte B — docs/03-funcionalidades/RASCUNHO_LOCAL.md). Guarda no NAVEGADOR o texto longo que a pessoa está
 * digitando (produto, políticas, parceiros, guias), para uma tela de erro, uma queda de internet ou uma aba fechada não levarem o trabalho.
 * Tudo aqui é PURO: o armazenamento e o relógio entram por parâmetro (testável sem navegador); `draft-guard.tsx` só cola isto ao DOM.
 *
 * Regras (as do dono, 29/12): só texto longo (nunca senha, código do aplicativo, CPF/CNPJ, telefone, e-mail, endereço, chave nem dado de cliente);
 * chave por PESSOA + endereço + formulário (uma pessoa nunca lê o rascunho de outra no mesmo computador); validade de 12 horas; apagado ao salvar,
 * ao sair e ao vencer; NUNCA restaurado sozinho (só oferecido: a pessoa decide).
 */
export const DRAFT_PREFIX = "infinity:rascunho:v1:";
/** Doze horas. A frase "fica guardado por 12 horas" (tela de erro do painel) depende deste número. */
export const DRAFT_TTL_MS = 12 * 60 * 60 * 1000;
export const MAX_FIELD_CHARS = 200_000;
const MAX_FIELDS = 40;

export type DraftStorage = Pick<Storage, "getItem" | "setItem" | "removeItem" | "key"> & { readonly length: number };
export type DraftFields = Record<string, string>;
export type DraftEntry = { v: 1; savedAt: number; fields: DraftFields; submittedAt?: number; failedAt?: number };
export type Recover = { savedAt: number; failedAt: number | null; fields: DraftFields };

/** Nomes que indicam dado sensível ou de cliente: nunca vão para o navegador, nem se o campo for marcado por engano. */
const SENSITIVE = /senha|passw|passwd|secret|segredo|token|totp|otp|stepup|codigo|code|chave|apikey|api[-_]?key|cpf|cnpj|document|phone|telefone|celular|whats|e-?mail|endereco|address|cep|zip|cart[aã]o|card|cvv|pix/i;
/** Textos da loja que só PARECEM sensíveis pelo nome: o texto do parceiro que aparece no e-mail (`text_email`) é texto de loja, não e-mail de cliente. */
const STORE_COPY = /^text_(topo|cartoes|produto|carrinho|checkout|email|pedido)$/;
export const isSensitiveName = (name: string): boolean => !STORE_COPY.test(name) && SENSITIVE.test(name);

type ElementLike = { tagName: string; type?: string; name?: string; id?: string; draft?: boolean; autocomplete?: string; noDraft?: boolean };
const NEVER_TYPES = new Set(["password", "email", "tel", "number", "hidden", "file", "checkbox", "radio", "url", "date", "datetime-local", "month", "week", "time", "color", "range"]);
const SECRET_AUTOCOMPLETE = /password|one-time-code|^cc-|username|email|tel|address|postal|name/i;

/** Só caixa de texto longo (`textarea`) ou campo de texto simples marcado com `data-draft`; `data-no-draft` desliga. */
export function isDraftableField(el: ElementLike): boolean {
  if (el.noDraft) return false;
  const tag = el.tagName.toUpperCase();
  const type = (el.type ?? "").toLowerCase();
  if (NEVER_TYPES.has(type)) return false;
  if (SECRET_AUTOCOMPLETE.test(el.autocomplete ?? "")) return false;
  if (isSensitiveName(el.name ?? "") || isSensitiveName(el.id ?? "")) return false;
  if (tag === "TEXTAREA") return true;
  return tag === "INPUT" && (type === "text" || type === "search" || type === "") && !!el.draft;
}

/** Última barreira antes de gravar: corta sensível, vazio e enorme, mesmo que quem chama erre. */
export function filterDraftFields(fields: DraftFields): DraftFields {
  const out: DraftFields = {};
  for (const [k, v] of Object.entries(fields).slice(0, MAX_FIELDS)) {
    if (typeof v !== "string" || v === "" || v.length > MAX_FIELD_CHARS || isSensitiveName(k)) continue;
    out[k] = v;
  }
  return out;
}

/** Chave por pessoa. Sem pessoa (ou com id fora do padrão) não existe chave: nada é guardado nem lido. */
export function draftKey(userId: string | null | undefined, scope: string): string | null {
  if (!userId || !/^[A-Za-z0-9_-]{1,64}$/.test(userId) || !scope) return null;
  return `${DRAFT_PREFIX}${userId}:${scope}`;
}

const safe = <T,>(fn: () => T, fallback: T): T => { try { return fn(); } catch { return fallback; } };

export function readDraft(storage: DraftStorage | null, key: string | null, now: number): DraftEntry | null {
  if (!storage || !key) return null;
  const raw = safe(() => storage.getItem(key), null);
  if (raw === null) return null;
  let e: unknown;
  try { e = JSON.parse(raw); } catch { e = null; }
  const d = e as DraftEntry | null;
  const ok = !!d && d.v === 1 && typeof d.savedAt === "number" && !!d.fields && typeof d.fields === "object" && Object.values(d.fields).every((x) => typeof x === "string");
  if (!ok || now - d.savedAt > DRAFT_TTL_MS || d.savedAt > now + 60_000) { safe(() => storage.removeItem(key), undefined); return null; }
  return d;
}

export const clearDraft = (storage: DraftStorage | null, key: string | null): void => { if (storage && key) safe(() => storage.removeItem(key), undefined); };

const draftKeys = (storage: DraftStorage): string[] => {
  const keys: string[] = [];
  const n = safe(() => storage.length, 0);
  for (let i = 0; i < n; i++) { const k = safe(() => storage.key(i), null); if (k && k.startsWith(DRAFT_PREFIX)) keys.push(k); }
  return keys;
};
/** Sair: some o rascunho de TODAS as pessoas deste navegador (só as nossas chaves). */
export function clearAllDrafts(storage: DraftStorage | null): void { if (storage) for (const k of draftKeys(storage)) safe(() => storage.removeItem(k), undefined); }
/** Limpeza ao abrir qualquer tela do painel: tira o que venceu (de qualquer pessoa). */
export function purgeExpired(storage: DraftStorage | null, now: number): void { if (storage) for (const k of draftKeys(storage)) readDraft(storage, k, now); }

export type DraftControllerOptions = { storage: DraftStorage | null; userId: string | null | undefined; scope: string; now: () => number };

/**
 * Uma instância por formulário aberto. `start` olha o que sobrou de antes e DEVOLVE a oferta (não aplica nada); `save` grava só o que mudou em relação
 * ao que a tela mostrava; `submit` grava na hora e marca o envio; `succeeded`/`discard` apagam; `failed` marca "não deu certo".
 */
export function createDraftController({ storage, userId, scope, now }: DraftControllerOptions) {
  const key = draftKey(userId, scope);
  let baseline: DraftFields = {};
  /** Oferta de recuperação aberta: enquanto a pessoa não decide, NADA é gravado (digitar não pode apagar o texto que ela ainda pode querer de volta). */
  let offering = false;
  const changed = (current: DraftFields): DraftFields => {
    const f: DraftFields = {};
    for (const [k, v] of Object.entries(current)) if (v !== (baseline[k] ?? "")) f[k] = v;
    return filterDraftFields(f);
  };
  const write = (fields: DraftFields, extra: Partial<Pick<DraftEntry, "submittedAt" | "failedAt">> = {}) => {
    if (!storage || !key) return;
    if (Object.keys(fields).length === 0) { clearDraft(storage, key); return; }
    const entry: DraftEntry = { v: 1, savedAt: now(), fields, ...extra };
    safe(() => storage.setItem(key, JSON.stringify(entry)), undefined);
  };
  return {
    get enabled() { return !!storage && !!key; },
    start(current: DraftFields, search: string): { recover: Recover | null } {
      baseline = { ...current }; offering = false;
      if (!storage || !key) return { recover: null };
      purgeExpired(storage, now());
      const e = readDraft(storage, key, now());
      if (!e) return { recover: null };
      const q = new URLSearchParams(search);
      const voltouOk = (q.has("msg") || q.has("ok")) && !q.has("erro");
      if (e.submittedAt && voltouOk) { clearDraft(storage, key); return { recover: null }; }   // o envio deu certo: o texto já está no servidor
      const diferente = Object.entries(e.fields).some(([k, v]) => k in current && current[k] !== v);
      if (!diferente) { clearDraft(storage, key); return { recover: null }; }                  // o servidor já mostra o mesmo texto
      const failedAt = e.failedAt ?? (e.submittedAt && q.has("erro") ? e.submittedAt : null);
      offering = true;
      return { recover: { savedAt: e.savedAt, failedAt, fields: Object.fromEntries(Object.entries(e.fields).filter(([k]) => k in current)) } };
    },
    get offering() { return offering; },
    save(current: DraftFields) { if (!offering) write(changed(current)); },
    submit(current: DraftFields) { if (offering) return; const f = changed(current); if (Object.keys(f).length) write(f, { submittedAt: now() }); },
    /** A pessoa aceitou a oferta: a tela aplica o texto e a gravação volta a valer (o rascunho continua guardado até salvar). */
    accepted() { offering = false; },
    succeeded(current: DraftFields) { clearDraft(storage, key); baseline = { ...current }; offering = false; },
    failed() {
      const e = readDraft(storage, key, now());
      if (e && storage && key) safe(() => storage.setItem(key, JSON.stringify({ ...e, failedAt: now() } satisfies DraftEntry)), undefined);
    },
    discard() { clearDraft(storage, key); offering = false; },
  };
}
export type DraftController = ReturnType<typeof createDraftController>;

/** "14:32" no mesmo dia; "ontem às 23:50" no dia anterior (o rascunho vale 12 horas, então pode cruzar a meia-noite). */
export function draftTimeLabel(at: number, nowMs: number): string {
  const hhmm = (d: Date) => `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
  const d = new Date(at), n = new Date(nowMs);
  const dia = (x: Date) => x.getFullYear() * 10_000 + x.getMonth() * 100 + x.getDate();
  return dia(d) === dia(n) ? hhmm(d) : `ontem às ${hhmm(d)}`;
}
