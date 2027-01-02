/**
 * R-223 PR C — lista de Clientes rápida (docs/03-funcionalidades/LISTA_CLIENTES_RAPIDA.md). Escrito ANTES do código.
 * 1. Igualdade: a tela nova dá o MESMO resultado da consulta anterior (cópia congelada em helpers/customers-admin.antes.ts) em dezenas de
 *    combinações de busca, filtro, ordem, direção e página — com compra sem conta, cancelado, estornado (total e parcial), cliente apagado,
 *    "sumido" e empates. Dados de exemplo, pelos serviços reais.
 * 2. Defeito da cidade: conta com cadastro, sem endereço salvo, que recebeu compra feita SEM entrar (e-mail digitado por outra pessoa) não
 *    pode mostrar a cidade dessa outra pessoa (a ficha já ignorava; a lista não).
 * 3. Números do topo guardados: com o guardador ligado a segunda abertura não refaz a soma; desligado (padrão dos testes) vê tudo na hora.
 */
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { db, truncateAll } from "./setup";
import { admin, customer, orderFor, setupStore } from "./helpers/stage25";
import { cancelOrder, refundOrder } from "@/modules/orders/orders.service";
import { openCustomersPanel, type CustomersOverview } from "@/modules/customers/customers-admin.service";
import { createSwrCache } from "@/modules/customers/overview-cache";
import { openCustomersPanelAntes } from "./helpers/customers-admin.antes";

const audit = (async () => ({})) as never;
const AGORA = new Date("2027-02-15T12:00:00Z");
const ids: Record<string, string> = {};
const dias = (n: number) => new Date(AGORA.getTime() - n * 86_400_000);
const sql = (strings: TemplateStringsArray, ...v: unknown[]) => db.$executeRaw(strings, ...v);

async function conta(nome: string, email: string, extra: Record<string, unknown> = {}) {
  const id = await customer(email);
  await db.customer.update({ where: { id }, data: { name: nome, ...extra } });
  ids[nome] = id; return id;
}
async function visitante(nome: string, email: string) {
  const c = await db.customer.create({ data: { email, name: nome, isGuest: true } }); ids[nome] = c.id; return c.id;
}
async function endereco(customerId: string, city: string, state: string, padrao = true) {
  await sql`INSERT INTO addresses(id, customer_id, label, recipient, zip, street, number, district, city, state, is_default)
    VALUES (gen_random_uuid(), ${customerId}::uuid, 'Casa', 'Pessoa', '01001000', 'Rua Exemplo', '1', 'Centro', ${city}, ${state}, ${padrao})`;
}
async function sessao(customerId: string, visto: Date) {
  await sql`INSERT INTO customer_sessions(id, customer_id, token_hash, expires_at, last_seen_at)
    VALUES (gen_random_uuid(), ${customerId}::uuid, md5(random()::text) || md5(random()::text), now() + interval '9 day', ${visto})`;
}
async function pedidoEm(orderId: string, quando: Date, cidade: string, uf: string, semConta = false) {
  await sql`UPDATE orders SET placed_at = ${quando}, placed_without_account = ${semConta},
    shipping_address = jsonb_build_object('street', 'Rua Exemplo', 'number', '1', 'city', ${cidade}::text, 'state', ${uf}::text) WHERE id = ${orderId}::uuid`;
}

