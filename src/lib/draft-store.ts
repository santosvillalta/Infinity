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
/** `base`: impressão da versão do registro em que o rascunho nasceu (r284 M3). `typed`: o que foi digitado de novo com a oferta aberta (r284 B1), guardado SEM apagar o texto antigo. */
export type DraftEntry = { v: 1; savedAt: number; fields: DraftFields; base?: string; typed?: DraftFields; submittedAt?: number; failedAt?: number };
/** `stale`: o registro mudou depois que o rascunho nasceu — restaurar passaria por cima do texto mais novo (r284 M3). */
export type Recover = { savedAt: number; failedAt: number | null; fields: DraftFields; stale: boolean };

/** Nomes que indicam dado sensível ou de cliente: nunca vão para o navegador, nem se o campo for marcado por engano. */
const SENSITIVE = /senha|passw|passwd|secret|segredo|token|totp|otp|stepup|codigo|code|chave|apikey|api[-_]?key|cpf|cnpj|document|phone|telefone|celular|whats|e-?mail|endereco|address|cep|zip|cart[aã]o|card|cvv|pix/i;
/** Textos da loja que só PARECEM sensíveis pelo nome: o texto do parceiro que aparece no e-mail (`text_email`) é texto de loja, não e-mail de cliente. */
const STORE_COPY = /^text_(topo|cartoes|produto|carrinho|checkout|email|pedido)$/;
export const isSensitiveName = (name: string): boolean => !STORE_COPY.test(name) && SENSITIVE.test(name);

/**
 * Dado de PESSOA dentro de um texto da loja (e-mail, CPF, CNPJ, telefone com DDD). Os campos liberados pelo nome exato (`STORE_COPY`, r284 B2) só são
 * guardados se NÃO tiverem isto: nesse caso ficam sem guardar e a tela avisa.
 */
const PERSON_DATA = /[\w.+-]+@[\w-]+(?:\.[\w-]+)+|\b\d{3}\.\d{3}\.\d{3}-\d{2}\b|\b\d{2}\.\d{3}\.\d{3}\/\d{4}-\d{2}\b|\b\d{11}\b|\(\d{2}\)\s?9?\d{4}-?\d{4}|\+55\s?\d{2}\s?9?\d{4}-?\d{4}/;
export const hasPersonData = (text: string): boolean => PERSON_DATA.test(text);
const isStoreCopy = (name: string): boolean => STORE_COPY.test(name);

/** Impressão curta de um texto (FNV-1a + tamanho): serve só para saber se o registro mudou; nada legível é gravado. */
export function hashText(s: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; }
  return `${h.toString(36)}.${s.length}`;
}
/** Impressão dos valores que a tela mostrava para estes campos (nomes ordenados). */
export const fingerprint = (names: string[], values: DraftFields): string => hashText([...names].sort().map((k) => `${k}\u0000${values[k] ?? ""}`).join("\u0001"));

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
  // texto da loja liberado pelo NOME exato (r284 B2): o `id` dele também contém "email", e só o nome decide
  if (isSensitiveName(el.name ?? "") || (!isStoreCopy(el.name ?? "") && isSensitiveName(el.id ?? ""))) return false;
  if (tag === "TEXTAREA") return true;
  return tag === "INPUT" && (type === "text" || type === "search" || type === "") && !!el.draft;
}

