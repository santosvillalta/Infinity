/** Job: lembrete de pagamento (um e-mail por pedido, ~10 min antes de a reserva vencer). Rodar a cada minuto. `pnpm tsx src/jobs/payment-reminders.ts` */
import { db } from "@/lib/db";
import { runPaymentReminders } from "@/modules/payments/payment-reminder.service";
import { isEntrypoint } from "./entrypoint";

export async function run() { return runPaymentReminders(new Date()); }

if (isEntrypoint(process.argv[1], "payment-reminders")) {
  run().then(async (r) => { console.log(`lembretes de pagamento: ${JSON.stringify(r)}`); await db.$disconnect(); })
    .catch(async (e) => { console.error(e); await db.$disconnect(); process.exit(1); });
}
