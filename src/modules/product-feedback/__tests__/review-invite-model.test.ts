/** Regras PURAS do convite para avaliar (R-218): quem é elegível e quando — docs/03-funcionalidades/CONVITE_AVALIACAO_EMAIL.md §2. */
import { describe, expect, it } from "vitest";
import { inviteBlock, inviteDecision, inviteTiming, reviewByLinkProof, type InviteOrderFacts } from "../review-invite-model";

const DAY = 86_400_000;
const NOW = new Date("2026-11-20T12:00:00Z");
const ago = (d: number) => new Date(NOW.getTime() - d * DAY);
const SINCE = ago(60);
const base = (o: Partial<InviteOrderFacts> = {}): InviteOrderFacts => ({ status: "delivered", deliveredAt: ago(8), shippedAt: ago(12), shipments: [], afterSales: [], returnCases: [], refunds: [], ...o });

describe("convite — quando (decisão 1)", () => {
  it("entrega conhecida: 7 dias depois; 6 dias ainda não; 8 sim", () => {
    expect(inviteDecision(base({ deliveredAt: ago(6) }), NOW, SINCE)).toEqual({ ok: false, reason: "not_yet" });
    const d = inviteDecision(base({ deliveredAt: ago(8) }), NOW, SINCE);
    expect(d.ok).toBe(true);
    expect(inviteTiming(base({ deliveredAt: ago(8) }))).toMatchObject({ kind: "delivered" });
  });
  it("usa a MAIS ANTIGA entre a confirmação da equipe e os envios (fonte única da entrega)", () => {
    const t = inviteTiming(base({ deliveredAt: ago(2), shipments: [{ deliveredAt: ago(9), postedAt: ago(12) }] }));
    expect(t?.anchor.getTime()).toBe(ago(9).getTime());
  });
  it("retirada na loja = a hora da retirada (deliveredAt do pedido), 7 dias depois", () => {
    expect(inviteDecision(base({ deliveredAt: ago(3), shippedAt: ago(3) }), NOW, SINCE)).toEqual({ ok: false, reason: "not_yet" });
    expect(inviteDecision(base({ deliveredAt: ago(9), shippedAt: ago(9) }), NOW, SINCE).ok).toBe(true);
  });
  it("sem data de entrega: 10 dias depois do ENVIO (9 não, 11 sim); usa a postagem do envio se o pedido não tem shippedAt", () => {
    const f = (d: number) => base({ status: "shipped", deliveredAt: null, shippedAt: ago(d) });
    expect(inviteDecision(f(9), NOW, SINCE)).toEqual({ ok: false, reason: "not_yet" });
    const ok = inviteDecision(f(11), NOW, SINCE);
    expect(ok.ok && ok.timing.kind).toBe("shipped");
    const viaPost = base({ status: "shipped", deliveredAt: null, shippedAt: null, shipments: [{ deliveredAt: null, postedAt: ago(11) }] });
    expect(inviteDecision(viaPost, NOW, SINCE).ok).toBe(true);
  });
  it("sem NENHUMA data (nem entrega, nem envio): nunca", () => {
    expect(inviteDecision(base({ status: "shipped", deliveredAt: null, shippedAt: null }), NOW, SINCE)).toEqual({ ok: false, reason: "no_date" });
  });
  it("só até 30 dias depois do dia marcado; antes do interruptor ligado nunca (pedido antigo)", () => {
    expect(inviteDecision(base({ deliveredAt: ago(38) }), NOW, SINCE)).toEqual({ ok: false, reason: "too_late" });
    expect(inviteDecision(base({ deliveredAt: ago(8) }), NOW, ago(5))).toEqual({ ok: false, reason: "before_switch" });
    expect(inviteDecision(base({ deliveredAt: ago(8) }), NOW, null)).toEqual({ ok: false, reason: "before_switch" });          // sem `since` = lado seguro
    expect(inviteDecision(base({ deliveredAt: ago(8) }), NOW, ago(8.5)).ok).toBe(true);
  });
});

describe("convite — quem NUNCA recebe (decisão 1)", () => {
  it.each([
    ["não pago", { status: "awaiting_payment", deliveredAt: null, shippedAt: null }, "not_paid"],
    ["cancelado", { status: "cancelled" }, "cancelled"],
    ["estornado", { status: "refunded" }, "refunded"],
    ["pago mas ainda não enviado", { status: "paid", deliveredAt: null, shippedAt: null }, "not_shipped"],
    ["devolução em andamento", { afterSales: [{ type: "return", status: "approved" }] }, "in_return"],
    ["devolução pedida (aberta)", { afterSales: [{ type: "return", status: "open" }] }, "in_return"],
    ["cancelamento pedido", { afterSales: [{ type: "cancel", status: "under_review" }] }, "in_return"],
    ["devolução concluída", { afterSales: [{ type: "return", status: "completed" }] }, "in_return"],
    ["devolução operacional ativa", { returnCases: [{ status: "in_transit" }] }, "in_return"],
    ["devolução operacional resolvida", { returnCases: [{ status: "resolved" }] }, "in_return"],
    ["estorno em andamento", { refunds: [{ status: "processing" }] }, "refund_pending"],
    ["estorno com resultado desconhecido", { refunds: [{ status: "unknown" }] }, "refund_pending"],
    ["estorno concluído (parcial)", { refunds: [{ status: "succeeded" }] }, "refund_pending"],
  ] as const)("%s", (_n, over, reason) => {
    expect(inviteBlock(base(over as Partial<InviteOrderFacts>))).toBe(reason);
    expect(inviteDecision(base(over as Partial<InviteOrderFacts>), NOW, SINCE)).toEqual({ ok: false, reason });
  });
  it("pedido de devolução RECUSADA e estorno que falhou (nada devolvido) não impedem", () => {
    expect(inviteBlock(base({ afterSales: [{ type: "return", status: "rejected" }], refunds: [{ status: "failed" }], returnCases: [{ status: "cancelled" }] }))).toBeNull();
  });
});

describe("avaliar pelo link — a mesma elegibilidade, sem a espera de 7 dias", () => {
  it("entregue há 1 dia pode (o link só existe depois do convite); estornado/cancelado/em devolução/não pago não", () => {
    expect(reviewByLinkProof(base({ deliveredAt: ago(1) }), NOW)).toMatchObject({ ok: true });
    for (const over of [{ status: "cancelled" }, { status: "refunded" }, { status: "awaiting_payment", deliveredAt: null }, { afterSales: [{ type: "return", status: "open" }] }] as Partial<InviteOrderFacts>[])
      expect(reviewByLinkProof(base(over), NOW).ok).toBe(false);
  });
  it("sem data de entrega usa o envio + 10 dias como data estimada; sem nenhuma data não pode; mais de 365 dias não", () => {
    const p = reviewByLinkProof(base({ status: "shipped", deliveredAt: null, shippedAt: ago(12) }), NOW);
    expect(p.ok && p.deliveredAt.getTime()).toBe(ago(2).getTime());
    expect(reviewByLinkProof(base({ status: "shipped", deliveredAt: null, shippedAt: null }), NOW).ok).toBe(false);
    expect(reviewByLinkProof(base({ deliveredAt: ago(400) }), NOW).ok).toBe(false);
  });
});
