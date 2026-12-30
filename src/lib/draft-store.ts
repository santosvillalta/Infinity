/**
 * Rascunho local do painel (R-234 parte B — docs/03-funcionalidades/RASCUNHO_LOCAL.md). Guarda no NAVEGADOR o texto longo que a pessoa está
 * digitando (produto, políticas, parceiros, guias), para uma tela de erro, uma queda de internet ou uma aba fechada não levarem o trabalho.
 * Tudo aqui é PURO: o armazenamento e o relógio entram por parâmetro (testável sem navegador); `draft-guard.tsx` só cola isto ao DOM.
 *
 * REGRA ÚNICA (r286, 30/12; r287: pela IDENTIDADE): o texto guardado só some por (1) salvar com sucesso AQUELE texto, (2) "Descartar" AQUELE
 * texto, (3) Sair, (4) passar de 12 horas, (5) outra pessoa entrar. Nada mais apaga: nem digitar, nem responder no guia, nem o sucesso de outra tela.
 * "AQUELE texto" é sempre o texto pela sua IDENTIDADE (`id`), nunca "o da tela" nem "o primeiro da lista": cada aba só mexe no texto que ela mesma
 * criou (digitar), o envio confirma só o texto que levou (e só se ele não mudou depois), "Descartar" apaga só o que a faixa mostrava.
 * Textos diferentes ficam lado a lado (o mais novo no topo); "Restaurar" TROCA: o texto oferecido vai para o campo e o que estava
 * digitado passa a ser o oferecido. Nunca é restaurado sozinho: a pessoa decide.
 *
 * Outras regras (as do dono, 29/12): só texto longo (nunca senha, código do aplicativo, CPF/CNPJ, telefone, e-mail, endereço, chave nem dado
 * de cliente); chave por PESSOA + endereço + formulário (uma pessoa nunca lê o rascunho de outra no mesmo computador).
 */
export const DRAFT_PREFIX = "infinity:rascunho:v1:";
/** Doze horas. A frase "fica guardado por 12 horas" (tela de erro do painel) depende deste número. */
export const DRAFT_TTL_MS = 12 * 60 * 60 * 1000;
export const MAX_FIELD_CHARS = 200_000;
const MAX_FIELDS = 40;
/** Quantos textos não decididos uma tela guarda ao mesmo tempo (o mais velho sai só ao passar disso). */
export const MAX_TEXTS = 3;

export type DraftStorage = Pick<Storage, "getItem" | "setItem" | "removeItem" | "key"> & { readonly length: number };
export type DraftFields = Record<string, string>;
/**
 * `id`: a identidade do texto (r287); não muda quando a pessoa continua digitando (o `savedAt` muda). Texto antigo sem `id` usa o `savedAt`.
 * `base`: impressão da versão do registro em que o texto nasceu (r284 M3). `failedAt`: a hora em que o envio não deu certo.
 */
export type DraftText = { savedAt: number; fields: DraftFields; id?: string; base?: string; failedAt?: number };
/** O texto mais NOVO no topo; em `older` os que a pessoa ainda não decidiu. */
export type DraftEntry = { v: 1 } & DraftText & { older?: DraftText[] };
/** `stale`: o registro mudou depois que o texto nasceu — restaurar passaria por cima do texto mais novo (r284 M3). `id`: qual texto a faixa mostra. */
export type Recover = { id: string; savedAt: number; failedAt: number | null; fields: DraftFields; stale: boolean };

/** Nomes que indicam dado sensível ou de cliente: nunca vão para o navegador, nem se o campo for marcado por engano. */
const SENSITIVE = /senha|passw|passwd|secret|segredo|token|totp|otp|stepup|codigo|code|chave|apikey|api[-_]?key|cpf|cnpj|document|phone|telefone|celular|whats|e-?mail|endereco|address|cep|zip|cart[aã]o|card|cvv|pix/i;
/** Textos da loja que só PARECEM sensíveis pelo nome: o texto do parceiro que aparece no e-mail (`text_email`) é texto de loja, não e-mail de cliente. */
const STORE_COPY = /^text_(topo|cartoes|produto|carrinho|checkout|email|pedido)$/;
export const isSensitiveName = (name: string): boolean => !STORE_COPY.test(name) && SENSITIVE.test(name);

