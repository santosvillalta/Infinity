/** LGPD (R-08 §14.6): reaplica a lista de fora num banco restaurado. A lógica mora em `privacy-reapply-cli.ts`. */
import { runPrivacyReapply } from "./privacy-reapply-cli";

runPrivacyReapply(process.argv.slice(2)).then((c) => process.exit(c))
  .catch((e) => { console.error((e as Error)?.name ?? "erro"); process.exit(1); });
