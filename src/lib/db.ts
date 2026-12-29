/**
 * Único ponto de acesso ao banco. Só `src/modules/**\/*.repo.ts` importa daqui.
 * Client gerado em src/generated/prisma (query compiler WASM + driver adapter pg → sem binário nativo).
 */
import { PrismaClient } from "@/generated/prisma/client";
import { PrismaPg } from "@prisma/adapter-pg";
import { env } from "@config/env";

const globalForPrisma = globalThis as unknown as { prisma?: PrismaClient };

/**
 * R-230b: espera máxima por uma conexão (na fila do conjunto cheio ou abrindo uma nova). Sem isto o `pg` espera sem fim.
 * Limita só a ESPERA: não interrompe consulta nem transação em andamento.
 */
const CONNECT_TIMEOUT_MS = 8_000;

function createClient() {
  if (!env.DATABASE_URL) throw new Error("DATABASE_URL não configurada (ver .env.example)");
  // A-6 (homologação local): as colunas são `timestamp` SEM fuso e o Prisma as lê como UTC; `now()`/`CURRENT_TIMESTAMP` do
  // banco (padrões de coluna, triggers, SQL das migrations) usam o fuso da SESSÃO. Banco com outro `TimeZone` (ex.:
  // America/Sao_Paulo) deslocava os horários. A sessão da aplicação é fixada em UTC; `options` na própria DATABASE_URL
  // prevalece sobre este valor — o readiness (DATABASE_TIMEZONE) confere o fuso efetivo.
  const adapter = new PrismaPg({ connectionString: env.DATABASE_URL, options: "-c TimeZone=UTC", connectionTimeoutMillis: CONNECT_TIMEOUT_MS });
  return new PrismaClient({ adapter, log: env.NODE_ENV === "development" ? ["warn", "error"] : ["error"] });
}

/**
 * Cliente para OUTRO banco (LGPD, PR-L2: reaplicar as lápides num banco restaurado, `TARGET_DATABASE_URL`). Mesma sessão em UTC.
 * Quem cria desconecta (`$disconnect`).
 */
export function createDbClient(connectionString: string) {
  return new PrismaClient({ adapter: new PrismaPg({ connectionString, options: "-c TimeZone=UTC", connectionTimeoutMillis: CONNECT_TIMEOUT_MS }), log: ["error"] });
}

export const db: PrismaClient = globalForPrisma.prisma ?? createClient();
if (env.NODE_ENV !== "production") globalForPrisma.prisma = db;
export type Db = PrismaClient;
export { Prisma } from "@/generated/prisma/client";