/**
 * Dado de PESSOA dentro de um texto da loja: e-mail, CPF, CNPJ e telefone (com DDD, com ou sem parênteses, traço, espaço ou +55; fixo ou celular, até só números).
 * Os campos liberados pelo nome exato (`STORE_COPY`, r284 B2) só são guardados se NÃO tiverem isto: nesse caso ficam sem guardar e a tela avisa.
 * Sem `lookbehind` (navegadores antigos recusam a página inteira): o começo é `^` ou um caractere que não é dígito. Código de barras (13 dígitos),
 * medidas, datas e preços não casam; só número solto de 10, 11 ou 14 dígitos (código de pedido) é barrado, e isso é aceito.
 */
const PERSON_DATA = new RegExp([
  String.raw`[\w.+-]+@[\w-]+(?:\.[\w-]+)+`,
  String.raw`(?:^|\D)\d{3}\.\d{3}\.\d{3}-\d{2}(?!\d)`,
  String.raw`(?:^|\D)\d{2}\.\d{3}\.\d{3}\/\d{4}-\d{2}(?!\d)`,
  String.raw`(?:^|\D)(?:\d{10,11}|\d{14})(?!\d)`,
  String.raw`(?:^|\D)(?:\+?55\s?)?(?:\(\d{2}\)|\d{2})\s?9?\d{4}[\s-]?\d{4}(?!\d)`,
].join("|"));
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

const isText = (t: unknown): t is DraftText => {
  const d = t as DraftText | null;
  return !!d && typeof d === "object" && typeof d.savedAt === "number" && !!d.fields && typeof d.fields === "object" && Object.values(d.fields).every((x) => typeof x === "string")
    && (d.base === undefined || typeof d.base === "string") && (d.failedAt === undefined || typeof d.failedAt === "number") && (d.id === undefined || (typeof d.id === "string" && d.id.length <= 64));
};
const textOf = (t: DraftText): DraftText => ({ savedAt: t.savedAt, fields: t.fields, ...(t.id !== undefined ? { id: t.id } : {}), ...(t.base !== undefined ? { base: t.base } : {}), ...(t.failedAt !== undefined ? { failedAt: t.failedAt } : {}) });
/** A identidade do texto (texto da r286, sem `id`, vale pelo `savedAt`). */
export const idOf = (t: DraftText): string => t.id ?? `t${t.savedAt}`;
/** Impressão dos CAMPOS de um texto (ordem fixa): serve para saber se o texto mudou depois do envio. Nada legível é gravado. */
export const fieldsHash = (fields: DraftFields): string => hashText(Object.keys(fields).sort().map((k) => `${k}\u0000${fields[k]}`).join("\u0001"));
const entryOf = (texts: DraftText[]): DraftEntry | null => (texts.length ? { v: 1, ...textOf(texts[0]), ...(texts.length > 1 ? { older: texts.slice(1).map(textOf) } : {}) } : null);
const textsOf = (e: DraftEntry): DraftText[] => [textOf(e), ...(e.older ?? []).map(textOf)];

/**
 * Os textos guardados desta chave, do mais novo para o mais velho. Cada um vence sozinho em 12 horas; entrada ilegível ou do futuro é apagada.
 * (Entradas da r284 com `typed`/`submittedAt` ainda são lidas: os campos extras são ignorados.)
 */
export function readTexts(storage: DraftStorage | null, key: string | null, now: number): DraftText[] {
  if (!storage || !key) return [];
  const raw = safe(() => storage.getItem(key), null);
  if (raw === null) return [];
  let e: unknown;
  try { e = JSON.parse(raw); } catch { e = null; }
  const d = e as DraftEntry | null;
  const ok = !!d && d.v === 1 && isText(d) && (d.older === undefined || (Array.isArray(d.older) && d.older.every(isText))) && d.savedAt <= now + 60_000;
  if (!ok) { safe(() => storage.removeItem(key), undefined); return []; }
  const vivos = textsOf(d).filter((t) => now - t.savedAt <= DRAFT_TTL_MS);
  if (vivos.length !== textsOf(d).length) { if (vivos.length) writeTexts(storage, key, vivos); else safe(() => storage.removeItem(key), undefined); }
  return vivos;
}
/** Grava a lista (some a entrada se vazia). Devolve `false` se o armazenamento recusou. */
function writeTexts(storage: DraftStorage | null, key: string | null, texts: DraftText[]): boolean {
  if (!storage || !key) return false;
  const e = entryOf(texts.slice(0, MAX_TEXTS));
  if (!e) { safe(() => storage.removeItem(key), undefined); return true; }
  try { storage.setItem(key, JSON.stringify(e)); return true; } catch { return false; }
}

