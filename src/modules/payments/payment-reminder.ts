/**
 * Lembrete de pagamento — parte PURA (sem banco): a decisão e o horário. Regras em docs/04-pagamentos/LEMBRETE_PAGAMENTO.md
 * §2; quem lê o banco e grava a marca é `payment-reminder.service.ts`. Qualquer dúvida = não envia.
 */
import { checkoutConfig } from "@config/checkout";
import type { ChargeInProgress, CheckoutSessionState } from "@config/checkout-pro";

export type ReminderSkip = "disabled" | "not_awaiting_payment" | "no_email" | "already_sent" | "no_active_reservation" | "outside_window"
  | "order_too_recent" | "charge_in_progress" | "checkout_pro_no_link" | "no_payment_method";

export type ReminderFacts = {
  enabled: boolean;
  orderStatus: string;
  placedAt: Date;
  /** Fim da reserva ATIVA mais próxima do pedido (o mesmo "Itens separados até" da página); `null` = nenhuma ativa. */
  reservationEndsAt: Date | null;
  /** R-89: cobrança viva ou retida (`chargeInProgress`). */
  chargeInProgress: ChargeInProgress | null;
  /** Sessão do Checkout Pro mais recente que não falhou; `deliverable` = a página entregaria o link agora. */
  session: { state: CheckoutSessionState; deliverable: boolean } | null;
  /** Algum meio de pagamento ligado (Checkout Pro oferecido ou cobrança direta pronta). */
  paymentOffered: boolean;
  alreadyClaimed: boolean;
  hasEmail: boolean;
  customerDeleted: boolean;
};

const MIN = 60_000;

/** Fim de reserva que cai na janela do lembrete em `now`: entre `now + minMinutesLeft` e `now + leadMinutes` (inclusive). */
export function reminderWindow(now: Date) {
  const c = checkoutConfig.paymentReminder;
  return { from: new Date(now.getTime() + c.minMinutesLeft * MIN), to: new Date(now.getTime() + c.leadMinutes * MIN) };
}

export function reminderDecision(f: ReminderFacts, now: Date): { send: true } | { send: false; reason: ReminderSkip } {
  const skip = (reason: ReminderSkip) => ({ send: false as const, reason });
  if (!f.enabled) return skip("disabled");
  if (f.orderStatus !== "awaiting_payment") return skip("not_awaiting_payment");
  if (!f.hasEmail || f.customerDeleted) return skip("no_email");
  if (f.alreadyClaimed) return skip("already_sent");
  if (!f.reservationEndsAt) return skip("no_active_reservation");
  const w = reminderWindow(now);
  if (f.reservationEndsAt < w.from || f.reservationEndsAt > w.to) return skip("outside_window");
  if (now.getTime() - f.placedAt.getTime() < checkoutConfig.paymentReminder.minOrderAgeMinutes * MIN) return skip("order_too_recent");
  if (f.chargeInProgress) return skip("charge_in_progress");
  if (f.session) {
    // aberta: só com o link que a página entregaria; encerrada com prova: libera nova sessão; o resto é desconhecido ou sem link
    if (f.session.state === "open") return f.session.deliverable ? { send: true } : skip("checkout_pro_no_link");
    if (f.session.state !== "closed_proven") return skip("checkout_pro_no_link");
  }
  return f.paymentOffered ? { send: true } : skip("no_payment_method");
}

/** "14:35" no horário de Brasília (o mesmo fuso da página do pedido). */
export function reminderTimeLabel(d: Date) {
  return d.toLocaleTimeString("pt-BR", { timeZone: "America/Sao_Paulo", hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
}