beforeAll(async () => {
  await truncateAll(); await setupStore();
  const nomes = ["Ana", "Bruno", "Carla", "Davi", "Elisa", "Fabio", "Gabi", "Hugo", "Iara", "Joao", "Kelly", "Lucas"];
  for (const [i, n] of nomes.entries()) await conta(`Cli ${n}`, `cli${i}@exemplo.test`);
  await conta("Cli Sem Confirmar", "semconf@exemplo.test", { emailVerifiedAt: null });
  await conta("Cli Empresa", "empresa@exemplo.test", { companyName: "Exemplo Ltda", document: "11222333000181", documentType: "cnpj" });
  await conta("Cli Apagado", "apagado@exemplo.test");
  await visitante("Vis Um", "vis1@exemplo.test"); await visitante("Vis Dois", "vis2@exemplo.test"); await visitante("Vis Sem Pedido", "vis3@exemplo.test");

  // pedidos pelo fluxo real; depois o banco é ajustado para criar sumido, empate e cidades variadas
  const o: Record<string, { orderId: string }> = {};
  o.ana1 = await orderFor(ids["Cli Ana"]!, "cli0@exemplo.test", "paid");
  o.ana2 = await orderFor(ids["Cli Ana"]!, "cli0@exemplo.test", "delivered", 2);
  o.bruno1 = await orderFor(ids["Cli Bruno"]!, "cli1@exemplo.test", "delivered");
  o.carla1 = await orderFor(ids["Cli Carla"]!, "cli2@exemplo.test", "paid", 3);
  o.davi1 = await orderFor(ids["Cli Davi"]!, "cli3@exemplo.test", "paid");
  o.davi2 = await orderFor(ids["Cli Davi"]!, "cli3@exemplo.test", "paid");
  o.elisa1 = await orderFor(ids["Cli Elisa"]!, "cli4@exemplo.test", "awaiting_payment");
  o.fabio1 = await orderFor(ids["Cli Fabio"]!, "cli5@exemplo.test", "paid");
  o.gabi1 = await orderFor(ids["Cli Gabi"]!, "cli6@exemplo.test", "paid", 2);
  o.hugo1 = await orderFor(ids["Cli Hugo"]!, "cli7@exemplo.test", "delivered");
  o.iara1 = await orderFor(ids["Cli Iara"]!, "cli8@exemplo.test", "paid");
  o.emp1 = await orderFor(ids["Cli Empresa"]!, "empresa@exemplo.test", "paid", 4);
  o.apg1 = await orderFor(ids["Cli Apagado"]!, "apagado@exemplo.test", "paid");
  o.v1 = await orderFor(ids["Vis Um"]!, "vis1@exemplo.test", "paid");
  o.v2 = await orderFor(ids["Vis Dois"]!, "vis2@exemplo.test", "awaiting_payment");
  o.sc1 = await orderFor(ids["Cli Sem Confirmar"]!, "semconf@exemplo.test", "paid");
  // estornado total e parcial, cancelado
  o.joao1 = await orderFor(ids["Cli Joao"]!, "cli9@exemplo.test", "paid");
  expect((await refundOrder(admin, o.joao1.orderId, undefined, `r223c-${o.joao1.orderId}`)).status).toBe("succeeded");
  o.kelly1 = await orderFor(ids["Cli Kelly"]!, "cli10@exemplo.test", "paid", 2);
  await refundOrder(admin, o.kelly1.orderId, 1000, `r223c-${o.kelly1.orderId}`);
  o.lucas1 = await orderFor(ids["Cli Lucas"]!, "cli11@exemplo.test", "awaiting_payment");
  await cancelOrder(admin, o.lucas1.orderId, "teste: cancelado antes de pagar");
  await db.customer.update({ where: { id: ids["Cli Apagado"]! }, data: { deletedAt: new Date(), email: "anonimo-r223c@exemplo.test" } });

  // pedidos de quem tem conta foram feitos logados; do visitante, sem entrar. Datas e cidades variadas; "sumido" (>90 dias) e empates
  await sql`UPDATE orders SET placed_without_account = false WHERE customer_id IN (SELECT id FROM customers WHERE NOT is_guest)`;
  const quando: [string, number, string, string][] = [
    ["ana1", 5, "São Paulo", "SP"], ["ana2", 20, "Campinas", "SP"], ["bruno1", 130, "Rio de Janeiro", "RJ"], ["carla1", 10, "Santos", "SP"],
    ["davi1", 10, "Santos", "SP"], ["davi2", 10, "Niterói", "RJ"], ["fabio1", 100, "Recife", "PE"], ["gabi1", 3, "Rio de Janeiro", "RJ"],
    ["hugo1", 8, "São Paulo", "SP"], ["iara1", 8, "São Paulo", "SP"], ["emp1", 40, "Campinas", "SP"], ["sc1", 15, "Santos", "SP"],
    ["v1", 12, "Curitiba", "PR"], ["kelly1", 9, "Recife", "PE"], ["joao1", 50, "São Paulo", "SP"],
  ];
  for (const [k, d, cidade, uf] of quando) await pedidoEm(o[k]!.orderId, dias(d), cidade, uf, k === "v1");
  // o checkout grava o endereço de entrega no cadastro; aqui a cidade da lista deve vir do PEDIDO, salvo os poucos endereços criados abaixo
  await sql`DELETE FROM addresses`;
  // empates de cadastro e de última sessão
  const mesma = dias(60);
  for (const n of ["Cli Ana", "Cli Bruno", "Cli Carla", "Cli Davi", "Cli Elisa"]) await db.customer.update({ where: { id: ids[n]! }, data: { createdAt: mesma } });
  await db.customer.update({ where: { id: ids["Cli Fabio"]! }, data: { createdAt: dias(5) } });
  await db.customer.update({ where: { id: ids["Cli Hugo"]! }, data: { createdAt: dias(20) } });
  for (const [n, c, u] of [["Cli Ana", "Campinas", "SP"], ["Cli Gabi", "Rio de Janeiro", "RJ"], ["Cli Hugo", "Santos", "SP"], ["Cli Kelly", "Recife", "PE"]] as const) await endereco(ids[n]!, c, u);
  await sessao(ids["Cli Ana"]!, dias(2)); await sessao(ids["Cli Bruno"]!, dias(2)); await sessao(ids["Cli Carla"]!, dias(40)); await sessao(ids["Cli Gabi"]!, dias(1));
  await sql`UPDATE orders SET coupon_code = 'EXEMPLO' WHERE id IN (${o.ana1!.orderId}::uuid, ${o.gabi1!.orderId}::uuid)`;
}, 300_000);
afterAll(async () => { await truncateAll(); await db.$disconnect(); });

