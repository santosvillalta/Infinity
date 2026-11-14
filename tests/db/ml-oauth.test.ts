/**
 * Mercado Livre, Etapa 1 — PR E1-a "Conectar com o Mercado Livre" (docs/03-funcionalidades/MERCADO_LIVRE_INTEGRACAO.md §5.1, §5.4,
 * §6.8 e §19). Nenhum teste chama o ML real: `FakeMl` imita o `/oauth/token` (code e refresh de USO ÚNICO, PKCE S256) e o `/users/me`.
 * Os cenários do ANTES (R-158, R-159 — docs/evidence/ml-etapa1/before.log) estão aqui sobre a API nova.
 */
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createHash } from "node:crypto";
import { db, truncateAll } from "./setup";
import { roles } from "@config/roles";
import { env } from "@config/env";
import { ForbiddenError, type SessionUser } from "@/modules/auth/rbac";
import { encryptJson, decryptJson } from "@/lib/crypto";
import * as Conn from "@/modules/marketplace/ml-connection.service";
import * as Mk from "@/modules/marketplace/marketplace.service";
import { MercadoLivreAuth } from "@/integrations/marketplace/mercadolivre/mercadolivre-auth";
import { MercadoLivreChannel } from "@/integrations/marketplace/mercadolivre/mercadolivre-channel";
import type { ChannelTokens } from "@/modules/marketplace/ports/channel-auth";
import { resetOpsSignalsForTest } from "@/modules/ops/ops-signals";
import { FakeMl } from "./helpers/fake-ml";

const SID = "00000000-0000-4000-8000-0000000000a1";
const admin = { id: "00000000-0000-4000-8000-00000000000f", email: "a@x", name: "a", roles: ["admin"], permissions: [...roles.admin], sessionId: SID } as SessionUser & { sessionId: string };
const outraSessao = { ...admin, sessionId: "00000000-0000-4000-8000-0000000000a2" };
const outroUsuario = { ...admin, id: "00000000-0000-4000-8000-00000000001f" };
const atend = { ...admin, roles: ["atendimento"], permissions: [...roles.atendimento] } as SessionUser & { sessionId: string };

let ml: FakeMl;
const originalExpected = env.ML_EXPECTED_USER_ID;
/** o que foi para o log (console e stdout) durante o teste — varrido atrás de token, code, state e verificador */
let logged: string[] = [];
const spies: (() => void)[] = [];

/** Começa e "clica Permitir" no FakeMl; devolve o state e o code da volta. */
async function startAndAuthorize(user = admin) {
  const { url } = await Conn.startMercadoLivreConnect(user);
  const u = new URL(url);
  const state = u.searchParams.get("state")!; const challenge = u.searchParams.get("code_challenge")!;
  return { url: u, state, code: ml.authorize(challenge) };
}

beforeAll(async () => { await truncateAll(); });
beforeEach(async () => {
  ml = new FakeMl();
  Conn.setMercadoLivreAuthForTests(new MercadoLivreAuth("cid-teste", "secret-teste", ml.fetch));
  env.ML_EXPECTED_USER_ID = undefined; env.ML_CHANNEL_MODE = "real";
  resetOpsSignalsForTest();
  await db.integration.deleteMany({}); await db.mlOauthState.deleteMany({}); await db.auditLog.deleteMany({}); await db.mlRateBucket.deleteMany({});
  logged = [];
  for (const k of ["log", "info", "warn", "error"] as const) {
    const orig = console[k]; console[k] = (...a: unknown[]) => { logged.push(a.map(String).join(" ")); };
    spies.push(() => { console[k] = orig; });
  }
  const w = process.stdout.write.bind(process.stdout);
  process.stdout.write = ((chunk: unknown, ...rest: unknown[]) => { logged.push(String(chunk)); return (w as (...x: unknown[]) => boolean)(chunk, ...rest); }) as typeof process.stdout.write;
  spies.push(() => { process.stdout.write = w; });
});
afterEach(() => { while (spies.length) spies.pop()!(); env.ML_EXPECTED_USER_ID = originalExpected; Conn.setMercadoLivreAuthForTests(null); });
afterAll(async () => { await truncateAll(); await db.$disconnect(); });

