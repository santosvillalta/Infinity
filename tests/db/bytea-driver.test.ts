/**
 * Contrato do driver com `bytea` (coluna `integrations.config_encrypted`). Regressão da incompatibilidade
 * `@prisma/adapter-pg` 7.x × `@prisma/client` 6.19 ("JS functions cannot be represented as a serde_json::Value"),
 * que quebrava QUALQUER leitura de Bytes (tokens cifrados do Mercado Livre). Só bytes FICTÍCIOS, só no banco `_test`.
 */
import { afterAll, describe, expect, it } from "vitest";
import { db } from "./setup";

const PROVIDER = "teste_bytea_driver";
const FAKE = Buffer.from([0x00, 0x01, 0x7f, 0x80, 0xfe, 0xff, 0x2a, 0x00, 0x10]);   // inclui 0x00 e bytes > 0x7f
const FAKE2 = Buffer.from(Array.from({ length: 512 }, (_, i) => (i * 37) % 256));

afterAll(async () => { await db.integration.deleteMany({ where: { provider: PROVIDER } }); await db.$disconnect(); });

describe("driver — Bytes/bytea ida e volta", () => {
  it("A+B+C) grava, lê e compara byte a byte", async () => {
    await db.integration.deleteMany({ where: { provider: PROVIDER } });
    const created = await db.integration.create({ data: { provider: PROVIDER, kind: "channel", configEncrypted: FAKE } });
    expect(Buffer.from(created.configEncrypted!).equals(FAKE)).toBe(true);
    const read = await db.integration.findUniqueOrThrow({ where: { provider: PROVIDER } });
    expect(read.configEncrypted).toBeInstanceOf(Uint8Array);
    expect(Buffer.from(read.configEncrypted!).equals(FAKE)).toBe(true);
  });

  it("D+E) upsert devolve e persiste o novo valor; leitura posterior confere", async () => {
    const up = await db.integration.upsert({ where: { provider: PROVIDER }, update: { configEncrypted: FAKE2, status: "connected" }, create: { provider: PROVIDER, kind: "channel", configEncrypted: FAKE2 } });
    expect(Buffer.from(up.configEncrypted!).equals(FAKE2)).toBe(true);
    const again = await db.integration.findUniqueOrThrow({ where: { provider: PROVIDER } });
    expect(Buffer.from(again.configEncrypted!).equals(FAKE2)).toBe(true);
    // a coluna continua bytea no banco (nada de texto como contorno)
    const [col] = await db.$queryRaw<{ data_type: string }[]>`SELECT data_type FROM information_schema.columns WHERE table_name = 'integrations' AND column_name = 'config_encrypted'`;
    expect(col.data_type).toBe("bytea");
  });

  it("null continua null", async () => {
    await db.integration.update({ where: { provider: PROVIDER }, data: { configEncrypted: null } });
    expect((await db.integration.findUniqueOrThrow({ where: { provider: PROVIDER } })).configEncrypted).toBeNull();
  });
});
