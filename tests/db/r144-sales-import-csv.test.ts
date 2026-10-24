/**
 * R-144 (docs/03-funcionalidades/IMPORTAR_PRODUTOS_PLANILHA.md §13) — itens da importação de VENDAS do Mercado Livre:
 *  (1) "1.234" no CSV virava R$ 1,23 → agora a linha sai com erro (nunca outro valor gravado);
 *  (3) quebra de linha dentro de aspas quebrava a leitura;
 *  (4) dois "Aplicar" ao mesmo tempo: o 2º caía em erro de banco → agora espera a trava e responde "já foi aplicada";
 *  e: o "Desfazer" da importação de vendas não desfaz importação de OUTRO tipo (a de produtos tem desfazer próprio).
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { db, truncateAll } from "./setup";
import { runSeed } from "../../prisma/seed/seed";
import { roles } from "@config/roles";
import type { SessionUser } from "@/modules/auth/rbac";
import * as Imp from "@/modules/imports/imports.service";

const admin: SessionUser = { id: "00000000-0000-4000-8000-0000000001a4", email: "a@x", name: "a", roles: ["admin"], permissions: [...roles.admin] };

beforeAll(async () => {
  process.env.SEED_ADMIN_PASSWORD = "dev-only-change-me";
  await truncateAll(); await runSeed();
  await db.productAlias.updateMany({ where: { status: "pending_confirmation" }, data: { status: "resolved" } });
});
afterAll(async () => { await truncateAll(); await db.$disconnect(); });

const HEAD = "date;line;sku;qty;unitPrice;fee;shipping";

describe("R-144 — CSV da importação de vendas", () => {
  it("(1) preço \"1.234\" (ambíguo) vira linha com ERRO; \"1.234,00\" e \"197,50\" continuam valendo", async () => {
    const rows = Imp.parseSalesCsv(`${HEAD}\n2026-10-10;8100000000001;DH;1;1.234;35,55;0\n2026-10-10;8100000000002;DH;1;1.234,00;35,55;0\n2026-10-10;8100000000003;DH;1;197,50;35,55;-0,99`);
    const p = await Imp.previewMercadoLivreSales(admin, "r144.csv", rows);
    expect(p.issues[0]).toMatchObject({ status: "error", field: "unitPrice" });
    expect(rows[1].unitPrice).toBe(1234);
    expect(rows[2]).toMatchObject({ unitPrice: 197.5, shipping: -0.99 });
    expect(p.counts.errors).toBe(1);
  });

  it("autorrevisão (A2): separador `,` com \"12,50\" sem aspas é recusado — nunca preço 12 e tarifa 50", () => {
    expect(() => Imp.parseSalesCsv("date,line,sku,qty,unitPrice,fee,shipping\n2026-10-10,8100000000020,DH,1,12,50,3,0")).toThrow(/colunas/);
  });

  it("(3) quebra de linha dentro de aspas não parte a linha", () => {
    const rows = Imp.parseSalesCsv(`${HEAD}\n2026-10-10;8100000000004;"DH";1;"197,50";"35,55";"0"\n"2026-10-11";"8100000000005";"D\nH";1;10;1;0`);
    expect(rows).toHaveLength(2);
    expect(rows[1].sku).toBe("D\nH");
  });

  it("(4) dois \"Aplicar\" ao mesmo tempo: um aplica, o outro responde \"já foi aplicada\" (nunca erro de banco)", async () => {
    const rows = Imp.parseSalesCsv(`${HEAD}\n2026-10-12;8100000000010;DH;1;197,50;35,55;0`);
    const p = await Imp.previewMercadoLivreSales(admin, "duplo.csv", rows);
    const r = await Promise.allSettled([Imp.applyMercadoLivreSales(admin, p.importId), Imp.applyMercadoLivreSales(admin, p.importId)]);
    expect(r.filter((x) => x.status === "fulfilled")).toHaveLength(1);
    const falha = r.find((x) => x.status === "rejected") as PromiseRejectedResult;
    expect(String(falha.reason?.message)).toMatch(/já foi aplicada/);
    expect(await db.channelOrder.count({ where: { externalOrderId: "8100000000010" } })).toBe(1);
  });

  it("o desfazer e o relatório das vendas recusam importação de outro tipo; a lista das vendas mostra só vendas", async () => {
    const outra = await db.import.create({ data: { kind: "products_csv", fileName: "produtos.csv", status: "applied", createdById: admin.id } });
    await expect(Imp.rollbackImport(admin, outra.id)).rejects.toThrow(/outro tipo/);
    expect((await db.import.findUniqueOrThrow({ where: { id: outra.id } })).status).toBe("applied");
    expect((await Imp.listImports(admin)).some((i) => i.id === outra.id)).toBe(false);
    await expect(Imp.getImportReport(admin, outra.id)).rejects.toThrow(/não encontrad/i);
  });
});
