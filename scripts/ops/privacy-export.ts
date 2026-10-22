/**
 * LGPD (R-08 §5 passo 4, §13) — gera o arquivo "seus dados" do titular, no servidor:
 *   pnpm ops:privacy-export --email "<e-mail do titular>" --operador "<seu nome>" --saida "<pasta fora do repositório>"
 * Só depois de confirmar a identidade pelo e-mail cadastrado (R-08 §5 passo 2). A lógica mora em `privacy-export-cli.ts`.
 */
import { db } from "@/lib/db";
import { runPrivacyExport } from "./privacy-export-cli";

runPrivacyExport(process.argv.slice(2)).then(async (c) => { await db.$disconnect(); process.exit(c); })
  .catch(async (e) => { console.error((e as Error)?.name ?? "erro"); await db.$disconnect(); process.exit(1); });