/** LGPD/segredo (§6.8): nenhum token, code, state ou verificador no log nem na auditoria. */
async function assertNoSecretsLeaked(extra: string[] = []) {
  const audits = JSON.stringify(await db.auditLog.findMany());
  const all = logged.join("\n") + audits;
  for (const bad of [/APP_USR-fake/, /TG-fake-refresh/, /TG-code-/, /secret-teste/, ...extra.map((x) => new RegExp(x.replace(/[-/\\^$*+?.()|[\]{}]/g, "\\$&")))])
    expect(all).not.toMatch(bad);
}

describe("E1-a — Conectar com o Mercado Livre (OAuth + PKCE + state)", () => {
  it("fluxo feliz: URL oficial com state e PKCE S256, sem segredo; volta guarda tokens CIFRADOS e a conta, e audita sem token", async () => {
    env.ML_EXPECTED_USER_ID = "123456789";
    const { url, state, code } = await startAndAuthorize();
    expect(url.origin + url.pathname).toBe("https://auth.mercadolivre.com.br/authorization");
    expect(url.searchParams.get("response_type")).toBe("code");
    expect(url.searchParams.get("code_challenge_method")).toBe("S256");
    expect(url.searchParams.get("redirect_uri")).toBe(Conn.mlRedirectUri());
    expect(url.toString()).not.toContain("secret-teste");
    // no banco: só o HASH do state e o verificador cifrado
    const row = await db.mlOauthState.findFirstOrThrow();
    expect(row.stateHash).toBe(createHash("sha256").update(state).digest("hex"));
    expect(JSON.stringify(row)).not.toContain(state);

    const r = await Conn.finishMercadoLivreConnect(admin, { code, state });
    expect(r).toEqual({ result: "connected", accountId: "123456789" });
    const integ = await db.integration.findUniqueOrThrow({ where: { provider: "mercado_livre" } });
    expect(Buffer.from(integ.configEncrypted!).toString("utf8")).not.toContain("APP_USR");
    expect(decryptJson<ChannelTokens>(integ.configEncrypted)).toMatchObject({ userId: "123456789" });
    expect(integ.accountInfo).toMatchObject({ id: "123456789", nickname: "INFINITYLED", siteId: "MLB" });
    expect(ml.calls).toEqual(["POST /oauth/token", "GET /users/me"]);   // parâmetros no corpo (o FakeMl recusa na URL)
    const v = await Mk.getIntegrationStatus(admin);
    expect(v).toMatchObject({ state: "connected", expectedDefined: true, expectedMatches: true });
    expect(await db.auditLog.count({ where: { action: "integration.connected" } })).toBe(1);
    await assertNoSecretsLeaked([state]);
  });

  it("state REPETIDO (clique duplo / volta repetida): só a primeira vale; o code também é de uso único", async () => {
    const { state, code } = await startAndAuthorize();
    const [a, b] = await Promise.all([Conn.finishMercadoLivreConnect(admin, { code, state }), Conn.finishMercadoLivreConnect(admin, { code, state })]);
    expect([a.result, b.result].sort()).toEqual(["connected_unverified", "invalid_state"]);
    expect(ml.calls.filter((c) => c === "POST /oauth/token")).toHaveLength(1);   // a segunda nem chega ao ML
    expect((await Conn.finishMercadoLivreConnect(admin, { code, state })).result).toBe("invalid_state");
  });

  it("state VENCIDO, AUSENTE, malformado, de OUTRO usuário ou de OUTRA sessão: recusado e nada guardado", async () => {
    const { state, code } = await startAndAuthorize();
    expect((await Conn.finishMercadoLivreConnect(outraSessao, { code, state })).result).toBe("invalid_state");
    expect((await Conn.finishMercadoLivreConnect(outroUsuario, { code, state })).result).toBe("invalid_state");
    expect((await Conn.finishMercadoLivreConnect(admin, { code, state: null })).result).toBe("invalid_state");
    expect((await Conn.finishMercadoLivreConnect(admin, { code, state: "../../etc" })).result).toBe("invalid_state");
    expect((await Conn.finishMercadoLivreConnect(admin, { code, state: "x".repeat(43) })).result).toBe("invalid_state");
    // as tentativas erradas não gastaram o state certo
    expect((await Conn.finishMercadoLivreConnect(admin, { code, state })).result).toBe("connected_unverified");

    const s2 = await startAndAuthorize();
    await db.mlOauthState.updateMany({ data: { expiresAt: new Date(Date.now() - 1000), createdAt: new Date(Date.now() - 20 * 60_000) } });
    expect((await Conn.finishMercadoLivreConnect(admin, { code: s2.code, state: s2.state })).result).toBe("invalid_state");
    expect(await db.auditLog.count({ where: { action: "integration.connect_refused" } })).toBeGreaterThanOrEqual(6);
  });

  it("PKCE errado ou code já usado/inventado: o ML recusa (invalid_grant) e nada é guardado", async () => {
    const { state } = await startAndAuthorize();
    const codeOutroChallenge = ml.authorize("challenge-de-outra-pessoa");
    expect((await Conn.finishMercadoLivreConnect(admin, { code: codeOutroChallenge, state })).result).toBe("failed");
    const s2 = await startAndAuthorize();
    expect((await Conn.finishMercadoLivreConnect(admin, { code: "TG-code-inventado", state: s2.state })).result).toBe("failed");
    expect(await db.integration.count()).toBe(0);
    const motivo = await db.auditLog.findFirstOrThrow({ where: { action: "integration.connect_refused" } });
    expect(motivo.after).toMatchObject({ reason: "failed", step: "exchange", kind: "reconnect_required" });
  });

  it("callback com error=access_denied (o dono clicou Cancelar): gasta o state, nada guardado, nada chamado", async () => {
    const { state } = await startAndAuthorize();
    expect((await Conn.finishMercadoLivreConnect(admin, { error: "access_denied", state })).result).toBe("denied");
    expect(ml.calls).toEqual([]);
    expect(await db.integration.count()).toBe(0);
  });

  it("R-159: conta de OUTRO site (MLA) e conta diferente da esperada são recusadas; nada guardado", async () => {
    ml.account = { id: 555, nickname: "LOJA-AR", site_id: "MLA" };
    let s = await startAndAuthorize();
    expect((await Conn.finishMercadoLivreConnect(admin, s)).result).toBe("wrong_site");
    ml.account = { id: 777, nickname: "PESSOAL", site_id: "MLB" };
    env.ML_EXPECTED_USER_ID = "123456789";
    s = await startAndAuthorize();
    expect((await Conn.finishMercadoLivreConnect(admin, s)).result).toBe("wrong_account");
    expect(await db.integration.count()).toBe(0);
    expect((await db.auditLog.findMany({ where: { action: "integration.connect_refused" } })).map((a) => (a.after as { reason: string }).reason).sort()).toEqual(["wrong_account", "wrong_site"]);
    await assertNoSecretsLeaked();
  });

  it("R-159: sem conta esperada, guarda e AVISA 'conta esperada não definida'; definida depois e diferente ⇒ 'conta errada' e a leitura é recusada", async () => {
    const s = await startAndAuthorize();
    expect((await Conn.finishMercadoLivreConnect(admin, s)).result).toBe("connected_unverified");
    expect(await Mk.getIntegrationStatus(admin)).toMatchObject({ state: "connected", expectedDefined: false, expectedMatches: null });
    env.ML_EXPECTED_USER_ID = "999";
    expect((await Mk.getIntegrationStatus(admin)).state).toBe("wrong_account");
    await expect(Conn.assertExpectedMercadoLivreAccount()).rejects.toMatchObject({ kind: "unauthorized" });
  });

  it("conta de TESTE do ML: recusada em produção (aceita fora dela, para ensaio)", async () => {
    ml.account = { id: 123456789, nickname: "TEST_USER_1", site_id: "MLB", tags: ["test_user"] };
    const prev = { NODE_ENV: process.env.NODE_ENV, APP_ENV: process.env.APP_ENV };
    const s = await startAndAuthorize();
    try {
      Object.assign(process.env, { NODE_ENV: "production", APP_ENV: "production" });   // só a volta roda "em produção"
      expect((await Conn.finishMercadoLivreConnect(admin, s)).result).toBe("test_account");
    } finally { Object.assign(process.env, prev); }
    expect(await db.integration.count()).toBe(0);
    const s2 = await startAndAuthorize();
    expect((await Conn.finishMercadoLivreConnect(admin, s2)).result).toBe("connected_unverified");
  });

  it("permissão: sem integrations.write não começa nem termina; sem chave do app: 'não configurado'", async () => {
    await expect(Conn.startMercadoLivreConnect(atend)).rejects.toThrow(ForbiddenError);
    await expect(Conn.finishMercadoLivreConnect(atend, { code: "x", state: "y".repeat(43) })).rejects.toThrow(ForbiddenError);
    Conn.setMercadoLivreAuthForTests(new MercadoLivreAuth(undefined, undefined, ml.fetch));
    await expect(Conn.startMercadoLivreConnect(admin)).rejects.toThrow(/não configurado/i);
    expect((await Conn.finishMercadoLivreConnect(admin, { code: "x", state: "y".repeat(43) })).result).toBe("not_configured");
    expect((await Mk.getIntegrationStatus(admin)).state).toBe("not_configured");
  });

  it("no máximo 5 'Conectar' abertos por pessoa (um robô com sessão não enche a tabela)", async () => {
    for (let i = 0; i < 5; i++) await Conn.startMercadoLivreConnect(admin);
    await expect(Conn.startMercadoLivreConnect(admin)).rejects.toThrow(/Muitas tentativas/);
  });

  it("desconectar apaga tokens, conta e states pendentes; audita sem token", async () => {
    const s = await startAndAuthorize();
    await Conn.finishMercadoLivreConnect(admin, s);
    await Conn.startMercadoLivreConnect(admin);
    await Mk.disconnectMercadoLivre(admin);
    const row = await db.integration.findUniqueOrThrow({ where: { provider: "mercado_livre" } });
    expect(row).toMatchObject({ configEncrypted: null, accountInfo: null, status: "not_connected", isEnabled: false });
    expect(await db.mlOauthState.count()).toBe(0);
    expect((await Mk.getIntegrationStatus(admin)).state).toBe("not_connected");
    await assertNoSecretsLeaked();
  });
});