/** A entrada inteira (o texto mais novo e os `older`), como gravada; `null` se não há nada vivo. */
export function readDraft(storage: DraftStorage | null, key: string | null, now: number): DraftEntry | null {
  return entryOf(readTexts(storage, key, now));
}

export const clearDraft = (storage: DraftStorage | null, key: string | null): void => { if (storage && key) safe(() => storage.removeItem(key), undefined); };

/**
 * DONO do navegador (r286 B3/M3): a pessoa com a sessão NAQUELE momento. Entrar (`claimOwner`) escreve o id dela; Sair escreve "" (ninguém).
 * Toda gravação confere: aba de outra pessoa, ou de quem saiu, não grava. Sem a marca (primeira vez) não bloqueia. Entrar de novo na mesma aba
 * volta a gravar sem recarregar; as abas velhas só voltam se quem entrou for a mesma pessoa delas.
 */
export const OWNER_KEY = `${DRAFT_PREFIX}__quem`;
export const claimOwner = (storage: DraftStorage | null, userId: string | null | undefined): void => { if (storage && userId) safe(() => storage.setItem(OWNER_KEY, userId), undefined); };
export function mayWrite(storage: DraftStorage | null, userId: string | null | undefined): boolean {
  if (!storage || !userId) return false;
  const dono = safe(() => storage.getItem(OWNER_KEY), null);
  return dono === null || dono === userId;
}
const draftKeys = (storage: DraftStorage): string[] => {
  const keys: string[] = [];
  const n = safe(() => storage.length, 0);
  for (let i = 0; i < n; i++) { const k = safe(() => storage.key(i), null); if (k && k.startsWith(DRAFT_PREFIX) && k !== OWNER_KEY) keys.push(k); }
  return keys;
};
/** Sair: some o rascunho de TODAS as pessoas deste navegador (só as nossas chaves). */
export function clearAllDrafts(storage: DraftStorage | null): void { if (storage) for (const k of draftKeys(storage)) safe(() => storage.removeItem(k), undefined); }
/**
 * r284 M1 (aprovado pelo dono em 29/12): quem entra apaga só o que NÃO é dele. A sessão que venceu NÃO apaga o texto da própria pessoa.
 * Devolve quantos rascunhos de outras pessoas saíram.
 */
export function clearDraftsOfOthers(storage: DraftStorage | null, userId: string | null | undefined): number {
  if (!storage || !userId || userId.includes(":")) return 0;
  const meu = `${DRAFT_PREFIX}${userId}:`; let n = 0;
  for (const k of draftKeys(storage)) if (!k.startsWith(meu)) { safe(() => storage.removeItem(k), undefined); n++; }
  return n;
}
/** Clicou em Sair: ninguém é dono (nenhuma aba grava mais, desta ou de outra) e tudo é apagado. */
export function announceSignOut(storage: DraftStorage | null): void {
  if (storage) safe(() => storage.setItem(OWNER_KEY, ""), undefined);
  clearAllDrafts(storage);
}

/**
 * ENVIO COM IDENTIDADE (r286 M1, r287): a aba (armazenamento da ABA) lembra QUAL texto (`id`) de QUAL formulário acabou de enviar, e a impressão do que
 * foi enviado (`h`). A resposta do servidor (`?msg=`/`?ok=` ou `?erro=`) só mexe nesse texto, e só apaga se ele continua igual ao que foi enviado
 * (o que se digitou depois do envio fica guardado). A marca é de UM envio só: qualquer outro envio de formulário, ou qualquer página aberta sem
 * resposta na URL (recarregar, endereço direto, outra tela), apaga a marca, porque a resposta daquele envio se perdeu (r287 M1) — o texto fica guardado.
 */
