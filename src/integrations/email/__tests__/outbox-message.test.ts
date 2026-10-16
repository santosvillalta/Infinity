/**
 * Caixa de saída de teste: `readOutboxMessage` só aceita o formato exato do id (`<epoch>-<8 hex>`) — nunca monta caminho de
 * arquivo com texto de fora — e a rota `/dev/caixa-de-saida/<id>` é 404 fora da caixa de saída (produção, ou sem EMAIL_TRANSPORT=outbox).
 */
import { rmSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { env } from "@config/env";
import { OUTBOX_DIR, OutboxEmailSender, readOutboxMessage } from "../outbox/outbox-sender";
import { GET } from "@/app/(storefront)/dev/caixa-de-saida/[id]/route";

describe("readOutboxMessage", () => {
  it("id fora do formato → null (sem tocar o disco): travessia de pasta, caminho, vazio, extensão", () => {
    for (const id of ["../../package", "..\\..\\package", "a/b", "1792107706164-c3aaa893.json", "1792107706164-C3AAA893", "1792107706164-c3aaa89", "", " ", "x-y", "1792107706164-c3aaa893/../x"])
      expect(readOutboxMessage(id), id).toBeNull();
  });
  it("id válido que não existe → null; id gravado pelo remetente → a mensagem (ida e volta)", async () => {
    expect(readOutboxMessage("1-00000000")).toBeNull();
    const r = await new OutboxEmailSender().send({ to: "ana@exemplo.com", subject: "Teste", text: "t", html: "<p>h</p>" });
    try {
      expect(readOutboxMessage(r.id!)).toMatchObject({ id: r.id, to: "ana@exemplo.com", subject: "Teste", html: "<p>h</p>" });
    } finally { rmSync(path.join(OUTBOX_DIR, `${r.id}.json`), { force: true }); }
  });
});

describe("rota /dev/caixa-de-saida/<id>", () => {
  it("fora da caixa de saída de teste (transporte do ambiente ≠ outbox) → 404, mesmo com id válido", async () => {
    expect(env.EMAIL_TRANSPORT).not.toBe("outbox");                         // o ambiente de teste do Vitest não usa a caixa de saída
    const res = await GET(new Request("http://localhost/dev/caixa-de-saida/1-00000000"), { params: Promise.resolve({ id: "1-00000000" }) });
    expect(res.status).toBe(404);
    expect(await res.text()).not.toMatch(/<html/i);
  });
});