const SORTS = ["name", "city", "situation", "createdAt", "lastSeen", "paidOrders", "paidCents", "lastPaid"] as const;
const FILTROS: Record<string, unknown>[] = [
  {}, { compra: "sim" }, { compra: "nunca" }, { compra: "recorrente" }, { compra: "sumido" }, { tipo: "sem" }, { tipo: "conta" },
  { conta: "entrou" }, { conta: "nunca" }, { conta: "confirmar" }, { pessoa: "pj" }, { pessoa: "pf" }, { uf: "SP" }, { uf: "RJ" }, { uf: "PE" },
  { cadastro: "7" }, { cadastro: "30" }, { cadastro: "90" }, { q: "cli" }, { q: "Exemplo" }, { q: "cli1" }, { q: "100%" }, { cupom: "1" }, { parceiro: "1" },
  { carrinho: "1" }, { atendimento: "1" }, { compra: "sim", uf: "SP", conta: "entrou" }, { tipo: "conta", compra: "nunca", pessoa: "pf" },
];

describe("1. igualdade com a versão anterior", () => {
  it("os números do topo são idênticos", async () => {
    const antes = (await openCustomersPanelAntes(admin, {}, AGORA, { audit })).overview;
    const depois = (await openCustomersPanel(admin, {}, AGORA, { audit })).overview;
    expect(depois).toEqual(antes);
    expect(antes.buyers).toBeGreaterThan(3); expect(antes.gone).toBeGreaterThan(0); expect(antes.topStates.length).toBeGreaterThan(1);
  });

  it("lista, total, ordem e páginas idênticos: cada filtro × cada ordem (direção alternada), mais as duas direções e a 2ª página sem filtro", async () => {
    const combos: Record<string, unknown>[] = [];
    FILTROS.forEach((filtro, i) => SORTS.forEach((sort, j) => combos.push({ ...filtro, sort, dir: (i + j) % 2 ? "desc" : "asc", page: 1, pageSize: 5 })));
    for (const sort of SORTS) for (const dir of ["asc", "desc"]) for (const page of [1, 2, 3]) combos.push({ sort, dir, page, pageSize: 5 });
    let vazias = 0;
    for (const f of combos) {
      const [a, d] = [await openCustomersPanelAntes(admin, f, AGORA, { audit }), await openCustomersPanel(admin, f, AGORA, { audit })];
      expect(d.list, JSON.stringify(f)).toEqual(a.list);
      expect(d.filters, JSON.stringify(f)).toEqual(a.filters);
      if (a.list.total === 0) vazias += 1;
    }
    expect(combos.length).toBeGreaterThan(250);
    expect(vazias).toBeLessThan(combos.length / 3);                                  // a maioria encontra alguém: a prova não é vazia
  }, 900_000);

  it("página além do fim: mesma resposta (sem linhas, total certo)", async () => {
    const f = { page: 50, pageSize: 5 };
    const [a, d] = [await openCustomersPanelAntes(admin, f, AGORA, { audit }), await openCustomersPanel(admin, f, AGORA, { audit })];
    expect(d.list).toEqual(a.list); expect(d.list.rows).toHaveLength(0); expect(d.list.total).toBeGreaterThan(5);
    const g = { page: 50, pageSize: 5, compra: "sim", sort: "paidCents" };
    expect((await openCustomersPanel(admin, g, AGORA, { audit })).list).toEqual((await openCustomersPanelAntes(admin, g, AGORA, { audit })).list);
  });

  it("visitante sem pedido, cliente apagado e cancelado não aparecem; compra sem conta do visitante aparece", async () => {
    const r = await openCustomersPanel(admin, { pageSize: 100 }, AGORA, { audit });
    const vistos = r.list.rows.map((x) => x.id);
    expect(vistos).not.toContain(ids["Vis Sem Pedido"]); expect(vistos).not.toContain(ids["Cli Apagado"]);
    expect(vistos).toContain(ids["Vis Um"]);
    expect(r.list.rows.find((x) => x.id === ids["Cli Lucas"])!.paidCents).toBe(0);
  });
});

