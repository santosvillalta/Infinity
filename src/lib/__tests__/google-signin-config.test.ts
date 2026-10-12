/**
 * "Entrar com o Google" — revisão do PR #58: BAIXA-4 (a chave tolera variações e um valor estranho DESLIGA, sem derrubar o
 * site) e BAIXA-10 (vetores de redirecionamento aberto no destino pós-login, `safeBack`).
 */
import { describe, expect, it } from "vitest";
import { parseEnv } from "@config/env";
import { safeBack } from "../safe-back";

const env = (e: Record<string, string>) => parseEnv({ NODE_ENV: "development", ...e } as unknown as NodeJS.ProcessEnv);

describe("chave CUSTOMER_GOOGLE_SIGNIN e GOOGLE_OAUTH_MODE (BAIXA-4)", () => {
  it("on/ON/true/1 ligam; off, vazio ou qualquer outro valor desligam — nunca lança (um erro de digitação não derruba a loja)", () => {
    for (const v of ["on", "ON", " On ", "true", "TRUE", "1"]) expect(env({ CUSTOMER_GOOGLE_SIGNIN: v }).CUSTOMER_GOOGLE_SIGNIN, v).toBe("on");
    for (const v of ["off", "OFF", "", "false", "0", "talvez", "sim"]) expect(env({ CUSTOMER_GOOGLE_SIGNIN: v }).CUSTOMER_GOOGLE_SIGNIN, v).toBe("off");
    expect(parseEnv({ NODE_ENV: "development" } as unknown as NodeJS.ProcessEnv).CUSTOMER_GOOGLE_SIGNIN).toBe("off");
  });
  it("GOOGLE_OAUTH_MODE: só 'fixture' (qualquer caixa) liga o adaptador de teste; vazio ou outro valor = real", () => {
    expect(env({ GOOGLE_OAUTH_MODE: "FIXTURE" }).GOOGLE_OAUTH_MODE).toBe("fixture");
    for (const v of ["", "real", "x"]) expect(env({ GOOGLE_OAUTH_MODE: v }).GOOGLE_OAUTH_MODE, v).toBe("real");
  });
});

describe("safeBack — destino pós-login só interno e conhecido (BAIXA-10)", () => {
  it("aceita os caminhos da conta, do checkout, da consulta e do pedido", () => {
    for (const ok of ["/minha-conta", "/minha-conta/pedidos", "/minha-conta/pedidos/123", "/checkout", "/meus-pedidos", "/pedido/0f8fad5b-d9cb-469f-a165-70867728950e"]) expect(safeBack(ok), ok).toBe(ok);
  });
  it("recusa URL externa, protocolo relativo, barra invertida, codificação, esquema, quebra de linha e caminho desconhecido", () => {
    for (const bad of ["https://outro.exemplo.com", "//outro.exemplo.com", "/\\outro.exemplo.com", "/%2f%2foutro.exemplo.com", "javascript:alert(1)",
      "/minha-conta\r\nSet-Cookie:x", "/minha-conta?x=//outro", "/admin", "/entrar/google", "", null, undefined, 42]) expect(safeBack(bad), String(bad)).toBe("/minha-conta");
  });
});
