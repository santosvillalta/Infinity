/**
 * Arq 48 — fixture do E2E: liga/desliga o número de WhatsApp da loja NO BANCO DE TESTE só durante um spec.
 * Sem número não existe botão flutuante nem balão ("[CONFIGURAR_WHATSAPP]" é o padrão do seed), e o banco do E2E nasce assim; o spec
 * `balao-whatsapp-produto` precisa do botão, então liga o número (FICTÍCIO, sem DDI real) antes e restaura o valor anterior depois.
 * O E2E roda com 1 worker (playwright.config.ts): nenhum outro spec enxerga o botão enquanto o número está ligado.
 * Só bancos `_test` (guarda de produção). Uso: tsx scripts/e2e/whatsapp-number.ts set|restore
 * `set` imprime o valor anterior (JSON `{"anterior": ...}`) para o spec devolver; `restore <valor>` o regrava.
 */
import { db } from "@/lib/db";
import { assertNotProduction } from "@/lib/runtime-guard";

const KEY = "store.whatsapp_number";
const FICTICIO = "5511900000000";                       // mesmo número fictício dos testes unitários (bulk-buy-notice.test.ts)

async function main() {
  assertNotProduction("scripts/e2e/whatsapp-number.ts");
  const [acao, valor] = [process.argv[2], process.argv[3]];
  const atual = await db.setting.findUnique({ where: { key: KEY } });
  if (!atual) throw new Error(`Configuração ${KEY} não existe (o seed a cria)`);
  if (acao === "set") {
    await db.setting.update({ where: { key: KEY }, data: { value: FICTICIO } });
    console.log(JSON.stringify({ anterior: atual.value }));
  } else if (acao === "restore" && valor !== undefined) {
    await db.setting.update({ where: { key: KEY }, data: { value: valor } });
    console.log(JSON.stringify({ restaurado: valor }));
  } else throw new Error("uso: whatsapp-number.ts set | restore <valor>");
  await db.$disconnect();
}
main().catch((e) => { console.error((e as Error).message); process.exit(1); });
