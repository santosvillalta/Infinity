/**
 * r302 B1: o filtro que decide "pare a rodada" (fila travada OU sem conexão com o banco) precisa reconhecer o erro que o banco e o
 * driver devolvem de verdade, inclusive o sem código ("timeout exceeded when trying to connect"). Um erro de um pedido só NÃO pode parar a rodada.
 */
import { describe, expect, it } from "vitest";
import { isLockOrPoolError } from "../order-notices";

const err = (message: string, extra: Record<string, unknown> = {}) => Object.assign(new Error(message), extra);

describe("isLockOrPoolError", () => {
  it("trava e espera por conexão (já reconhecidos)", () => {
    for (const e of [err("x", { code: "P2034" }), err("x", { code: "P2024" }), err("x", { code: "P2028" }), err("x", { meta: { code: "40P01" } }), err("x", { meta: { code: "55P03" } }),
      err("deadlock detected"), err("canceling statement due to lock timeout"), err("Timed out fetching a new connection from the connection pool")]) expect(isLockOrPoolError(e), String(e.message)).toBe(true);
  });
  it("falta de conexão com o banco (B1 da r302): mensagem do driver sem código, conexão cortada, banco recusando, códigos P1001/P1002/P1008/P1017", () => {
    for (const e of [err("timeout exceeded when trying to connect"), err("connection error"), err("Connection terminated unexpectedly"), err("Connection terminated due to connection timeout"),
      err("the database system is not currently accepting connections"), err("the database system is starting up", { code: "57P03" }),
      err("x", { code: "P1001" }), err("x", { code: "P1002" }), err("x", { code: "P1008" }), err("x", { code: "P1017" }),
      err("Can't reach database server at `127.0.0.1:5432`", { code: "P1001" })]) expect(isLockOrPoolError(e), String(e.message)).toBe(true);
  });
  it("erro de UM pedido não para a rodada (o pedido é pulado e a varredura segue)", () => {
    for (const e of [err("r298: pedido com defeito"), err("Unique constraint failed", { code: "P2002" }), err("Invalid value for argument", { code: "P2009" }), err("e-mail ana@exemplo.com inválido"), "texto", null, undefined]) expect(isLockOrPoolError(e), String(e)).toBe(false);
  });
});
