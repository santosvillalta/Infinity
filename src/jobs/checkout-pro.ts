/**
 * Checkout Pro — prazo vencido (relógio), preferências com criação desconhecida e descoberta periódica das cobranças das
 * sessões. Só CONSULTA o gateway; nunca cria preferência nem cobrança. Sem sessões, não faz nada. `pnpm tsx src/jobs/checkout-pro.ts`
 */
import { db } from "@/lib/db";
import { runCheckoutProMaintenance } from "@/modules/payments/checkout-charges.service";
export async function run() { return runCheckoutProMaintenance(); }
if (process.argv[1] && /checkout-pro/.test(process.argv[1])) {
  run().then(async (r) => { console.log(JSON.stringify(r)); await db.$disconnect(); })
    .catch(async (e) => { console.error((e as Error).name); await db.$disconnect(); process.exit(1); });
}
