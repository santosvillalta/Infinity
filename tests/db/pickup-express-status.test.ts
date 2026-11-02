/** Retirada expressa, parte A: chave desligada por padrão; ligada sem segredo = desligada e prontidão BLOCKED (falha fechada). Banco `_test`. */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { db, truncateAll } from "./setup";
import { runSeed } from "../../prisma/seed/seed";
import { env } from "@config/env";
import { pickupExpressStatus } from "@/modules/pickup-express";
import { runReadiness } from "@/modules/ops/readiness";

const check = async () => (await runReadiness()).checks.find((c) => c.id === "PICKUP_EXPRESS");
const setSwitch = (value: boolean) => db.setting.update({ where: { key: "pickup.express.enabled" }, data: { value } });

beforeAll(async () => { process.env.SEED_ADMIN_PASSWORD = "dev-only-change-me"; await truncateAll(); await runSeed(); }, 180_000);
afterAll(async () => { env.PICKUP_CODE_SECRET = undefined; await truncateAll(); await db.$disconnect(); });

describe("retirada expressa — chave e segredo", () => {
  it("seed: desligada; prontidão READY 'desligada'", async () => {
    expect(await pickupExpressStatus()).toMatchObject({ active: false, switchOn: false });
    expect(await check()).toMatchObject({ status: "READY" });
  });
  it("chave ligada SEM segredo: continua desligada e a prontidão diz BLOCKED", async () => {
    env.PICKUP_CODE_SECRET = undefined; await setSwitch(true);
    expect(await pickupExpressStatus()).toEqual({ active: false, switchOn: true, secretOk: false });
    expect(await check()).toMatchObject({ status: "BLOCKED" });
    env.PICKUP_CODE_SECRET = "curto";
    expect((await pickupExpressStatus()).active).toBe(false);
  });
  it("chave ligada COM segredo de 32+: ativa", async () => {
    env.PICKUP_CODE_SECRET = "x".repeat(32); await setSwitch(true);
    expect(await pickupExpressStatus()).toEqual({ active: true, switchOn: true, secretOk: true });
    expect(await check()).toMatchObject({ status: "READY" });
    await setSwitch(false);
  });
});
