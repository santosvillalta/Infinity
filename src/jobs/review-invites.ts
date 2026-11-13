/** Job: convite para avaliar (PR 3, D-7; R-218) — um e-mail por pedido, 7 dias depois da entrega (10 depois do envio, sem data de entrega), com ou sem conta; só com as avaliações E o convite ligados, e só para entregas depois de ligar. `pnpm tsx src/jobs/review-invites.ts` */
import { db } from "@/lib/db";
import { sendReviewInvites } from "@/modules/product-feedback/review-invites.service";
import { isEntrypoint } from "./entrypoint";

export async function run() { return sendReviewInvites(new Date()); }

if (isEntrypoint(process.argv[1], "review-invites")) {
  run().then(async (r) => { console.log(`convites para avaliar: ${JSON.stringify(r)}`); await db.$disconnect(); })
    .catch(async (e) => { console.error(e); await db.$disconnect(); process.exit(1); });
}
