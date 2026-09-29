/** 26C.3 — conciliação de estornos sem resultado final (só consulta o gateway). `pnpm tsx src/jobs/reconcile-refunds.ts` */
import { db } from "@/lib/db";
import { reconcilePendingRefunds } from "@/modules/payments/refunds.service";
export async function run() { return reconcilePendingRefunds(); }
if (process.argv[1] && /reconcile-refunds/.test(process.argv[1])) {
  run().then(async (r) => { console.log(`estornos verificados: ${r.checked}, concluídos: ${r.succeeded}, não executados: ${r.failed}, ainda sem resultado: ${r.unresolved}`); await db.$disconnect(); })
    .catch(async (e) => { console.error(e); await db.$disconnect(); process.exit(1); });
}
