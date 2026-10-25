#!/usr/bin/env node
/**
 * V-62 — varredura das regras GENÉRICAS de esconder elemento da EasyList (a lista de AdBlock/uBlock/Adblock Plus) contra as
 * telas da loja e do painel. Repetir antes de abrir a loja ao público e depois de mudança grande de layout.
 * Uso (cópia LOCAL com os dados do E2E, nunca produção):
 *   1. curl -fsSL -o easylist.txt https://easylist.to/easylist/easylist.txt
 *      node scripts/dev/easylist-varredura.mjs seletores <saida.json> easylist.txt
 *        (sem o 3º argumento, tenta baixar sozinho) e grava só as regras "##seletor" sem domínio e sem sintaxe estendida
 *   2. copie <saida.json> para public/__easylist.json (NÃO versionar; apagar no fim), suba a loja local, entre no painel com o
 *      admin de TESTE e cole no Console do navegador o trecho impresso por:
 *        node scripts/dev/easylist-varredura.mjs navegador
 *      ele lê o HTML de cada tela (fetch, mesma sessão) e testa cada seletor com querySelectorAll; o resultado sai no Console.
 * Limites: só a EasyList (uBlock filters, AdGuard e EasyPrivacy ficam fora); só regras genéricas (as específicas de domínio não
 * valem para o nosso); só o HTML do servidor (conteúdo montado depois no navegador não entra). Na bateria final, testar também
 * com a extensão de verdade (AdBlock e uBlock Origin) no Chrome.
 */
import { readFile, writeFile } from "node:fs/promises";

const TELAS = ["/admin", "/admin/pedidos", "/admin/orcamentos", "/admin/promocoes", "/admin/promocoes/nova", "/admin/produtos",
  "/admin/precos", "/admin/estoque", "/admin/operacao", "/admin/atendimento", "/admin/pos-venda", "/admin/financeiro", "/admin/atencao",
  "/admin/analytics", "/admin/analytics/produtos", "/admin/insights", "/admin/busca", "/admin/categorias", "/admin/marcas",
  "/admin/custos", "/admin/canais", "/admin/frete", "/admin/importacao", "/admin/integracoes", "/admin/empresa", "/admin/politicas",
  "/admin/usuarios", "/admin/seguranca", "/admin/privacidade", "/admin/status", "/", "/carrinho", "/checkout", "/buscar?q=led",
  "/manutencao", "/orcamento", "/entrar", "/criar-conta", "/meus-pedidos", "/minha-conta", "/institucional/sobre",
  "/institucional/trocas", "/institucional/privacidade"];

const [modo, saida, local] = process.argv.slice(2);
if (modo === "seletores") {
  if (!saida) throw new Error("uso: easylist-varredura.mjs seletores <saida.json>");
  let texto;
  if (local) texto = await readFile(local, "utf8");
  else {
    const r = await fetch("https://easylist.to/easylist/easylist.txt").catch(() => null);
    if (!r?.ok) throw new Error("não consegui baixar a EasyList: baixe com curl e passe o arquivo como 3º argumento");
    texto = Buffer.from(await r.arrayBuffer()).toString("utf8");
  }
  const regras = texto.split(/\r?\n/).filter((l) => l.startsWith("##") && !l.startsWith("##+js")).map((l) => l.slice(2))
    .filter((s) => !/:-abp-|:has-text|:xpath|:matches-css|:style\(|:remove\(|:upward|:contains/.test(s));
  await writeFile(saida, JSON.stringify(regras));
  console.log(`${regras.length} seletores genéricos gravados em ${saida} (EasyList de ${new Date().toISOString().slice(0, 10)})`);
} else if (modo === "navegador") {
  // trecho para o Console: acrescente telas com id (pedido, orçamento, produto publicado) à mão, se quiser
  console.log(`(async () => { const sels = await (await fetch('/__easylist.json')).json(); const telas = ${JSON.stringify(TELAS)};
  const out = []; for (const u of telas) { const r = await fetch(u); const d = new DOMParser().parseFromString(await r.text(), 'text/html');
  const hits = []; for (const s of sels) { let n; try { n = d.querySelectorAll(s); } catch { continue; } if (n.length) hits.push(s + ' x' + n.length); }
  out.push(u + ' → ' + r.status + ' : ' + (hits.join(' | ') || 'nenhum')); } console.log(out.join('\\n')); })();`);
} else {
  console.log("uso: easylist-varredura.mjs seletores <saida.json> | navegador");
  process.exit(2);
}
