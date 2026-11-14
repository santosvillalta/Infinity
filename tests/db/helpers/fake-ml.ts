/**
 * Servidor FALSO do Mercado Livre para os testes (nenhum teste chama o ML real). Imita só o que a documentação oficial diz e o
 * plano usa (docs/03-funcionalidades/MERCADO_LIVRE_INTEGRACAO.md §4):
 *  - `POST /oauth/token` com `grant_type=refresh_token`: refresh de USO ÚNICO — cada renovação devolve um par novo e invalida o
 *    anterior; refresh já usado ⇒ 400 `invalid_grant` (§4.2);
 *  - `POST /oauth/token` com `grant_type=authorization_code`: `code` de uso único, conferindo o `code_verifier` do PKCE (S256);
 *  - `GET /users/me`: a conta dona do token.
 * Um atraso pequeno em cada resposta faz as chamadas simultâneas se sobreporem de verdade.
 */
import { createHash } from "node:crypto";

export type FakeMlAccount = { id: number; nickname: string; site_id: string; tags?: string[] };

export class FakeMl {
  calls: string[] = [];
  account: FakeMlAccount = { id: 123456789, nickname: "INFINITYLED", site_id: "MLB", tags: ["normal", "user_product_seller"] };
  delayMs = 25;
  /** app criado SEM a permissão offline_access: o token vem sem refresh_token (r227 M-2) */
  omitRefresh = false;
  private seq = 0;
  private validRefresh = new Set<string>();
  private validAccess = new Set<string>();
  /** code → challenge (S256) esperado; uso único */
  codes = new Map<string, string>();
  /** respostas forçadas por caminho (ex.: { "/users/me": 503 }) */
  forceStatus = new Map<string, number>();

  issue(): { access_token: string; refresh_token?: string; expires_in: number; user_id: number; token_type: string; scope: string } {
    this.seq += 1;
    const access = `APP_USR-fake-access-${this.seq}`; const refresh = `TG-fake-refresh-${this.seq}`;
    this.validAccess.add(access); this.validRefresh.add(refresh);
    if (this.omitRefresh) return { access_token: access, expires_in: 21600, user_id: this.account.id, token_type: "Bearer", scope: "read" };
    return { access_token: access, refresh_token: refresh, expires_in: 21600, user_id: this.account.id, token_type: "Bearer", scope: "offline_access read" };
  }

  /** autoriza um `code` como o ML faria depois do "Permitir"; devolve o code */
  authorize(codeChallenge: string): string {
    const code = `TG-code-${++this.seq}`; this.codes.set(code, codeChallenge); return code;
  }

  readonly fetch = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = new URL(String(input));
    const method = init?.method ?? "GET";
    this.calls.push(`${method} ${url.pathname}`);
    await new Promise((r) => setTimeout(r, this.delayMs));
    const forced = this.forceStatus.get(url.pathname);
    if (forced) return new Response(JSON.stringify({ error: "forced", status: forced }), { status: forced });
    if (url.pathname === "/oauth/token" && method === "POST") {
      if (url.search) return new Response(JSON.stringify({ error: "invalid_request", message: "parâmetros no corpo, não na URL" }), { status: 400 });
      const body = new URLSearchParams(String(init?.body ?? ""));
      if (body.get("grant_type") === "refresh_token") {
        const rt = body.get("refresh_token") ?? "";
        if (!this.validRefresh.has(rt)) return new Response(JSON.stringify({ error: "invalid_grant", message: "Error validating grant." }), { status: 400 });
        this.validRefresh.delete(rt);
        return new Response(JSON.stringify(this.issue()), { status: 200 });
      }
      if (body.get("grant_type") === "authorization_code") {
        const code = body.get("code") ?? ""; const challenge = this.codes.get(code);
        if (!challenge) return new Response(JSON.stringify({ error: "invalid_grant", message: "code inválido ou já usado" }), { status: 400 });
        this.codes.delete(code);
        const verifier = body.get("code_verifier") ?? "";
        if (createHash("sha256").update(verifier).digest("base64url") !== challenge) return new Response(JSON.stringify({ error: "invalid_grant", message: "code_verifier" }), { status: 400 });
        return new Response(JSON.stringify(this.issue()), { status: 200 });
      }
      return new Response(JSON.stringify({ error: "unsupported_grant_type" }), { status: 400 });
    }
    const auth = new Headers(init?.headers).get("authorization") ?? "";
    if (!this.validAccess.has(auth.replace(/^Bearer /, ""))) return new Response(JSON.stringify({ message: "invalid access token" }), { status: 401 });
    if (url.pathname === "/users/me") return new Response(JSON.stringify(this.account), { status: 200 });
    return new Response(JSON.stringify({ message: "not found" }), { status: 404 });
  }) as unknown as typeof fetch;

  /** token já emitido e válido (para preparar o banco) */
  seedTokens() { return this.issue(); }
  refreshCalls() { return this.calls.filter((c) => c === "POST /oauth/token").length; }
}

/** Guarda de tokens EM MEMÓRIA para testes de adapter (a trava é uma fila de promessas, como a do banco entre processos). */
export function memoryTokenStore(initial: import("@/modules/marketplace/ports/channel-auth").ChannelTokens | null) {
  type T = import("@/modules/marketplace/ports/channel-auth").ChannelTokens;
  let saved: T | null = initial; let queue: Promise<unknown> = Promise.resolve();
  return {
    get current() { return saved; },
    async load() { return saved; },
    async withRefreshLock<R>(fn: (current: T | null, save: (t: T) => Promise<void>) => Promise<R>): Promise<R> {
      const run = queue.then(() => fn(saved, async (t) => { saved = t; }));
      queue = run.catch(() => undefined);
      return run;
    },
    reconnect: [] as string[],
    async markReconnectRequired(reason: string) { this.reconnect.push(reason); saved = null; },
  };
}
