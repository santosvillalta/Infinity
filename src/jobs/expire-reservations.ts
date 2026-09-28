/** Job: libera reservas de estoque vencidas. Rodar a cada minuto (cron/scheduler). `pnpm tsx src/jobs/expire-reservations.ts` */
import { db } from "@/lib/db";
import { expireReservations } from "@/modules/inventory/inventory.service";

export async function run() { return expireReservations(new Date()); }

if (process.argv[1] && /expire-reservations/.test(process.argv[1])) {
  run().then(async (n) => { console.log(`reservas expiradas liberadas: ${n}`); await db.$disconnect(); })
    .catch(async (e) => { console.error(e); await db.$disconnect(); process.exit(1); });
}
