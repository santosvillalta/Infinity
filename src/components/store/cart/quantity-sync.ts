/**
 * R-243 — fila das quantidades do carrinho. Sem React e sem preço: guarda o número que o cliente quer, grava uma vez depois do último
 * clique, nunca duas gravações da mesma linha ao mesmo tempo, e só trata como gravado o que o servidor respondeu.
 */
export type SaveResult = { error?: string; ok?: boolean };

type Options = {
  save: (id: string, quantity: number) => Promise<SaveResult>;
  /** o servidor recusou: a linha volta ao número confirmado */
  onRefused: (id: string, message: string) => void;
  /** sem resposta (rede ou demora): não se sabe o que gravou — quem usa relê o carrinho */
  onNoAnswer: (id: string) => void;
  onSaved?: (id: string, quantity: number) => void;
  delayMs?: number;
  timeoutMs?: number;
};

type Entry = { confirmed: number; desired: number; sending: boolean; done: boolean; timer?: ReturnType<typeof setTimeout> };

export function createQuantitySync({ save, onRefused, onNoAnswer, onSaved, delayMs = 600, timeoutMs = 10_000 }: Options) {
  const lines = new Map<string, Entry>();
  const listeners = new Set<() => void>();
  let version = 0;
  const emit = () => { version += 1; listeners.forEach((l) => l()); };

  const drop = (id: string) => { clearTimeout(lines.get(id)?.timer); lines.delete(id); };

  async function flush(id: string) {
    const e = lines.get(id);
    if (!e || e.done) return;
    clearTimeout(e.timer); e.timer = undefined;
    if (e.sending) return;                                  // a que está no caminho chama de novo quando voltar
    if (e.desired === e.confirmed) { drop(id); emit(); return; }
    const sent = e.desired;
    e.sending = true; emit();
    let limit: ReturnType<typeof setTimeout> | undefined;
    let result: SaveResult | null = null;
    try {
      result = await Promise.race([save(id, sent), new Promise<null>((ok) => { limit = setTimeout(() => ok(null), timeoutMs); })]);
    } catch { result = null; }
    clearTimeout(limit);
    if (lines.get(id) !== e) return;                        // cancelada (remover) enquanto esperava
    e.sending = false;
    if (result === null) { drop(id); emit(); onNoAnswer(id); return; }
    if (result.error) { drop(id); emit(); onRefused(id, result.error); return; }
    e.confirmed = sent;
    onSaved?.(id, sent);
    if (e.desired === sent) { clearTimeout(e.timer); e.done = true; emit(); return; }
    emit();
    if (!e.timer) void flush(id);
  }

  return {
    request(id: string, quantity: number, confirmed: number) {
      let e = lines.get(id);
      if (!e) { e = { confirmed, desired: confirmed, sending: false, done: false }; lines.set(id, e); }
      else if (e.done) { e.done = false; }
      e.desired = quantity;
      clearTimeout(e.timer); e.timer = undefined;
      if (quantity === e.confirmed && !e.sending) drop(id);
      else e.timer = setTimeout(() => { e.timer = undefined; void flush(id); }, delayMs);
      emit();
    },
    flush: (id: string) => { void flush(id); },
    flushAll: () => { for (const id of [...lines.keys()]) void flush(id); },
    cancel(id: string) { if (lines.has(id)) { drop(id); emit(); } },
    /** o servidor já mandou o número da linha: o eco local não é mais preciso */
    seen(id: string) { if (lines.get(id)?.done) { drop(id); emit(); } },
    /** número a mostrar no lugar do que veio do servidor; null = usar o do servidor */
    value: (id: string) => lines.get(id)?.desired ?? null,
    pending: (id?: string) => (id === undefined ? [...lines.values()].some((e) => !e.done) : lines.get(id)?.done === false),
    subscribe(l: () => void) { listeners.add(l); return () => { listeners.delete(l); }; },
    version: () => version,
  };
}

export type QuantitySync = ReturnType<typeof createQuantitySync>;
