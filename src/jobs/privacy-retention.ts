/**
 * Job: guarda e limpeza automática da LGPD (PR-L4; docs/05-seguranca/R-08_L4_GUARDA_E_REGISTRO.md §2). A cada 6 h, um lote por categoria;
 * só contagens no log. O comando `pnpm ops:privacy-retention` usa a MESMA trava (`PRIVACY_RETENTION_LOCK`): nunca rodam juntos.
 */
import { runRetention } from "@/modules/privacy/privacy-retention.service";

export const PRIVACY_RETENTION_LOCK = 22_021;

export async function run() {
  const r = await runRetention();
  return { status: r.status, ...(r.reason ? { reason: r.reason } : {}), counts: r.counts, listExported: r.listExported ?? null };
}