describe("E1-a — renovação do token (R-158)", () => {
  async function seedExpired() {
    const t = ml.seedTokens();
    await db.integration.create({ data: { provider: "mercado_livre", kind: "channel", isEnabled: true, status: "connected", accountInfo: { id: "123456789", nickname: "INFINITYLED", siteId: "MLB" },
      configEncrypted: encryptJson({ accessToken: t.access_token, refreshToken: t.refresh_token, expiresAt: new Date(Date.now() - 1000).toISOString(), userId: "123456789" }) } });
  }
  const channel = () => new MercadoLivreChannel(Conn.mercadoLivreTokenStore(), "cid-teste", "secret-teste", ml.fetch);

  it("duas leituras com o token vencido (painel × worker) renovam UMA vez só e as duas funcionam", async () => {
    await seedExpired();
    const r = await Promise.allSettled([channel().getAccount(), channel().getAccount(), channel().getAccount()]);
    expect(r.map((x) => x.status)).toEqual(["fulfilled", "fulfilled", "fulfilled"]);
    expect(ml.refreshCalls()).toBe(1);
    // o token novo foi gravado (e cifrado) antes de ser usado
    const t = decryptJson<ChannelTokens>((await db.integration.findUniqueOrThrow({ where: { provider: "mercado_livre" } })).configEncrypted)!;
    expect(new Date(t.expiresAt!).getTime()).toBeGreaterThan(Date.now() + 3600_000);
    await assertNoSecretsLeaked();
  });

  it("renova ANTES de vencer (faltando menos de 30 min) e não renova à toa quando ainda vale", async () => {
    const t = ml.seedTokens();
    await db.integration.create({ data: { provider: "mercado_livre", kind: "channel", isEnabled: true, status: "connected",
      configEncrypted: encryptJson({ accessToken: t.access_token, refreshToken: t.refresh_token, expiresAt: new Date(Date.now() + 10 * 60_000).toISOString(), userId: "123456789" }) } });
    await channel().getAccount();
    expect(ml.refreshCalls()).toBe(1);
    await channel().getAccount();
    expect(ml.refreshCalls()).toBe(1);
  });

  it("refresh recusado de vez (invalid_grant): 'Reconectar', tokens apagados, sinal de operação, SEM laço de tentativas", async () => {
    await seedExpired();
    await db.integration.update({ where: { provider: "mercado_livre" }, data: { configEncrypted: encryptJson({ accessToken: "APP_USR-fake-velho", refreshToken: "TG-fake-refresh-gasto", expiresAt: new Date(Date.now() - 1000).toISOString(), userId: "123456789" }) } });
    const r = await Promise.allSettled([channel().getAccount(), channel().getAccount()]);
    expect(r.every((x) => x.status === "rejected")).toBe(true);
    expect(ml.refreshCalls()).toBe(1);                                   // o segundo releu sob a trava e viu "sem conexão"
    const row = await db.integration.findUniqueOrThrow({ where: { provider: "mercado_livre" } });
    expect(row).toMatchObject({ configEncrypted: null, status: "reconnect_required" });
    expect((await Mk.getIntegrationStatus(admin)).state).toBe("reconnect_required");
    expect(await db.auditLog.count({ where: { action: "ops.ml_reconnect_required" } })).toBe(1);
    expect(await db.auditLog.count({ where: { action: "integration.reconnect_required" } })).toBe(1);
    await channel().getAccount().catch(() => undefined);
    expect(ml.refreshCalls()).toBe(1);                                   // nenhuma nova tentativa sozinha
    await assertNoSecretsLeaked(["TG-fake-refresh-gasto", "APP_USR-fake-velho"]);
  });
});

