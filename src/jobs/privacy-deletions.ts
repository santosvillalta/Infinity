/**
 * Job (LGPD, PR-L3 — R-08 §15.4): executa as exclusões pedidas pela conta cuja carência de 7 dias venceu, pelo MESMO serviço do PR-L2
 * (que reconfere as pré-condições na hora), e apaga das trocas de e-mail o que passou do prazo do "não fui eu". `pnpm tsx src/jobs/privacy-deletions.ts`
 */
import { db } from "@/lib/db";
import { reconcileAccountRegistry, runDueDeletions } from "@/modules/privacy/privacy-account.service";
import { purgeEmailChanges } from "@/modules/privacy/email-change.service";
import { isEntrypoint } from "./entrypoint";

export async function run() {
  const now = new Date();
  // B-4 da revisão 6366557509: a purga das trocas roda mesmo se a rodada de exclusões falhar
  let failure: unknown = null;
  const exclusoes = await runDueDeletions(now).catch((e: unknown) => { failure = e ?? new Error("falha nas exclusões"); return null; });
  const trocasDeEmail = await purgeEmailChanges(now);
  // PR-L4 (aprovação 6371761655 do #102): fecha no registro dos pedidos o que a exclusão já resolveu e o registro não acompanhou
  const registro = await reconcileAccountRegistry(now).catch((e: unknown) => { failure ??= e; return null; });
  if (failure) throw failure;
  return { exclusoes, trocasDeEmail, registro };
}

if (isEntrypoint(process.argv[1], "privacy-deletions")) {
  run().then(async (r) => { console.log(JSON.stringify(r)); await db.$disconnect(); })
    .catch(async (e) => { console.error((e as Error)?.name ?? "erro"); await db.$disconnect(); process.exit(1); });
}
