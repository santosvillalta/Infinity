/** Job: marca como expirados os orçamentos vencidos (função da Etapa 16). `pnpm tsx src/jobs/expire-quotes.ts` */
import { db } from "@/lib/db";
import { expireQuotes } from "@/modules/quotes/quotes.service";

export async function run() { return expireQuotes(new Date()); }

if (process.argv[1] && /expire-quotes/.test(process.argv[1])) {
  run().then(async (n) => { console.log(`orçamentos expirados: ${n}`); await db.$disconnect(); })
    .catch(async (e) => { console.error(e); await db.$disconnect(); process.exit(1); });
}
