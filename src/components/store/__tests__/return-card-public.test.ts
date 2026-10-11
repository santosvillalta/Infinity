/**
 * Devolução na página PÚBLICA do pedido (R-87, conferência do delta do PR #38, B-2a): sem instruções configuradas, o texto não
 * aponta para um atendimento "logo abaixo" que não existe ali — leva ao Atendimento. Na conta, o texto continua o mesmo.
 * Renderização real (react-dom/server).
 */
import { describe, expect, it } from "vitest";
import * as React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { returnView } from "@/modules/returns/return-view";
const { createElement } = React;
(globalThis as unknown as { React: typeof React }).React = React;
const { ReturnCard } = await import("../account/returns-ui");

const r = returnView({ id: "r1", status: "authorized", authorizedAt: new Date("2026-10-11T12:00:00Z"), receivedAt: null, resolvedAt: null, cancelledAt: null,
  items: [{ quantityExpected: 1, quantityReceived: null, orderItem: { nameSnapshot: "Pixel", packQtySnapshot: 100 } }], shipment: null });

describe("ReturnCard — texto sem instruções de envio", () => {
  it("página pública: leva ao Atendimento (sem \"logo abaixo\")", () => {
    const html = renderToStaticMarkup(createElement(ReturnCard, { r, instructions: null, supportHref: "/institucional/contato" }));
    expect(html).toContain('href="/institucional/contato"');
    expect(html).toContain("no e-mail da compra");
    expect(html).not.toContain("logo abaixo");
  });
  it("conta: continua apontando para o atendimento logo abaixo (a conta tem o bloco de atendimento)", () => {
    const html = renderToStaticMarkup(createElement(ReturnCard, { r, instructions: null, orderNumber: "1001" }));
    expect(html).toContain("logo abaixo");
  });
});
