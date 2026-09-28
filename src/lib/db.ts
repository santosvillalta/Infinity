/**
 * Único ponto de acesso ao banco. Só `src/modules/**\/*.repo.ts` importa daqui.
 * Client gerado em src/generated/prisma (query compiler WASM + driver adapter pg → sem binário nativo).
 */
import { PrismaClient } from "@/generated/prisma/client";
import { PrismaPg } from "@prisma/adapter-pg";
import { env } from "@config/env";

const globalForPrisma = globalThis as unknown as { prisma?: PrismaClient };

function createClient() {
  if (!env.DATABASE_URL) throw new Error("DATABASE_URL não configurada (ver .env.example)");
  const adapter = new PrismaPg({ connectionString: env.DATABASE_URL });
  return new PrismaClient({ adapter, log: env.NODE_ENV === "development" ? ["warn", "error"] : ["error"] });
}

export const db: PrismaClient = globalForPrisma.prisma ?? createClient();
if (env.NODE_ENV !== "production") globalForPrisma.prisma = db;
export type Db = PrismaClient;
export { Prisma } from "@/generated/prisma/client";
