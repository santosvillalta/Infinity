import { randomBytes } from "node:crypto";
import { afterEach, describe, expect, it, vi } from "vitest";
import { clientIpPolicyBootError, isProductionRuntime } from "../runtime-env";
import { isProductionRuntime as fromRuntimeGuard } from "../runtime-guard";
import { register } from "../../instrumentation";

/**
 * R-52 (decisão do dono, 10/10): em PRODUÇÃO o servidor não sobe sem a política de IP; em desenvolvimento, testes, E2E e na
 * demonstração local nada muda. Ver docs/05-seguranca/R-52_PRODUCAO_SEM_POLITICA_IP.md.
 */
const PROD = { NODE_ENV: "production" } as const;

describe("clientIpPolicyBootError", () => {
  it("produção sem política (ausente, vazia, none ou inválida) → mensagem com a variável exata e os valores aceitos", () => {
    for (const source of [undefined, "", "none", "X-Forwarded-For", "forwarded"]) {
      const msg = clientIpPolicyBootError({ ...PROD, CLIENT_IP_SOURCE: source });
      expect(msg, String(source)).not.toBeNull();
      expect(msg).toContain("CLIENT_IP_SOURCE");
      expect(msg).toContain("x-forwarded-for");
      expect(msg).toContain("x-real-ip");
      expect(msg).toContain("TRUSTED_PROXY_HOPS");
      expect(msg).toContain("R-52_PRODUCAO_SEM_POLITICA_IP.md");
    }
    expect(clientIpPolicyBootError(PROD)).toContain("ausente");
    expect(clientIpPolicyBootError({ ...PROD, CLIENT_IP_SOURCE: "none" })).toContain("none");
  });

  it("produção com política válida → sobe", () => {
    expect(clientIpPolicyBootError({ ...PROD, CLIENT_IP_SOURCE: "x-forwarded-for" })).toBeNull();
    expect(clientIpPolicyBootError({ ...PROD, CLIENT_IP_SOURCE: "x-forwarded-for", TRUSTED_PROXY_HOPS: "2" })).toBeNull();
    expect(clientIpPolicyBootError({ ...PROD, CLIENT_IP_SOURCE: "x-real-ip" })).toBeNull();
  });

  it("desenvolvimento, testes, E2E e demonstração local → nada muda, mesmo sem política", () => {
    for (const env of [
      { NODE_ENV: "development" }, { NODE_ENV: "test" },
      { ...PROD, APP_ENV: "test" }, { ...PROD, APP_ENV: "e2e" }, { ...PROD, APP_ENV: "development" }, { ...PROD, APP_ENV: "staging-demo" },
    ]) expect(clientIpPolicyBootError({ ...env, CLIENT_IP_SOURCE: "none" }), JSON.stringify(env)).toBeNull();
  });

  it("valor recebido aparece cortado em 40 caracteres e em uma linha (nada de log gigante ou forjado)", () => {
    const cortado = /valor atual: "([^"]*)"/.exec(clientIpPolicyBootError({ ...PROD, CLIENT_IP_SOURCE: `x${"y".repeat(500)}` })!)?.[1];
    expect(cortado).toBe(`x${"y".repeat(39)}`);
    const quebra = /valor atual: "([^"]*)"/.exec(clientIpPolicyBootError({ ...PROD, CLIENT_IP_SOURCE: "a\nFALSO\r\tb" })!)?.[1];
    expect(quebra).toBe("a FALSO b");                                     // espaço no lugar da quebra (nem escapada)
  });

  it("TRUSTED_PROXY_HOPS: vazio ou 1 a 5 sobe; inválido não sobe (subiria respondendo 500 a tudo)", () => {
    for (const hops of [undefined, "", "1", "2", "5"]) expect(clientIpPolicyBootError({ ...PROD, CLIENT_IP_SOURCE: "x-forwarded-for", TRUSTED_PROXY_HOPS: hops }), String(hops)).toBeNull();
    for (const hops of ["0", "6", "abc", "1.5", "-1"]) {
      const msg = clientIpPolicyBootError({ ...PROD, CLIENT_IP_SOURCE: "x-forwarded-for", TRUSTED_PROXY_HOPS: hops });
      expect(msg, hops).toContain("TRUSTED_PROXY_HOPS");
      expect(msg).toContain("1 a 5");
    }
    expect(clientIpPolicyBootError({ NODE_ENV: "development", CLIENT_IP_SOURCE: "x-forwarded-for", TRUSTED_PROXY_HOPS: "abc" })).toBeNull();
  });
});

describe("isProductionRuntime", () => {
  it("o runtime-guard reexporta a mesma função (uma regra só)", () => {
    expect(fromRuntimeGuard).toBe(isProductionRuntime);
  });
  it("critério inalterado", () => {
    expect(isProductionRuntime(PROD)).toBe(true);
    expect(isProductionRuntime({ ...PROD, APP_ENV: "production" })).toBe(true);
    for (const APP_ENV of ["test", "e2e", "development", "staging-demo"]) expect(isProductionRuntime({ ...PROD, APP_ENV })).toBe(false);
    expect(isProductionRuntime({ NODE_ENV: "development" })).toBe(false);
  });
});

describe("register() — gancho de inicialização do servidor", () => {
  const saved = { ...process.env };
  afterEach(() => { process.env = { ...saved }; vi.restoreAllMocks(); });
  // segredos de teste fortes e aleatórios: este bloco testa só a política de IP (segredos na subida: R-85,
  // tests/db/production-blockers.test.ts)
  const SECRETS = { AUTH_SECRET: randomBytes(32).toString("base64"), APP_ENCRYPTION_KEY: randomBytes(32).toString("base64") };
  const run = async (env: Record<string, string | undefined>) => {
    process.env = { ...saved, APP_ENV: undefined, CLIENT_IP_SOURCE: undefined, ...SECRETS, ...env } as NodeJS.ProcessEnv;
    const exit = vi.spyOn(process, "exit").mockImplementation((() => undefined) as never);
    const error = vi.spyOn(console, "error").mockImplementation(() => undefined);
    await register();
    return { exit, error };
  };

  it("produção sem política → escreve a mensagem e encerra com código 1", async () => {
    const { exit, error } = await run({ NODE_ENV: "production", NEXT_RUNTIME: "nodejs" });
    expect(exit).toHaveBeenCalledWith(1);
    expect(String(error.mock.calls[0]?.[0])).toContain("CLIENT_IP_SOURCE");
  });
  it("produção com política → não encerra", async () => {
    const { exit } = await run({ NODE_ENV: "production", NEXT_RUNTIME: "nodejs", CLIENT_IP_SOURCE: "x-forwarded-for" });
    expect(exit).not.toHaveBeenCalled();
  });
  it("demonstração local e E2E → não encerram", async () => {
    for (const APP_ENV of ["staging-demo", "e2e"]) {
      const { exit } = await run({ NODE_ENV: "production", NEXT_RUNTIME: "nodejs", APP_ENV });
      expect(exit, APP_ENV).not.toHaveBeenCalled();
      vi.restoreAllMocks();
    }
  });
  it("runtime edge (middleware) → não decide nada", async () => {
    const { exit } = await run({ NODE_ENV: "production", NEXT_RUNTIME: "edge" });
    expect(exit).not.toHaveBeenCalled();
  });
});
