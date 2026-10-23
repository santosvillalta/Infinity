/** LGPD (R-08 §14.6): `pnpm ops:privacy-tombstones --exportar` e/ou `--saida "<pasta>"`. A lógica mora em `privacy-tombstones-cli.ts`. */
import { db } from "@/lib/db";
import { runPrivacyTombstones } from "./privacy-tombstones-cli";

runPrivacyTombstones(process.argv.slice(2)).then(async (c) => { await db.$disconnect(); process.exit(c); })
  .catch(async (e) => { console.error((e as Error)?.name ?? "erro"); await db.$disconnect(); process.exit(1); });