describe("E1-a — balde de taxa no banco (M-4)", () => {
  it("app e worker juntos não passam do teto por minuto (fichas no banco, não na memória)", async () => {
    const app = Conn.mercadoLivreRateGate(10, "teste-balde"); const worker = Conn.mercadoLivreRateGate(10, "teste-balde");
    const r = await Promise.allSettled(Array.from({ length: 30 }, (_, i) => (i % 2 ? app : worker).take()));
    const ok = r.filter((x) => x.status === "fulfilled").length;
    expect(ok).toBeGreaterThanOrEqual(10);
    expect(ok).toBeLessThanOrEqual(11);                                  // +1 de recarga se a rodada passar de 6 s
    const neg = r.find((x) => x.status === "rejected") as PromiseRejectedResult;
    expect(neg.reason).toMatchObject({ kind: "rate_limited" });
  });

  it("a ficha é consumida ANTES do HTTP e a chamada sem ficha nem sai", async () => {
    await db.mlRateBucket.create({ data: { provider: "mercado_livre", tokens: 0, refilledAt: new Date() } });
    const auth = new MercadoLivreAuth("cid-teste", "secret-teste", ml.fetch, Conn.mercadoLivreRateGate(1));
    await expect(auth.whoAmI("APP_USR-qualquer")).rejects.toMatchObject({ kind: "rate_limited" });
    expect(ml.calls).toEqual([]);
  });
});

