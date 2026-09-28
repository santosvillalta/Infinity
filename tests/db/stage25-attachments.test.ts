/**
 * Etapa 25 — fotos do cliente no pós-venda (banco `_test`, armazenamento privado de teste).
 * Dono, conteúdo verificado + metadados removidos, limite por solicitação, solicitação encerrada, IDOR, painel com RBAC,
 * DTO do cliente sem chave de armazenamento, rota com CSRF.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { db, truncateAll } from "./setup";
import { admin, customer, orderFor, setupStore } from "./helpers/stage25";
import { changeAfterSalesStatus, createAfterSalesRequest, resetAfterSalesLimiterForTests } from "@/modules/after-sales/after-sales.service";
import { addAfterSalesAttachments, readAttachment, resetAttachmentLimiterForTests } from "@/modules/after-sales/attachments.service";
import { getCustomerOrderDetail } from "@/modules/customers/customer-account.service";
import { setGatewayForTests } from "@/modules/payments/payments.service";
import { getPrivateFileStorage } from "@/modules/storage/storage.service";
import { POST } from "@/app/api/pos-venda/fotos/route";
import { roles } from "@config/roles";

const seg = (m: number, p: Buffer) => { const h = Buffer.alloc(4); h[0] = 0xff; h[1] = m; h.writeUInt16BE(p.length + 2, 2); return Buffer.concat([h, p]); };
const JPEG = Buffer.concat([Buffer.from([0xff, 0xd8]), seg(0xe0, Buffer.from("JFIF\0\x01\x01", "latin1")), seg(0xe1, Buffer.from("Exif\0\0GPS-23.55,-46.63", "latin1")),
  seg(0xda, Buffer.from([1, 2, 3])), Buffer.from([0x11, 0x22]), Buffer.from([0xff, 0xd9])]);
const A = { id: "", email: "ana.25a@exemplo.com" }; const B = { id: "", email: "bia.25a@exemplo.com" };

async function returnRequest() {
  const o = await orderFor(A.id, A.email, "delivered");
  const r = await createAfterSalesRequest(A.id, { orderNumber: o.orderNumber, type: "return", reason: "damaged" });
  return { ...o, requestId: r.id };
}

beforeAll(async () => { await truncateAll(); await setupStore(); A.id = await customer(A.email); B.id = await customer(B.email); }, 120_000);
beforeEach(() => { resetAttachmentLimiterForTests(A.id); resetAttachmentLimiterForTests(B.id); resetAfterSalesLimiterForTests(A.id); });
afterAll(async () => { setGatewayForTests(null); await truncateAll(); await db.$disconnect(); });

describe("25 — fotos do cliente", () => {
  it("grava no privado SEM metadados, chave do servidor; DTO do cliente não mostra a chave; painel lê com RBAC", async () => {
    const o = await returnRequest();
    const r = await addAfterSalesAttachments(A.id, o.requestId, [{ bytes: JPEG }]);
    expect(r).toEqual({ added: 1, total: 1 });
    const a = await db.afterSalesAttachment.findFirstOrThrow({ where: { afterSalesRequestId: o.requestId } });
    expect(a.storageKey).toMatch(new RegExp(`^after-sales/${o.requestId}/[0-9a-f-]{36}\\.jpg$`));
    const stored = await getPrivateFileStorage().get(a.storageKey);
    expect(stored!.toString("latin1")).not.toContain("GPS");                                      // EXIF removido
    const d = (await getCustomerOrderDetail(A.id, o.orderNumber))!;
    expect(JSON.stringify(d)).not.toMatch(/after-sales\/|storageKey/);
    expect(d.afterSalesRequests[0].photos).toHaveLength(1);
    expect((await readAttachment({ user: admin }, a.id))?.contentType).toBe("image/jpeg");
    const semPerm = { ...admin, permissions: [...roles.estoque] };
    await expect(readAttachment({ user: semPerm }, a.id)).rejects.toThrow();
  });
  it("IDOR: outra cliente não anexa nem lê", async () => {
    const o = await returnRequest();
    await expect(addAfterSalesAttachments(B.id, o.requestId, [{ bytes: JPEG }])).rejects.toThrow(/Solicitação/);
    await addAfterSalesAttachments(A.id, o.requestId, [{ bytes: JPEG }]);
    const a = await db.afterSalesAttachment.findFirstOrThrow({ where: { afterSalesRequestId: o.requestId } });
    expect(await readAttachment({ customerId: B.id }, a.id)).toBeNull();
    expect(await readAttachment({ customerId: A.id }, a.id)).not.toBeNull();
  });
  it("arquivo que não é imagem é recusado e NADA fica gravado; limite por solicitação; encerrada recusa", async () => {
    const o = await returnRequest();
    await expect(addAfterSalesAttachments(A.id, o.requestId, [{ bytes: Buffer.from("%PDF-1.4 não é foto") }])).rejects.toThrow(/imagem válida/);
    expect(await db.afterSalesAttachment.count({ where: { afterSalesRequestId: o.requestId } })).toBe(0);
    await addAfterSalesAttachments(A.id, o.requestId, Array.from({ length: 6 }, () => ({ bytes: JPEG })));
    await expect(addAfterSalesAttachments(A.id, o.requestId, [{ bytes: JPEG }])).rejects.toThrow(/até 6 fotos/);
    const o2 = await returnRequest();
    await changeAfterSalesStatus(admin, { id: o2.requestId, to: "rejected", version: 1 });
    await expect(addAfterSalesAttachments(A.id, o2.requestId, [{ bytes: JPEG }])).rejects.toThrow(/encerrada/);
    expect(await db.afterSalesAttachment.count({ where: { afterSalesRequestId: o2.requestId } })).toBe(0);
  });
  it("rota: outra origem é recusada antes de tudo (CSRF)", async () => {
    const res = await POST(new Request("http://localhost:3000/api/pos-venda/fotos", { method: "POST", headers: { origin: "http://site-malicioso.example", host: "localhost:3000" }, body: "x" }));
    expect(res.status).toBe(403);
  });
});
