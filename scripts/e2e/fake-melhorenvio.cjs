/**
 * SÓ PARA PRÉVIA LOCAL (fotos e conferência visual do preço do envio, R-237 P3): transportadora FALSA dentro do próprio servidor local.
 * Uso: `node --require ./scripts/e2e/fake-melhorenvio.cjs node_modules/next/dist/bin/next start -p <porta>`. Nenhuma chamada sai para o
 * Melhor Envio: os endereços dele são respondidos aqui, com preços inventados. Recusa rodar fora do banco `_test`.
 */
process.env.ME_CLIENT_SECRET = "chave-falsa-de-previa";
process.env.ME_SANDBOX = "false";
const real = globalThis.fetch;
const SERVICES = [
  { id: 1, name: "PAC", company: { name: "Transportadora Exemplo" }, price: "24.30", delivery_time: 7 },
  { id: 2, name: "Expresso", company: { name: "Transportadora Exemplo" }, price: "38.90", delivery_time: 3 },
  { id: 3, name: ".Package", company: { name: "Outra Exemplo" }, price: "19.80", delivery_time: 6 },
];
globalThis.fetch = async (url, init) => {
  if (!/^https:\/\/(sandbox\.)?melhorenvio\.com\.br\//.test(String(url))) return real(url, init);
  // fora do banco `_test` a consulta falha (nunca devolve preço inventado, nunca sai para o Melhor Envio)
  if (!/_test(\?|$)/.test(process.env.DATABASE_URL ?? "")) throw new Error("transportadora falsa: só com banco _test");
  return new Response(JSON.stringify(SERVICES), { status: 200, headers: { "Content-Type": "application/json" } });
};