describe("r227 — correções da revisão forte do #227", () => {
  async function seedExpired(over: Partial<ChannelTokens> = {}) {
    const t = ml.seedTokens();
    await db.integration.create({ data: { provider: "mercado_livre", kind: "channel", isEnabled: true, status: "connected", accountInfo: { id: "123456789", nickname: "INFINITYLED", siteId: "MLB" },
      configEncrypted: encryptJson({ accessToken: t.access_token, refreshToken: t.refresh_token, expiresAt: new Date(Date.now() - 1000).toISOString(), userId: "123456789", ...over }) } });
    return t;
  }
  /** outro processo segura a trava da renovação por `ms` (a promessa `ready` resolve quando ele já está com ela) */
  function holdLock(ms: number) {
    let held!: () => void; const ready = new Promise<void>((r) => { held = r; });
    const done = db.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT pg_advisory_xact_lock(${Conn.ML_TOKEN_LOCK})::text AS locked`;
      held(); await new Promise((r) => setTimeout(r, ms));
    }, { timeout: ms + 10_000 });
    return { ready, done };
  }

  it("M-1: espera longa na trava ⇒ sai SEM chamar o ML (o refresh de uso único não é gasto) e a conexão NÃO cai", async () => {
    const t = await seedExpired();
    const h = holdLock(2_500); await h.ready;
    const ch = new MercadoLivreChannel(Conn.mercadoLivreTokenStore({ lockWaitMs: 500 }), "cid-teste", "secret-teste", ml.fetch);
    await expect(ch.getAccount()).rejects.toMatchObject({ kind: "timeout" });
    await h.done;
    expect(ml.refreshCalls()).toBe(0);
    const row = await db.integration.findUniqueOrThrow({ where: { provider: "mercado_livre" } });
    expect(row.status).toBe("connected");
    expect(decryptJson<ChannelTokens>(row.configEncrypted)!.refreshToken).toBe(t.refresh_token);   // o mesmo, ainda válido no ML
    // a próxima leitura renova normalmente com ele
    await new MercadoLivreChannel(Conn.mercadoLivreTokenStore(), "cid-teste", "secret-teste", ml.fetch).getAccount();
    expect(ml.refreshCalls()).toBe(1);
  });

  it("M-1: sem janela para o HTTP e a gravação depois da trava ⇒ não chama o ML", async () => {
    await seedExpired();
    const ch = new MercadoLivreChannel(Conn.mercadoLivreTokenStore({ txTimeoutMs: 9_000, httpMs: 8_000, saveMarginMs: 2_000 }), "cid-teste", "secret-teste", ml.fetch);
    await expect(ch.getAccount()).rejects.toMatchObject({ kind: "timeout" });
    expect(ml.refreshCalls()).toBe(0);
  });

  it("M-1: espera curta na trava + ML lento ⇒ renova uma vez e o token novo é gravado", async () => {
    const t = await seedExpired();
    ml.delayMs = 300;
    const h = holdLock(400); await h.ready;
    await new MercadoLivreChannel(Conn.mercadoLivreTokenStore(), "cid-teste", "secret-teste", ml.fetch).getAccount();
    await h.done;
    expect(ml.refreshCalls()).toBe(1);
    expect(decryptJson<ChannelTokens>((await db.integration.findUniqueOrThrow({ where: { provider: "mercado_livre" } })).configEncrypted)!.refreshToken).not.toBe(t.refresh_token);
  });

  it("M-2: app sem offline_access (token sem refresh_token) ⇒ a conexão é RECUSADA com o motivo; nada guardado", async () => {
    ml.omitRefresh = true;
    const s = await startAndAuthorize();
    expect((await Conn.finishMercadoLivreConnect(admin, s)).result).toBe("no_offline_access");
    expect(await db.integration.count()).toBe(0);
    expect((await db.auditLog.findFirstOrThrow({ where: { action: "integration.connect_refused" } })).after).toMatchObject({ reason: "no_offline_access" });
  });

  it("M-2: conexão antiga sem refresh_token que venceu ⇒ Reconectar + sinal de operação (nunca Conectado falso)", async () => {
    await seedExpired({ refreshToken: null });
    await expect(new MercadoLivreChannel(Conn.mercadoLivreTokenStore(), "cid-teste", "secret-teste", ml.fetch).getAccount()).rejects.toMatchObject({ kind: "reconnect_required" });
    expect((await Mk.getIntegrationStatus(admin)).state).toBe("reconnect_required");
    expect(await db.auditLog.count({ where: { action: "ops.ml_reconnect_required" } })).toBe(1);
    expect(ml.refreshCalls()).toBe(0);
  });

  it("M-4: a leitura antiga (R-171) fica desligada por padrão — o serviço recusa", async () => {
    const { channelsConfig } = await import("@config/channels");
    expect(channelsConfig.mercadoLivre.legacyReadEnabled).toBe(false);
    expect(Mk.mlLegacyReadEnabled()).toBe(false);
    await expect(Mk.syncListings(admin)).rejects.toThrow(/próxima atualização/);
    await expect(Mk.previewOrdersFromApi(admin, new Date())).rejects.toThrow(/próxima atualização/);
  });

  it("B-3: cifra que não decifra (chave trocada) ⇒ Reconectar, não Conectado", async () => {
    await db.integration.create({ data: { provider: "mercado_livre", kind: "channel", isEnabled: true, status: "connected", accountInfo: { id: "123456789", nickname: "X", siteId: "MLB" },
      configEncrypted: new Uint8Array(Buffer.from("x".repeat(60))) } });
    await expect(new MercadoLivreChannel(Conn.mercadoLivreTokenStore(), "cid-teste", "secret-teste", ml.fetch).getAccount()).rejects.toMatchObject({ kind: "not_configured" });
    expect((await Mk.getIntegrationStatus(admin)).state).toBe("reconnect_required");
    expect((await db.auditLog.findFirstOrThrow({ where: { action: "integration.reconnect_required" } })).after).toMatchObject({ reason: "undecryptable" });
  });

  it("B-4: sem conta esperada, reconectar com OUTRA conta é recusado (desconectar antes); a mesma conta reconecta", async () => {
    let s = await startAndAuthorize();
    expect((await Conn.finishMercadoLivreConnect(admin, s)).result).toBe("connected_unverified");
    await db.integration.update({ where: { provider: "mercado_livre" }, data: { configEncrypted: null, status: "reconnect_required" } });
    ml.account = { id: 777, nickname: "OUTRA", site_id: "MLB" };
    s = await startAndAuthorize();
    expect((await Conn.finishMercadoLivreConnect(admin, s)).result).toBe("different_account");
    expect((await db.auditLog.findFirstOrThrow({ where: { action: "integration.connect_refused" } })).after).toMatchObject({ previousAccountId: "123456789", accountId: "777" });
    ml.account = { id: 123456789, nickname: "INFINITYLED", site_id: "MLB" };
    s = await startAndAuthorize();
    expect((await Conn.finishMercadoLivreConnect(admin, s)).result).toBe("connected_unverified");
    await Mk.disconnectMercadoLivre(admin);
    ml.account = { id: 777, nickname: "OUTRA", site_id: "MLB" };
    s = await startAndAuthorize();
    expect((await Conn.finishMercadoLivreConnect(admin, s)).result).toBe("connected_unverified");   // depois de Desconectar, pode trocar
  });

  it("B-1: adapter de TESTE recusado em produção (vira não configurado; os atalhos de teste lançam)", async () => {
    const prev = { NODE_ENV: process.env.NODE_ENV, APP_ENV: process.env.APP_ENV }; const prevMode = env.ML_CHANNEL_MODE;
    Conn.setMercadoLivreAuthForTests(null);
    try {
      Object.assign(process.env, { NODE_ENV: "production", APP_ENV: "production" }); env.ML_CHANNEL_MODE = "fixture";
      expect(Conn.mlFixtureMode()).toBe(false);
      expect(Conn.mercadoLivreAuth().isConfigured()).toBe(false);
      expect(() => Conn.setMercadoLivreAuthForTests(new MercadoLivreAuth("a", "b", ml.fetch))).toThrow(/recusado em produção/);
      expect(() => Mk.setMlLegacyReadForTests(true)).toThrow(/recusado em produção/);
    } finally { Object.assign(process.env, prev); env.ML_CHANNEL_MODE = prevMode; }
  });
});
