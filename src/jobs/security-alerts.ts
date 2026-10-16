/** Job: varredura dos alertas de segurança ao dono (lê a auditoria, enfileira e envia; ver alerts.service). Rodar a cada minuto. `pnpm tsx src/jobs/security-alerts.ts` */
import { db } from "@/lib/db";
import { scanSecurityAlerts } from "@/modules/security-alerts/alerts.service";

export async function run() { return scanSecurityAlerts(new Date()); }

if (process.argv[1] && /security-alerts\.(ts|js|mjs|cjs)$/.test(process.argv[1])) {
  run().then(async (r) => { console.log(`alertas de segurança: ${JSON.stringify(r)}`); await db.$disconnect(); })
    .catch(async (e) => { console.error(e); await db.$disconnect(); process.exit(1); });
}
