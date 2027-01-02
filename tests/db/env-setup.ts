import { config } from "dotenv";
config({ path: ".env.test" }); config({ path: ".env" });
// As suítes da R-37 exercitam a cobrança DIRETA, desligada por padrão (decisão do dono: só Checkout Pro). Ligada aqui para
// elas; o padrão desligado é provado em tests/db/payment-direct-off.test.ts com `setDirectChargeForTests(false)`.
process.env.PAYMENT_DIRECT_CHARGE_ENABLED ??= "true";
// Painel › Clientes: os testes leem os números do topo sempre na hora (o guardador de 60 s é só do servidor; provado em r223c-clientes-rapida)
process.env.CUSTOMERS_OVERVIEW_CACHE_MS ??= "0";
