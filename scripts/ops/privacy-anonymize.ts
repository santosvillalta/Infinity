/**
 * LGPD (R-08 §5 passo 6, §14) — anonimiza o titular, no servidor, depois de confirmar a identidade pelo e-mail cadastrado (§5 passo 2):
 *   pnpm ops:privacy-anonymize --email "<e-mail do titular>" --operador "<seu nome>" --pedido "<referência do pedido no registro>"
 * A lógica mora em `privacy-anonymize-cli.ts`.
 */
import { db } from "@/lib/db";
import { runPrivacyAnonymize } from "./privacy-anonymize-cli";

runPrivacyAnonymize(process.argv.slice(2)).then(async (c) => { await db.$disconnect(); process.exit(c); })
  .catch(async (e) => { console.error((e as Error)?.name ?? "erro"); await db.$disconnect(); process.exit(1); });
