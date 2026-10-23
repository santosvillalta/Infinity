/** LGPD, PR-L4 (R-08_L4 §2): `pnpm ops:privacy-retention [--ensaio] [--lote <n>]`. A lógica mora em `privacy-retention-cli.ts`. */
import { db } from "@/lib/db";
import { runPrivacyRetention } from "./privacy-retention-cli";

runPrivacyRetention(process.argv.slice(2)).then(async (c) => { await db.$disconnect(); process.exit(c); })
  .catch(async (e) => { console.error((e as Error)?.name ?? "erro"); await db.$disconnect(); process.exit(1); });
