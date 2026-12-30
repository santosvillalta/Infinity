/**
 * R-243 — fila das quantidades do carrinho. Sem React e sem preço: guarda o número que o cliente quer, grava uma vez depois do último
 * clique, UMA gravação por vez no carrinho inteiro (o prazo de cada uma conta de quando ela sai) e só trata como gravado o que o
 * servidor respondeu. "Remover" entra na mesma fila, com o mesmo prazo.
 */
export type SaveResult = { error?: string; ok?: boolean };

type Options = {
  save: (id: string, quantity: number) => Promise<SaveResult>;
  remove: (id: string) => Promise<SaveResult>;
  /** o servidor recusou: a linha volta ao número confirmado */
  onRefused: (id: string, message: string) => void;
  /** sem resposta (rede ou demora): não se sabe o que gravou — quem usa relê o carrinho. A próxima gravação só sai depois disto. */
  onNoAnswer: (id: string) => void | Promise<unknown>;
  onSaved?: (id: string, quantity: number) => void;
  delayMs?: number;
  timeoutMs?: number;
  /** teto da espera inteira (saída para o checkout ou fechamento da tela), com várias linhas na fila */
  ceilingMs?: number;
};

/** `desired` null = remover a linha */
type Entry = { confirmed: number; desired: number | null; queued: boolean; sending: boolean; done: boolean; sent?: number | null; timer?: ReturnType<typeof setTimeout> };

export function createQuantitySync({ save, remove, onRefused, onNoAnswer, onSaved, delayMs = 600, timeoutMs = 10_000, ceilingMs = 30_000 }: Options) {
  const lines = new Map<string, Entry>();
  const listeners = new Set<() => void>();
  const queue: string[] = [];
  let running = false;
  let waiting: (() => void)[] = [];
  let version = 0;

  const open = () => [...lines].filter(([, e]) => !e.done);
  const emit = () => {
    version += 1; listeners.forEach((l) => l());
    if (waiting.length && !open().length) { const done = waiting; waiting = []; done.forEach((f) => f()); }
  };
  const drop = (id: string) => { clearTimeout(lines.get(id)?.timer); lines.delete(id); };
  const enqueue = (id: string, e: Entry) => { e.queued = true; queue.push(id); void pump(); };

  /** a resposta, ou null se ela não vier a tempo (ou a rede falhar) */
  const answer = (call: () => Promise<SaveResult>) => new Promise<SaveResult | null>((ok) => {
    const limit = setTimeout(() => ok(null), timeoutMs);
    const end = (r: SaveResult | null) => { clearTimeout(limit); ok(r); };
    call().then(end, () => end(null));
  });

  async function send(id: string, e: Entry) {
    e.queued = false;
    if (e.desired === e.confirmed) { drop(id); emit(); return; }
    const sent = e.desired;
    e.sent = sent; e.sending = true; emit();
    const result = await answer(() => (sent === null ? remove(id) : save(id, sent)));
    const current = lines.get(id) === e;                      // falso = trocada por um "Remover" ou desistida pelo teto
    if (result === null) { if (current) { drop(id); emit(); } if (!e.done) await onNoAnswer(id); return; }   // `done` aqui = o teto já avisou
    if (!current) return;
    e.sending = false;
    if (result.error) { drop(id); emit(); onRefused(id, result.error); return; }
    if (sent === null) { drop(id); emit(); return; }
    e.confirmed = sent;
    onSaved?.(id, sent);
    if (e.desired === sent) { clearTimeout(e.timer); e.timer = undefined; e.done = true; emit(); return; }
    emit();
    if (!e.timer) enqueue(id, e);                             // mudou durante o envio e o cliente já parou de clicar
  }

  async function pump() {
    if (running) return;
    running = true;
    while (queue.length) {
      const id = queue.shift()!;
      const e = lines.get(id);
      if (e?.queued) await send(id, e);                       // senão: cancelada, já enviada, ou o cliente voltou a clicar
    }
    running = false;
  }

  function flush(id: string) {
    const e = lines.get(id);
    if (!e || e.done) return;
    clearTimeout(e.timer); e.timer = undefined;
    if (e.queued || e.sending) return;                        // a que está no caminho chama de novo quando voltar
    enqueue(id, e);
  }
  const flushAll = () => { for (const id of [...lines.keys()]) flush(id); };

  /** passou do teto: larga tudo e avisa linha por linha — a tela nunca fica presa esperando */
  function giveUp() {
    const ids = open().map(([id, e]) => { e.done = true; return id; });
    ids.forEach(drop); queue.length = 0; emit();
    ids.forEach((id) => { void onNoAnswer(id); });
  }

  return {
    request(id: string, quantity: number, confirmed: number) {
      let e = lines.get(id);
      if (!e) { e = { confirmed, desired: confirmed, queued: false, sending: false, done: false }; lines.set(id, e); }
      e.done = false; e.queued = false;                       // ainda clicando: espera o último clique
      e.desired = quantity;
      clearTimeout(e.timer); e.timer = undefined;
      if (quantity === e.confirmed && !e.sending) drop(id);
      else e.timer = setTimeout(() => { const line = lines.get(id); if (line) line.timer = undefined; flush(id); }, delayMs);
      emit();
    },
    remove(id: string) {
      drop(id);                                               // o que ainda não foi gravado desta linha não vai mais
      const e: Entry = { confirmed: 0, desired: null, queued: false, sending: false, done: false };
      lines.set(id, e); enqueue(id, e); emit();
    },
    flush,
    flushAll,
    /** a tela está fechando: o que falta vai TODO agora. A fila do Next executa em ordem; esperar a resposta anterior perderia a vez,
     *  porque um "voltar/avançar" a descarta e ela nunca chega. */
    leave() {
      for (const [id, e] of open()) {
        clearTimeout(e.timer); e.timer = undefined;
        if (!e.sending) { void send(id, e); continue; }
        if (e.desired === e.sent) continue;
        const newer: Entry = { confirmed: e.sent ?? e.confirmed, desired: e.desired, queued: false, sending: false, done: false };
        lines.set(id, newer); void send(id, newer);           // mudou durante o envio: vai atrás, sem esperar
      }
    },
    /** grava o que falta e espera: resolve quando não há mais nada pendente, no máximo depois do teto */
    settle() {
      flushAll();
      if (!open().length) return Promise.resolve();
      return new Promise<void>((ok) => {
        const limit = setTimeout(giveUp, ceilingMs);
        waiting.push(() => { clearTimeout(limit); ok(); });
      });
    },
    /** o que ainda falta gravar, linha a linha (null = remover) */
    wanted: () => new Map(open().map(([id, e]) => [id, e.desired])),
    /** o servidor já mandou o número da linha: o eco local não é mais preciso */
    seen(id: string) { if (lines.get(id)?.done) { drop(id); emit(); } },
    /** número a mostrar no lugar do que veio do servidor; null = usar o do servidor */
    value: (id: string) => lines.get(id)?.desired ?? null,
    removing: (id: string) => { const e = lines.get(id); return !!e && !e.done && e.desired === null; },
    pending: (id?: string) => (id === undefined ? open().length > 0 : lines.get(id)?.done === false),
    subscribe(l: () => void) { listeners.add(l); return () => { listeners.delete(l); }; },
    version: () => version,
  };
}

export type QuantitySync = ReturnType<typeof createQuantitySync>;