export const PENDING_KEY = `${DRAFT_PREFIX}__enviado`;
type Pending = { key: string; id: string; h: string; at: number };
export function markPending(session: DraftStorage | null, key: string | null, text: DraftText, now: number): void {
  if (session && key) safe(() => session.setItem(PENDING_KEY, JSON.stringify({ key, id: idOf(text), h: fieldsHash(text.fields), at: now } satisfies Pending)), undefined);
}
export function clearPending(session: DraftStorage | null, key?: string | null): void {
  if (!session) return;
  if (key) { const p = readPending(session); if (p && p.key !== key) return; }
  safe(() => session.removeItem(PENDING_KEY), undefined);
}
function readPending(session: DraftStorage | null): Pending | null {
  if (!session) return null;
  const raw = safe(() => session.getItem(PENDING_KEY), null); if (raw === null) return null;
  try { const p = JSON.parse(raw) as Pending; return typeof p.key === "string" && typeof p.id === "string" && typeof p.h === "string" && typeof p.at === "number" ? p : null; } catch { return null; }
}
/**
 * O servidor respondeu ao envio que saiu desta aba: `ok` → o texto enviado já está salvo lá e SÓ ele some (se não mudou depois do envio); `fail` → ele
 * fica, marcado "não deu certo". Mexe apenas no texto da marca desta pessoa, enviado há pouco (5 min); qualquer outro fica como está. Página aberta
 * SEM resposta na URL apaga a marca (a resposta se perdeu): nada some e nada fica marcado.
 */
export function resolveSubmitted(storage: DraftStorage | null, session: DraftStorage | null, userId: string | null | undefined, search: string, nowMs: number, windowMs = 5 * 60_000): "ok" | "fail" | null {
  const p = readPending(session);
  if (!p) return null;
  if (nowMs - p.at > windowMs || p.at > nowMs + 60_000) { clearPending(session); return null; }
  const q = new URLSearchParams(search);
  const outcome = q.has("erro") ? "fail" : q.has("msg") || q.has("ok") ? "ok" : null;
  clearPending(session);                                   // com resposta: acabou; sem resposta na URL: ela se perdeu (r287 M1)
  if (!outcome) return null;
  if (!storage || !userId || !p.key.startsWith(`${DRAFT_PREFIX}${userId}:`)) return null;
  const texts = readTexts(storage, p.key, nowMs);
  const alvo = texts.findIndex((t) => idOf(t) === p.id);
  if (alvo < 0) return outcome;
  if (outcome === "ok") { if (fieldsHash(texts[alvo].fields) === p.h) texts.splice(alvo, 1); else return outcome; }   // mudou depois do envio: é trabalho novo, fica
  else texts[alvo] = { ...texts[alvo], failedAt: nowMs };
  writeTexts(storage, p.key, texts);
  return outcome;
}
/** Limpeza ao abrir qualquer tela do painel: tira o que venceu (de qualquer pessoa). */
export function purgeExpired(storage: DraftStorage | null, now: number): void { if (storage) for (const k of draftKeys(storage)) readTexts(storage, k, now); }

export type DraftControllerOptions = { storage: DraftStorage | null; userId: string | null | undefined; scope: string; now: () => number;
  /** Armazenamento da ABA (sessionStorage): onde fica a marca "este texto acabou de ser enviado". Sem ele o envio não deixa marca. */
  session?: DraftStorage | null;
  /** Versão do registro que a tela mostra (guia: o número da versão). Sem ela, a versão é a impressão dos textos que a tela mostrava. */
  baseId?: () => string | undefined;
  /** Gera a identidade de um texto novo (testes passam uma fixa). */
  newId?: () => string };

const randomId = () => `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 10)}`;

/**
 * Uma instância por formulário aberto. Tudo age sobre a IDENTIDADE (`id`) do texto (r287): `mine` é o texto que ESTA aba criou ao digitar, e é o único que
 * ela reescreve ou apaga; `shown` é o texto que a faixa mostra, e é o único que "Descartar" apaga e "Restaurar" traz. `start` olha o que sobrou de antes
 * e DEVOLVE a oferta (não aplica nada); `save` grava só o que mudou em relação ao que a tela mostrava, numa versão PRÓPRIA (nunca por cima de um texto
 * oferecido nem do texto de outra aba); `submit` grava na hora e marca o envio; `succeeded` confirma só o que foi enviado; `accept` TROCA (o oferecido passa
 * a ser o da tela e o da tela passa a ser o oferecido); `discard` apaga só o que a faixa mostrava.
 */
