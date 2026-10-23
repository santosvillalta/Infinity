/**
 * Job: guarda e limpeza automática da LGPD (PR-L4; docs/05-seguranca/R-08_L4_GUARDA_E_REGISTRO.md §2 e §10). Um lote por categoria, teto
 * de 90 s; só contagens no log. A chave `PRIVACY_RETENTION` decide (M-3 da revisão do #102): `off` não roda; `ensaio` (PADRÃO) só conta e
 * audita; `on` limpa de verdade. O comando `pnpm ops:privacy-retention` usa a MESMA trava (`PRIVACY_RETENTION_LOCK`): nunca rodam juntos.
 */
import { runRetention } from "@/modules/privacy/privacy-retention.service";
import { privacyRetentionMode } from "@/lib/privacy-retention-mode";

/** M-2 da revisão do #102: a 22_021 é a da varredura de alertas (`alerts.service.ts`); nenhuma chave de trava se repete em `src/` (teste) */
export const PRIVACY_RETENTION_LOCK = 22_022;

export async function run() {
  const mode = privacyRetentionMode();
  if (mode === "off") return { status: "off", mode };
  const r = await runRetention({ dryRun: mode !== "on" });
  return { status: r.status, mode, ...(r.reason ? { reason: r.reason } : {}), counts: r.counts, listExported: r.listExported ?? null };
}