describe("2. cidade de quem comprou sem entrar na conta", () => {
  it("conta com cadastro e sem endereço salvo NÃO herda a cidade de quem usou o e-mail dela sem entrar", async () => {
    const vitima = await conta("Cli Vitima", "vitima@exemplo.test");
    const dela = await orderFor(vitima, "vitima@exemplo.test", "paid");
    await sql`DELETE FROM addresses WHERE customer_id = ${vitima}::uuid`;              // conta sem endereço salvo
    await pedidoEm(dela.orderId, dias(30), "Curitiba", "PR", true);                      // pedido feito sem entrar, de outra pessoa
    const r = await openCustomersPanel(admin, { q: "vitima", pageSize: 100 }, AGORA, { audit });
    const linha = r.list.rows.find((x) => x.id === vitima)!;
    expect(linha.city).toBeNull(); expect(linha.uf).toBeNull();
    expect((await openCustomersPanel(admin, { uf: "PR", pageSize: 100 }, AGORA, { audit })).list.rows.map((x) => x.id)).not.toContain(vitima);
  });

  it("os outros casos seguem iguais: visitante usa a cidade do pedido; conta usa a do pedido feito logada; endereço salvo vale sempre", async () => {
    const r = await openCustomersPanel(admin, { pageSize: 100 }, AGORA, { audit });
    const por = (n: string) => r.list.rows.find((x) => x.id === ids[n])!;
    expect(por("Vis Um")).toMatchObject({ city: "Curitiba", uf: "PR" });
    expect(por("Cli Fabio")).toMatchObject({ city: "Recife", uf: "PE" });
    expect(por("Cli Ana")).toMatchObject({ city: "Campinas", uf: "SP" });                 // endereço salvo
    expect(por("Cli Elisa")).toMatchObject({ city: null, uf: null });                     // sem compra paga e sem endereço
  });
});

describe("3. números do topo guardados", () => {
  const pronto = (o: CustomersOverview) => o.paidOrders;
  it("com o guardador ligado, a segunda abertura não refaz a soma; com o pedido novo, só aparece depois do prazo", async () => {
    let t = 0; const cache = createSwrCache<CustomersOverview>({ ttlMs: 60_000, maxStaleMs: 600_000, clock: () => t });
    const a = await openCustomersPanel(admin, {}, undefined, { audit, overviewCache: cache });
    const antes = pronto(a.overview);
    await orderFor(ids["Cli Iara"]!, "cli8@exemplo.test", "paid");                       // venda nova
    t += 30_000;
    expect(pronto((await openCustomersPanel(admin, {}, undefined, { audit, overviewCache: cache })).overview)).toBe(antes);   // ainda o guardado
    expect((await openCustomersPanel(admin, {}, undefined, { audit, overviewCache: cache })).list.rows.length).toBeGreaterThan(0);  // a lista é sempre na hora
    t += 40_000;
    await openCustomersPanel(admin, {}, undefined, { audit, overviewCache: cache });      // passou do prazo: entrega o guardado e renova
    await vi.waitFor(async () => {
      expect(pronto((await openCustomersPanel(admin, {}, undefined, { audit, overviewCache: cache })).overview)).toBe(antes + 1);
    }, { timeout: 15_000, interval: 200 });
  }, 60_000);

  it("sem guardador (padrão dos testes) a venda nova aparece na hora, como sempre", async () => {
    const antes = pronto((await openCustomersPanel(admin, {})).overview);
    await orderFor(ids["Cli Iara"]!, "cli8@exemplo.test", "paid");
    expect(pronto((await openCustomersPanel(admin, {})).overview)).toBe(antes + 1);
  });

  it("o registro no histórico e a permissão vêm antes de qualquer leitura, com ou sem guardador", async () => {
    const cache = createSwrCache<CustomersOverview>({ ttlMs: 60_000, maxStaleMs: 600_000 });
    const falha = (async () => { throw new Error("histórico fora"); }) as never;
    await expect(openCustomersPanel(admin, {}, undefined, { audit: falha, overviewCache: cache })).rejects.toThrow("histórico fora");
    const semPermissao = { ...admin, permissions: [] };
    await expect(openCustomersPanel(semPermissao as never, {}, undefined, { audit, overviewCache: cache })).rejects.toThrow();
  });
});