export function createDraftController({ storage, userId, scope, now, session = null, baseId, newId = randomId }: DraftControllerOptions) {
  const key = draftKey(userId, scope);
  let baseline: DraftFields = {};
  /** A identidade do texto que esta aba criou (o da tela). `null` até a pessoa digitar algo que difira do servidor. */
  let mine: string | null = null;
  /** A identidade do texto que a faixa mostra agora. */
  let shown: string | null = null;
  let skipped: string[] = [];
  /** Tudo o que a tela mostrava no instante do envio (não só o que mudou): é o que o servidor vai gravar. */
  let sentSnap: DraftFields | null = null;
  const baseFor = (names: string[], values: DraftFields) => baseId?.() ?? fingerprint(names, values);
  const changed = (current: DraftFields): DraftFields => {
    const f: DraftFields = {};
    for (const [k, v] of Object.entries(current)) if (v !== (baseline[k] ?? "")) f[k] = v;
    skipped = Object.keys(f).filter((k) => isStoreCopy(k) && hasPersonData(f[k]));
    return filterDraftFields(f);
  };
  const ready = () => !!storage && !!key && mayWrite(storage, userId);
  const load = () => readTexts(storage, key, now());
  const mineAt = (ts: DraftText[]): number => (mine === null ? -1 : ts.findIndex((t) => idOf(t) === mine));
  /** Grava o texto da tela como versão própria, achada pela IDENTIDADE (nunca por cima do texto oferecido ou de outra aba). Devolve o texto gravado ou `null`. */
  const writeLive = (current: DraftFields): DraftText | null => {
    if (!ready()) return null;
    const f = changed(current);
    const ts = load(); const i = mineAt(ts);
    if (Object.keys(f).length === 0) {                      // a tela voltou ao que o servidor mostra: some só o texto desta aba, nunca outro
      if (i >= 0) { ts.splice(i, 1); writeTexts(storage, key, ts); }
      mine = null; return null;
    }
    const t: DraftText = { id: i >= 0 ? idOf(ts[i]) : newId(), savedAt: now(), fields: f, base: baseFor(Object.keys(f), baseline) };
    if (i >= 0) ts.splice(i, 1);
    ts.unshift(t);
    if (!writeTexts(storage, key, ts)) return null;
    mine = idOf(t); return t;
  };
  const self = {
    get enabled() { return !!storage && !!key; },
    /** Campos de texto da loja que ficaram sem guardar por trazerem dado de pessoa (r284 B2). */
    get skipped() { return skipped; },
    start(current: DraftFields, search: string): { recover: Recover | null } {
      baseline = { ...current }; mine = null; shown = null;
      if (!storage || !key) return { recover: null };
      purgeExpired(storage, now());
      resolveSubmitted(storage, session, userId, search, now());   // a resposta do envio desta aba chegou (ou se perdeu): acerta SÓ aquele texto antes de oferecer
      const ts = load();
      const uteis = ts.filter((t) => Object.entries(t.fields).some(([k, v]) => k in current && current[k] !== v));   // o servidor já mostra o mesmo texto: nada a recuperar
      if (uteis.length !== ts.length) writeTexts(storage, key, uteis);
      return { recover: self.offer() };
    },
    /** A oferta de agora: o texto mais novo que NÃO é o desta aba. `null` se não há. A faixa passa a mostrar esse texto (é ele que "Descartar" apaga). */
    offer(): Recover | null {
      const t = load().find((x) => idOf(x) !== mine); if (!t) { shown = null; return null; }
      shown = idOf(t);
      const stale = t.base !== undefined && t.base !== baseFor(Object.keys(t.fields), baseline);
      return { id: idOf(t), savedAt: t.savedAt, failedAt: t.failedAt ?? null, stale, fields: Object.fromEntries(Object.entries(t.fields).filter(([k]) => k in baseline)) };
    },
    /** Devolve `true` quando o texto ficou mesmo guardado (a tela só promete "guardado" nesse caso). */
    save(current: DraftFields): boolean { return writeLive(current) !== null; },
    /** Grava na hora, antes de enviar, e deixa a marca na ABA: só a resposta a ESTE envio mexe neste texto. */
    submit(current: DraftFields) { sentSnap = { ...current }; const t = writeLive(current); if (t) markPending(session, key, t, now()); },
    /** O que a tela mostrava no último envio desta aba (o que o servidor gravou, se deu certo). `null` se esta aba não enviou. */
    get sent(): DraftFields | null { return sentSnap; },
    /**
     * Dá para a tela receber o texto oferecido sem perder o que a pessoa digitou? Campo vazio, igual ao que o servidor mostra, ou igual ao que está
     * guardado (o texto desta aba): pode. Só não dá quando ela digitou algo que NÃO ficou guardado.
     */
    canOverwrite(current: DraftFields, incoming: DraftFields): boolean {
      const ts = load(); const i = mineAt(ts);
      const guardado = i >= 0 ? ts[i].fields : {};
      return Object.keys(incoming).every((k) => !(k in current) || current[k] === "" || current[k] === (baseline[k] ?? "") || current[k] === guardado[k]);
    },
    /** A pessoa aceitou: o texto que a faixa mostrava passa a ser o texto da tela e o da tela (se havia) fica como o próximo a oferecer. */
    accept(): boolean {
      if (!ready() || shown === null) return false;
      const ts = load(); const i = ts.findIndex((t) => idOf(t) === shown); if (i < 0) return false;
      const [t] = ts.splice(i, 1); ts.unshift(t);
      if (!writeTexts(storage, key, ts)) return false;
      mine = idOf(t); return true;
    },
    /**
     * O servidor gravou o que foi ENVIADO (`sent`): ele vira a referência da tela. Some só o texto desta aba, e só se era o que foi enviado: o que a pessoa
     * digitou enquanto o salvamento andava (`screen`, a tela de agora) continua guardado, como texto novo em relação ao que acabou de ser salvo (r287 B3).
     * Um texto que a faixa oferece nunca é tocado.
     */
    succeeded(sent: DraftFields, screen?: DraftFields) {
      clearPending(session, key); sentSnap = null;
      baseline = { ...sent };
      if (!storage || !key) { mine = null; return; }
      if (screen && Object.keys(screen).length) { writeLive(screen); return; }
      const ts = load(); const i = mineAt(ts);
      if (i >= 0 && Object.entries(ts[i].fields).every(([k, v]) => sent[k] === v)) { ts.splice(i, 1); writeTexts(storage, key, ts); mine = null; }
    },
    /** O envio não deu certo: marca SÓ o texto enviado (o da marca da aba, ou o desta aba); um texto que a faixa oferece não é tocado. */
    failed() {
      const p = readPending(session); const alvo = p && p.key === key ? p.id : mine;
      clearPending(session, key); sentSnap = null;
      const ts = load(); if (alvo === null || !ts.length || !ready()) return;
      const i = ts.findIndex((t) => idOf(t) === alvo);
      if (i < 0) return;
      ts[i] = { ...ts[i], failedAt: now() }; writeTexts(storage, key, ts);
    },
    /** Descartar o texto que a faixa MOSTRAVA: nenhum outro sai (nem o da tela, nem o de outra aba). Se ele já não existe, nada é apagado. */
    discard() {
      if (shown === null) return;
      const ts = load(); const i = ts.findIndex((t) => idOf(t) === shown);
      if (i >= 0) { ts.splice(i, 1); writeTexts(storage, key, ts); }
      shown = null;
    },
  };
  return self;
}
export type DraftController = ReturnType<typeof createDraftController>;

/** "14:32" no mesmo dia; "ontem às 23:50" no dia anterior (o rascunho vale 12 horas, então pode cruzar a meia-noite). */
export function draftTimeLabel(at: number, nowMs: number): string {
  const hhmm = (d: Date) => `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
  const d = new Date(at), n = new Date(nowMs);
  const dia = (x: Date) => x.getFullYear() * 10_000 + x.getMonth() * 100 + x.getDate();
  return dia(d) === dia(n) ? hhmm(d) : `ontem às ${hhmm(d)}`;
}
