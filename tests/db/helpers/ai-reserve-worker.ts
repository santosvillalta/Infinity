/**
 * Processo SEPARADO (outra "instância" da aplicação) que tenta reservar chamadas de IA no MESMO banco `_test`.
 * Uso (só testes): tsx tests/db/helpers/ai-reserve-worker.ts <userId> <tentativas> <limiteDiario>
 * Imprime na última linha um JSON { ok, denied, failed }.
 */
import { AI_GUARDRAILS } from "@config/ai";
import { reserveAiCall, AiBudgetExceeded } from "@/modules/ai/budget";
import { db } from "@/lib/db";

async function main() {
  const [userId, n, limit] = [process.argv[2], Number(process.argv[3]), Number(process.argv[4])];
  const name = /\/([A-Za-z0-9_]+)(\?.*)?$/.exec(process.env.DATABASE_URL ?? "")?.[1] ?? "";
  if (!name.endsWith("_test")) throw new Error("worker recusado: banco não é _test");
  AI_GUARDRAILS.maxCallsPerDay = limit; AI_GUARDRAILS.maxCallsPerUserPerDay = 1_000; AI_GUARDRAILS.maxCallsPerMonth = 100_000;
  const r = await Promise.allSettled(Array.from({ length: n }, (_, i) => reserveAiCall({ userId, feature: "chat_answer", requestRef: `w${process.pid}-${i}` })));
  const ok = r.filter((x) => x.status === "fulfilled").length;
  const denied = r.filter((x) => x.status === "rejected" && x.reason instanceof AiBudgetExceeded).length;
  console.log(JSON.stringify({ ok, denied, failed: n - ok - denied }));
  await db.$disconnect();
}
main().catch((e) => { console.error((e as Error).message); process.exit(1); });
