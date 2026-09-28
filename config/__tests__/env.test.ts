import { describe, expect, it } from "vitest";
import { parseEnv } from "../env";

describe("config/env — validação técnica", () => {
  it("em desenvolvimento aceita integrações vazias (adapters caem no provisório)", () => {
    const env = parseEnv({ NODE_ENV: "development", MP_ACCESS_TOKEN: "" } as unknown as NodeJS.ProcessEnv);
    expect(env.MP_ACCESS_TOKEN).toBeUndefined();
    expect(env.ME_SANDBOX).toBe(true);
  });
  it("em produção exige DATABASE_URL, AUTH_SECRET e APP_ENCRYPTION_KEY", () => {
    expect(() => parseEnv({ NODE_ENV: "production" } as unknown as NodeJS.ProcessEnv)).toThrow(/DATABASE_URL/);
  });
  it("rejeita URL inválida do site", () => {
    expect(() => parseEnv({ NEXT_PUBLIC_SITE_URL: "loja" } as unknown as NodeJS.ProcessEnv)).toThrow();
  });
});