/** Última barreira antes de gravar: corta sensível, vazio e enorme, mesmo que quem chama erre. */
export function filterDraftFields(fields: DraftFields): DraftFields {
  const out: DraftFields = {};
  for (const [k, v] of Object.entries(fields).slice(0, MAX_FIELDS)) {
    if (typeof v !== "string" || v === "" || v.length > MAX_FIELD_CHARS || isSensitiveName(k)) continue;
    if (isStoreCopy(k) && hasPersonData(v)) continue;          // r284 B2: texto da loja com dado de pessoa não é guardado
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
  const strings = (o: unknown) => !!o && typeof o === "object" && Object.values(o as object).every((x) => typeof x === "string");
  const ok = !!d && d.v === 1 && typeof d.savedAt === "number" && strings(d.fields) && (d.typed === undefined || strings(d.typed)) && (d.base === undefined || typeof d.base === "string");
  if (!ok || now - d.savedAt > DRAFT_TTL_MS || d.savedAt > now + 60_000) { safe(() => storage.removeItem(key), undefined); return null; }
  return d;
}

export const clearDraft = (storage: DraftStorage | null, key: string | null): void => { if (storage && key) safe(() => storage.removeItem(key), undefined); };

/** Marca "alguém clicou em Sair neste navegador": as OUTRAS abas ficam sabendo pelo evento `storage` e deixam de gravar (r284 B4). */
export const SIGNOUT_KEY = `${DRAFT_PREFIX}__saiu`;
let revoked = false;
/** Depois disto esta aba não grava mais rascunho (saiu em outra aba, ou foi desconectada). Só uma página nova volta a gravar. */
export const revokeDrafts = (): void => { revoked = true; };
export const draftsRevoked = (): boolean => revoked;
/** Só para testes: o navegador de verdade só volta a gravar com a página aberta de novo. */
export const _resetRevokedForTests = (): void => { revoked = false; };
const draftKeys = (storage: DraftStorage): string[] => {
  const keys: string[] = [];
  const n = safe(() => storage.length, 0);
  for (let i = 0; i < n; i++) { const k = safe(() => storage.key(i), null); if (k && k.startsWith(DRAFT_PREFIX) && k !== SIGNOUT_KEY) keys.push(k); }
  return keys;
};
/** Sair: some o rascunho de TODAS as pessoas deste navegador (só as nossas chaves). */
export function clearAllDrafts(storage: DraftStorage | null): void { if (storage) for (const k of draftKeys(storage)) safe(() => storage.removeItem(k), undefined); }
/**
 * r284 M1 (aprovado pelo dono em 29/12): quem entra apaga só o que NÃO é dele. A sessão que venceu NÃO apaga o texto da própria pessoa: só salvar, descartar,
 * clicar em Sair ou passar de 12 horas apagam. Devolve quantos rascunhos de outras pessoas saíram.
 */
export function clearDraftsOfOthers(storage: DraftStorage | null, userId: string | null | undefined): number {
  if (!storage || !userId || userId.includes(":")) return 0;
  const meu = `${DRAFT_PREFIX}${userId}:`; let n = 0;
  for (const k of draftKeys(storage)) if (!k.startsWith(meu)) { safe(() => storage.removeItem(k), undefined); n++; }
  return n;
}
/** Clicou em Sair: avisa as outras abas, para de gravar nesta e apaga tudo. */
export function announceSignOut(storage: DraftStorage | null): void {
  revoked = true;
  if (storage) safe(() => storage.setItem(SIGNOUT_KEY, String(Date.now())), undefined);
  clearAllDrafts(storage);
}
/**
 * O servidor respondeu ao envio que acabou de sair desta aba (r284 M2): `ok` → o texto já está salvo lá, o rascunho some; `fail` → o rascunho fica
 * e é marcado "não deu certo". Só mexe nos rascunhos DESTA pessoa que foram enviados há pouco (nunca em outro formulário).
 */
export function settleSubmitted(storage: DraftStorage | null, userId: string | null | undefined, outcome: "ok" | "fail", nowMs: number, windowMs = 5 * 60_000): number {
  if (!storage || !userId || !/^[A-Za-z0-9_-]{1,64}$/.test(userId)) return 0;
  const prefix = `${DRAFT_PREFIX}${userId}:`;
  let n = 0;
  for (const k of draftKeys(storage)) {
    if (!k.startsWith(prefix)) continue;
    const e = readDraft(storage, k, nowMs);
    if (!e || !e.submittedAt || nowMs - e.submittedAt > windowMs) continue;
    if (outcome === "ok") clearDraft(storage, k);
    else { const { submittedAt: _s, ...rest } = e; void _s; safe(() => storage.setItem(k, JSON.stringify({ ...rest, failedAt: nowMs } satisfies DraftEntry)), undefined); }
    n++;
  }
  return n;
}
/** Limpeza ao abrir qualquer tela do painel: tira o que venceu (de qualquer pessoa). */
export function purgeExpired(storage: DraftStorage | null, now: number): void { if (storage) for (const k of draftKeys(storage)) readDraft(storage, k, now); }

export type DraftControllerOptions = { storage: DraftStorage | null; userId: string | null | undefined; scope: string; now: () => number;
  /** Versão do registro que a tela mostra (guia: o número da versão). Sem ela, a versão é a impressão dos textos que a tela mostrava. */
  baseId?: () => string | undefined };

/**
 * Uma instância por formulário aberto. `start` olha o que sobrou de antes e DEVOLVE a oferta (não aplica nada); `save` grava só o que mudou em relação
 * ao que a tela mostrava; `submit` grava na hora e marca o envio; `succeeded`/`discard` apagam; `failed` marca "não deu certo".
 */
export function createDraftController({ storage, userId, scope, now, baseId }: DraftControllerOptions) {
  const key = draftKey(userId, scope);
  let baseline: DraftFields = {};
  /** Oferta de recuperação aberta: o texto ANTIGO fica intocado até a pessoa decidir; o que ela digitar por cima vai para `typed` (r284 B1). */
  let offering = false;
  let skipped: string[] = [];
  const baseFor = (names: string[], values: DraftFields) => baseId?.() ?? fingerprint(names, values);
  const changed = (current: DraftFields): DraftFields => {
    const f: DraftFields = {};
    for (const [k, v] of Object.entries(current)) if (v !== (baseline[k] ?? "")) f[k] = v;
    skipped = Object.keys(f).filter((k) => isStoreCopy(k) && hasPersonData(f[k]));
    return filterDraftFields(f);
  };
  /** Devolve `true` quando o texto ficou mesmo guardado (a tela só promete "guardado" nesse caso). */
  const write = (fields: DraftFields, extra: Partial<Pick<DraftEntry, "submittedAt" | "failedAt">> = {}): boolean => {
    if (revoked || !storage || !key) return false;
    if (Object.keys(fields).length === 0) { clearDraft(storage, key); return false; }
    const entry: DraftEntry = { v: 1, savedAt: now(), fields, base: baseFor(Object.keys(fields), baseline), ...extra };
    try { storage.setItem(key, JSON.stringify(entry)); return true; } catch { return false; }
  };
  const writeTyped = (fields: DraftFields): boolean => {
    if (revoked || !storage || !key) return false;
    const e = readDraft(storage, key, now()); if (!e) return false;
    const { typed: _t, ...rest } = e; void _t;
    try { storage.setItem(key, JSON.stringify(Object.keys(fields).length ? { ...rest, typed: fields } : rest)); return Object.keys(fields).length > 0; } catch { return false; }
  };
  return {
    get enabled() { return !!storage && !!key; },
    /** Campos de texto da loja que ficaram sem guardar por trazerem dado de pessoa (r284 B2). */
    get skipped() { return skipped; },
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
      // o registro mudou depois que o rascunho nasceu? (guia: outra versão; resto: os textos que a tela mostra agora são outros)
      const stale = e.base !== undefined && e.base !== baseFor(Object.keys(e.fields), current);
      offering = true;
      return { recover: { savedAt: e.savedAt, failedAt, stale, fields: Object.fromEntries(Object.entries(e.fields).filter(([k]) => k in current)) } };
    },
    get offering() { return offering; },
    save(current: DraftFields): boolean { const f = changed(current); return offering ? writeTyped(f) : write(f); },
    submit(current: DraftFields) { if (offering) return; const f = changed(current); if (Object.keys(f).length) write(f, { submittedAt: now() }); },
    /** A pessoa aceitou a oferta: a tela aplica o texto e a gravação volta a valer (o rascunho continua guardado até salvar). */
    accepted() { offering = false; },
    succeeded(current: DraftFields) { clearDraft(storage, key); baseline = { ...current }; offering = false; },
    failed() {
      const e = readDraft(storage, key, now());
      if (e && storage && key) { const { submittedAt: _s, ...rest } = e; void _s; safe(() => storage.setItem(key, JSON.stringify({ ...rest, failedAt: now() } satisfies DraftEntry)), undefined); }
    },
    /** Descartar o texto ANTIGO: o que a pessoa digitou depois (`typed`) vira o rascunho; sem isso, nada fica. */
    discard() {
      const e = readDraft(storage, key, now());
      if (e?.typed && Object.keys(e.typed).length) write(e.typed); else clearDraft(storage, key);
      offering = false;
    },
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
