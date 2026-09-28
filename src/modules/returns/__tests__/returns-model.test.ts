/** Etapa 25 — regras puras: máquina de estados da devolução, totais por decisão, visão do cliente sem dado interno. */
import { describe, expect, it } from "vitest";
import { canReturnTransition } from "@config/returns";
import { itemTotals } from "../returns.service";
import { returnSteps, returnView } from "../return-view";

const d = (iso: string) => new Date(iso);

describe("25 — máquina de estados", () => {
  it("só transições previstas; recebida/resolvida não voltam; cancelar só antes de receber", () => {
    expect(canReturnTransition("authorized", "in_transit")).toBe(true);
    expect(canReturnTransition("authorized", "received")).toBe(true);
    expect(canReturnTransition("received", "resolved")).toBe(true);
    expect(canReturnTransition("received", "cancelled")).toBe(false);
    expect(canReturnTransition("resolved", "inspecting")).toBe(false);
    expect(canReturnTransition("cancelled", "authorized")).toBe(false);
    expect(canReturnTransition("inventado", "resolved")).toBe(false);
  });
});

describe("25 — totais por item (ledger)", () => {
  it("não recebido → sem decisão desconhecida; divergência; quarentena aberta; vendável = restock + liberado", () => {
    expect(itemTotals({ quantityExpected: 5, quantityReceived: null, decisions: [] })).toMatchObject({ received: null, undecided: null, missing: null, sellableReturned: 0 });
    const t = itemTotals({ quantityExpected: 5, quantityReceived: 4, decisions: [{ kind: "restock", quantity: 1 }, { kind: "quarantine", quantity: 2 }, { kind: "quarantine_release", quantity: 1 }, { kind: "damaged", quantity: 1 }] });
    expect(t).toMatchObject({ missing: 1, undecided: 0, quarantineOpen: 1, sellableReturned: 2, damaged: 1 });
  });
});

describe("25 — visão do cliente", () => {
  const base = { id: "r1", authorizedAt: d("2026-09-20T12:00:00Z"), receivedAt: null, resolvedAt: null, cancelledAt: null,
    items: [{ quantityExpected: 2, quantityReceived: null, orderItem: { nameSnapshot: "Pixel", packQtySnapshot: 100 } }], shipment: null };
  it("etapas só com fatos: autorizada feita, próxima atual, sem datas inventadas", () => {
    const s = returnSteps({ ...base, status: "authorized" });
    expect(s.map((x) => x.state)).toEqual(["done", "current", "todo", "todo"]);
    expect(s[1].at).toBeNull();
  });
  it("recebida: data real; cancelada: sem etapas; nada interno no DTO; estorno com falha não aparece", () => {
    const r = returnView({ ...base, status: "received", receivedAt: d("2026-09-22T12:00:00Z"),
      items: [{ quantityExpected: 2, quantityReceived: 1, orderItem: { nameSnapshot: "Pixel", packQtySnapshot: 100 } }] },
      { refunds: [{ status: "failed", amountCents: 100, createdAt: d("2026-09-23T00:00:00Z") }, { status: "succeeded", amountCents: 500, createdAt: d("2026-09-23T00:00:00Z") }] });
    expect(r.steps.find((x) => x.key === "received")).toMatchObject({ state: "done", at: d("2026-09-22T12:00:00Z") });
    expect(r.items[0]).toEqual({ name: "Pixel", expected: "2 pacotes", received: "1 pacote" });
    expect(r.refunds).toEqual([{ amountCents: 500, label: "Reembolso concluído", at: d("2026-09-23T00:00:00Z") }]);
    expect(JSON.stringify(r)).not.toMatch(/restock|quarantine|internal|decid|condition/);
    expect(returnView({ ...base, status: "cancelled" }).steps).toEqual([]);
  });
});
