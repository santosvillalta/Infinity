/** Conciliação de pagamentos pendentes (webhook que não chegou). `pnpm tsx src/jobs/poll-payments.ts` */
import { db } from "@/lib/db";
import { pollPendingPayments } from "@/modules/payments/payments.service";
export async function run() { return pollPendingPayments(); }
if (process.argv[1] && /poll-payments/.test(process.argv[1])) {
  run().then(async (r) => { console.log(`pagamentos verificados: ${r.checked}, alterados: ${r.changed}`); await db.$disconnect(); })
    .catch(async (e) => { console.error(e); await db.$disconnect(); process.exit(1); });
}
