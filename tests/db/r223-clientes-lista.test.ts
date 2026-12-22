/**
 * R-223 — Painel › Clientes, PR A (docs/05-seguranca/R-223_TELA_CLIENTES.md §6). Os 6 testes do PLANO, escritos ANTES do código, pelos
 * serviços reais e banco `_test`, com dados de EXEMPLO: Atendimento sem acesso; conta excluída não aparece; estornado e cancelado não
 * somam (e a soma bate com o Financeiro); ordenação estável entre páginas; documento sempre mascarado; histórico falhou → sem lista.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { db, truncateAll } from "./setup";
import { admin, atendimento, customer, estoque, leitor, orderFor, setupStore } from "./helpers/stage25";
import { cancelOrder, refundOrder } from "@/modules/orders/orders.service";
import { getKpis } from "@/modules/finance/finance.service";
import { ForbiddenError } from "@/modules/auth/rbac";
import { permissionForAdminPath } from "@config/admin-menu";
import { roles } from "@config/roles";
import { openCustomersPanel } from "@/modules/customers/customers-admin.service";

const err = async (p: Promise<unknown>) => p.then(() => null, (e: Error) => e);
const ids: Record<string, string> = {};
const DOC = "12345678909"; // CPF de exemplo (dígitos válidos, de ninguém)

beforeAll(async () => {
  await truncateAll(); await setupStore();
  ids.pago = await customer("pago@exemplo.test");
  ids.estornado = await customer("estornado@exemplo.test");
  ids.excluido = await customer("excluido@exemplo.test");
  ids.semPedido = await customer("sem_pedido@exemplo.test");
  for (let i = 0; i < 7; i++) ids[`igual${i}`] = await customer(`igual${i}@exemplo.test`);
  await db.customer.update({ where: { id: ids.pago }, data: { document: DOC, documentType: "cpf", name: "Marina Exemplo" } });
  await orderFor(ids.pago, "pago@exemplo.test", "paid");
  await orderFor(ids.pago, "pago@exemplo.test", "delivered", 2);
  // estornado: pago e depois estorno total confirmado; cancelado: nunca pago e cancelado; não pago: aguardando
  const e1 = await orderFor(ids.estornado, "estornado@exemplo.test", "paid");
  // estorno TOTAL pelo caminho real (gateway de teste do stage25): confirmado no razão, como o Financeiro o enxerga
  expect((await refundOrder(admin, e1.orderId, undefined, `r223-${e1.orderId}`)).status).toBe("succeeded");
  const c1 = await orderFor(ids.estornado, "estornado@exemplo.test", "awaiting_payment");
  await cancelOrder(admin, c1.orderId, "teste: cancelado antes de pagar");
  await orderFor(ids.estornado, "estornado@exemplo.test", "awaiting_payment");
  await orderFor(ids.excluido, "excluido@exemplo.test", "paid");
  await db.customer.update({ where: { id: ids.excluido }, data: { deletedAt: new Date(), email: "anonimo-1@exemplo.test" } });
  // mesmo `created_at` para 7 contas: a ordenação por cadastro precisa de desempate estável
  const mesma = new Date("2026-12-01T12:00:00Z");
  for (let i = 0; i < 7; i++) await db.customer.update({ where: { id: ids[`igual${i}`] }, data: { createdAt: mesma } });
}, 180_000);
afterAll(async () => { if (!process.env.R223_KEEP) await truncateAll(); await db.$disconnect(); });

describe("1. só a Administração (tela e servidor)", () => {
  it("Atendimento, Estoque e Financeiro recebem ForbiddenError e nada é gravado no histórico", async () => {
    const antes = await db.auditLog.count({ where: { action: "customers.list.viewed" } });
    for (const u of [atendimento, estoque, leitor]) expect(await err(openCustomersPanel(u, {}))).toBeInstanceOf(ForbiddenError);
    expect(await db.auditLog.count({ where: { action: "customers.list.viewed" } })).toBe(antes);
  });
  it("a rota exige a permissão própria, que só o papel admin tem (no código e no banco)", async () => {
    expect(permissionForAdminPath("/admin/clientes")).toBe("customers.overview");
    expect(roles.atendimento).not.toContain("customers.overview");
    const linhas = await db.$queryRaw<{ code: string }[]>`SELECT r.code FROM role_permissions rp JOIN roles r ON r.id = rp.role_id
      JOIN permissions p ON p.id = rp.permission_id WHERE p.code = 'customers.overview'`;
    expect(linhas.map((l) => l.code)).toEqual(["admin"]);
  });
});

describe("2. conta excluída não aparece", () => {
  it("nem na lista, nem na busca, nem nos números", async () => {
    const r = await openCustomersPanel(admin, { pageSize: 100 });
    expect(r.list.rows.map((x) => x.id)).not.toContain(ids.excluido);
    expect((await openCustomersPanel(admin, { q: "anonimo" })).list.total).toBe(0);
    expect(r.overview.accounts).toBe(r.list.total); // todos aqui têm conta; o excluído não conta
  });
});

describe("3. estornado, cancelado e não pago não somam", () => {
  it("o total pago por cliente vem da view do Financeiro e bate com o faturamento do canal site", async () => {
    const r = await openCustomersPanel(admin, { pageSize: 100 });
    const est = r.list.rows.find((x) => x.id === ids.estornado)!;
    expect(est.paidOrders).toBe(0);
    expect(est.paidCents).toBe(0);
    const pago = r.list.rows.find((x) => x.id === ids.pago)!;
    expect(pago.paidOrders).toBe(2);
    const fin = await getKpis(admin, { channel: "site" });
    // o excluído também comprou: a soma da lista (sem ele) + a dele = o Financeiro do canal site
    const doExcluido = await db.$queryRaw<{ s: bigint }[]>`SELECT COALESCE(SUM(l.revenue_cents),0)::bigint AS s FROM v_sale_lines_profit l
      JOIN orders o ON o.id = l.order_ref WHERE l.channel_code = 'site' AND o.customer_id = ${ids.excluido}::uuid`;
    const soma = r.list.rows.reduce((t, x) => t + x.paidCents, 0);
    expect(soma + Number(doExcluido[0]!.s)).toBe(Number(fin.revenueCents));
    expect(r.overview.paidCents).toBe(soma);
    expect(r.overview.paidOrders).toBe(2);
  });
  it("cliente excluído com pedido PAGO: o Financeiro conta a venda, a tela não (r256, B-1: 'clientes ativos')", async () => {
    const [ex] = await db.$queryRaw<{ s: bigint; n: bigint }[]>`SELECT COALESCE(SUM(l.revenue_cents),0)::bigint AS s, COUNT(DISTINCT l.order_ref)::bigint AS n
      FROM v_sale_lines_profit l JOIN orders o ON o.id = l.order_ref WHERE l.channel_code = 'site' AND o.customer_id = ${ids.excluido}::uuid`;
    expect(Number(ex!.n)).toBe(1);
    expect(Number(ex!.s)).toBeGreaterThan(0);                       // a venda existe e é paga
    const fin = await getKpis(admin, { channel: "site" });
    const { overview } = await openCustomersPanel(admin, {});
    expect(overview.paidCents).toBe(Number(fin.revenueCents) - Number(ex!.s));
    expect(overview.paidOrders).toBe(Number(fin.ordersCount) - 1);
    expect(overview.topStates.reduce((t, s) => t + s.paidCents, 0)).toBe(overview.paidCents); // nem no gráfico de estados
  });
});

describe("4. ordenação estável entre páginas", () => {
  it("com o mesmo cadastro, páginas de 3 não repetem nem perdem ninguém, nos dois sentidos", async () => {
    for (const dir of ["asc", "desc"] as const) {
      const vistos: string[] = [];
      const total = (await openCustomersPanel(admin, { sort: "createdAt", dir, pageSize: 3 })).list.total;
      for (let page = 1; page <= Math.ceil(total / 3); page++)
        vistos.push(...(await openCustomersPanel(admin, { sort: "createdAt", dir, pageSize: 3, page })).list.rows.map((x) => x.id));
      expect(vistos).toHaveLength(total);
      expect(new Set(vistos).size).toBe(total);
    }
  });
  it("ordenação, filtro e página forjados viram o padrão (lista fechada)", async () => {
    const r = await openCustomersPanel(admin, { sort: "email; DROP TABLE customers", dir: "x", page: "-5", compra: "qualquer" });
    expect(r.list.sort).toBe("createdAt");
    expect(r.list.page).toBe(1);
    expect(r.list.total).toBeGreaterThan(0);
  });
});

describe("5. documento sempre mascarado; sem IP nem cartão", () => {
  it("o CPF nunca sai inteiro do serviço", async () => {
    const r = await openCustomersPanel(admin, { pageSize: 100 });
    const json = JSON.stringify(r);
    expect(json).not.toContain(DOC);
    expect(r.list.rows.find((x) => x.id === ids.pago)!.document).toBe("•••••••8909");
    expect(json).not.toMatch(/"ip"|card|passwordHash|tokenHash/i);
  });
});

describe("6. histórico", () => {
  it("abrir a lista grava o registro SEM o texto buscado", async () => {
    await openCustomersPanel(admin, { q: "pago@exemplo.test", compra: "sim" });
    const a = await db.auditLog.findFirstOrThrow({ where: { action: "customers.list.viewed" }, orderBy: { createdAt: "desc" } });
    expect(a.actorId).toBe(admin.id);
    expect(JSON.stringify(a)).not.toContain("pago@exemplo.test");
    expect((a.after as { search: boolean }).search).toBe(true);
  });
  it("se o registro falhar, a lista NÃO é devolvida", async () => {
    const falha = async () => { throw new Error("histórico fora"); };
    const e = await err(openCustomersPanel(admin, {}, new Date(), { audit: falha }));
    expect(e?.message).toBe("histórico fora");
  });
  it("busca com curinga é texto: '_' não casa outra letra", async () => {
    const r = await openCustomersPanel(admin, { q: "sem_pedido" });
    expect(r.list.rows.map((x) => x.id)).toEqual([ids.semPedido]);
    expect((await openCustomersPanel(admin, { q: "sem%pedido" })).list.total).toBe(0);
  });
});
