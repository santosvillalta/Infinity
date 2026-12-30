"use client";
import { cloneElement, useEffect, useId, useRef, useState, useTransition } from "react";
import Link from "next/link";
import { ArrowLeft, ArrowRight, Check, ChevronDown, Clock, CreditCard, Info, Loader2, Lock, Mail, Pencil, QrCode, Receipt, RotateCcw, Search, Store, Truck, UserRound, Zap } from "lucide-react";
import { WhatsAppIcon } from "@/components/store/whatsapp-icon";
import { isPickupExpressOptionId, pickupHoursLabel } from "@config/pickup-express";
import { afterSalesConfig } from "@config/after-sales";
import type { CartLine } from "@/modules/cart/cart.service";
import type { CheckoutReview } from "@/modules/checkout/checkout.service";
import { checkoutReviewAction, checkoutShippingAction, placeOrderAction, type CheckoutState, type ShippingOptionView } from "@/app/(storefront)/checkout/actions";
import { formatBRL } from "@/lib/money";
import { eachText, partnerLines } from "@/modules/partners/partner-price";
import { PartnerPriceTag } from "@/components/store/partner/partner-price-tag";
import { sendAnalytics } from "@/components/store/track-event";
import { ReturnNotice } from "@/components/store/product/return-notice";
import { CouponBox } from "@/components/store/coupon-box";
import { PartnerNote, SavingsBadge, discountRowLabel, type CouponLike } from "@/components/store/partner/partner-ui";
import type { CartCoupon, CartPartner } from "@/modules/cart/cart.service";
import { FiscalNotice } from "@/components/store/fiscal-notice";
import { businessDays, deliveryPromise, etaLabel, formatZipInput, shippingPriceLabel } from "@/components/store/product/purchase-model";
import { isPack, itemsLabel, offerText } from "@/components/store/cart/cart-model";
import { lookupZipAction } from "@/app/(storefront)/checkout/address-actions";
import { revealElement, revealFirstError } from "@/components/store/reveal";
import type { AddressCandidate } from "@/modules/address/ports/address-lookup-provider";
import { createLatest, mergeAutofill, type AutoFields } from "./address-model";
import { StreetAutocomplete } from "./street-autocomplete";
import { checkoutProStepText, initialPaymentChoice, paymentStepMode, submittedPaymentChoice } from "./payment-model";
import {
  CHECKOUT_STEPS, addressErrors, changedPriceOfferIds, contactErrors, emptyAddress, emptyContact, formatDocument, formatPhone,
  type Address, type CheckoutStep, type Contact, type PaymentChoice,
} from "@/modules/checkout/checkout-request";
import { brand } from "@config/brand-text";

type Initial = { lines: CartLine[]; subtotalCents: number; discountCents: number; coupon: CartCoupon | null; couponProblem: string | null; partner: CartPartner | null };
type Quote = { zip: string; options: ShippingOptionView[]; unavailableReason: string | null; unquotedAllowed: boolean; dispatchDays: number | null; pickupNotice: string | null };
type SavedAddress = Address & { id: string };
/** Conta logada (24B.2): só dados da própria conta para PREENCHER; nada disso define preço/frete. */
type Account = { name: string; email: string; phone: string; addresses: SavedAddress[] } | null;
/** `checkoutPro`: Checkout Pro OFERECIDO (servidor decide) — a etapa de pagamento só informa (A-2). */
type Props = { initial: Initial; initialZip: string; gatewayReady: boolean; checkoutPro?: { maxInstallments: number } | null; whatsappUrl: string | null; reservationMinutes: number; account?: Account };

const POLICIES = [
  { href: "/institucional/trocas", label: "Trocas e devoluções" }, { href: "/institucional/envio", label: "Envio" },
  { href: "/institucional/privacidade", label: "Privacidade" }, { href: "/institucional/termos", label: "Termos de uso" },
];
const PAYMENT_OPTIONS: { code: PaymentChoice; label: string; hint: string; Icon: typeof QrCode }[] = [
  { code: "pix", label: "PIX", hint: "O código PIX é gerado depois de finalizar. A confirmação é automática.", Icon: QrCode },
  { code: "boleto", label: "Boleto", hint: "O boleto é gerado depois de finalizar o pedido.", Icon: Receipt },
];
const field = "mt-1.5 h-12 w-full scroll-mt-32 scroll-mb-28 rounded-xl border border-st-line bg-st-surface px-3.5 text-[0.95rem] outline-none transition-colors placeholder:text-st-muted focus:border-st-ink aria-[invalid=true]:border-amber-600";

/**
 * Fluxo do checkout. Estado seguro fica na memória da página (voltar etapa, erro de frete ou de pagamento não
 * apagam nada); dados de cartão nunca passam por aqui. Todo valor exibido veio do servidor; a finalização manda
 * só identificação, endereço, id da opção de entrega e o que foi revisado (`expected`) para o servidor RECUSAR divergência.
 */
export function CheckoutFlow({ initial, initialZip, gatewayReady, checkoutPro = null, whatsappUrl, reservationMinutes, account = null }: Props) {
  const payMode = paymentStepMode({ checkoutPro: !!checkoutPro, gatewayReady });
  const [step, setStep] = useState<CheckoutStep>(1);
  const [visited, setVisited] = useState<CheckoutStep>(1);
  const [contact, setContact] = useState<Contact>(account ? { ...emptyContact, name: account.name, email: account.email, phone: formatPhone(account.phone) } : emptyContact);
  const [address, setAddress] = useState<Address>({ ...emptyAddress, zip: formatZipInput(initialZip) });
  const [touched, setTouched] = useState<{ 1: boolean; 2: boolean }>({ 1: false, 2: false });
  const [quote, setQuote] = useState<Quote | null>(null);
  const [quoteMsg, setQuoteMsg] = useState<string | null>(null);
  const [optionId, setOptionId] = useState<string | null>(null);
  const [pickupAck, setPickupAck] = useState(false);   // retirada expressa: "Entendi" (plano §2.3); o servidor exige de novo
  const [payment, setPayment] = useState<PaymentChoice | null>(initialPaymentChoice(payMode));
  const [notes, setNotes] = useState("");
  const [review, setReview] = useState<CheckoutReview | null>(null);
  const [changed, setChanged] = useState<string[]>([]);
  const [banner, setBanner] = useState<{ text: string; issues?: string[]; cart?: boolean } | null>(null);
  const [idempotencyKey] = useState(() => crypto.randomUUID());
  const [quoting, startQuote] = useTransition();
  const [reviewing, startReview] = useTransition();
  const [submitting, startSubmit] = useTransition();
  // Arq 49: caixas do cupom com envio pendente (o resumo e os Valores podem ter uma cada) — o "Finalizar" espera o servidor responder
  const [couponBusy, setCouponBusy] = useState(0);
  const sending = useRef(false);
  const seenLines = useRef(initial.lines.map((l) => ({ offerId: l.offerId, unitPriceCents: l.unitPriceCents })));
  const calculated = useRef(new Set<string>());
  const [zipLookup, setZipLookup] = useState<{ busy: boolean; text: string; tone: "info" | "warn" }>({ busy: false, text: "", tone: "info" });
  const zipSeq = useRef(createLatest());
  const lastAuto = useRef<AutoFields | null>(null);
  const addressRef = useRef(address); addressRef.current = address;   // valor mais recente para a mescla assíncrona
  const headRef = useRef<HTMLHeadingElement>(null);
  const bannerRef = useRef<HTMLDivElement>(null);
  // Arq 45 (UX_FRETE_CHECKOUT_CONTA.md): rolar até as opções de frete ou até o 1º campo com problema (só comportamento de tela)
  const optionsRef = useRef<HTMLFieldSetElement>(null);
  const stepsRef = useRef<HTMLOListElement>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  const [zipTouched, setZipTouched] = useState(false);   // o CEP vazio/curto, ao clicar em "Calcular frete", mostra só o erro do CEP (não os dos outros campos)
  const [revealReq, setRevealReq] = useState<{ n: number; kind: "errors" | "options" } | null>(null);
  const ask = (kind: "errors" | "options") => setRevealReq((r) => ({ n: (r?.n ?? 0) + 1, kind }));
  // roda DEPOIS de renderizado: o erro (aria-invalid) e a lista de opções já estão na tela
  // r243 B3: as opções só são reveladas quando o "Calculando…" acabou (a lista já ocupa o espaço final) e alinhadas pelo TOPO, para as últimas
  // opções não ficarem abaixo da tela; cada pedido de rolagem roda uma vez (`doneReveal`), mesmo que `quoting` mude depois.
  const doneReveal = useRef(0);
  useEffect(() => {
    if (!revealReq || doneReveal.current === revealReq.n) return;
    if (revealReq.kind === "options" && quoting) return;
    doneReveal.current = revealReq.n;
    if (revealReq.kind === "errors") { if (!revealFirstError(rootRef.current)) revealElement(optionsRef.current); } else revealElement(optionsRef.current, { block: "start" });
  }, [revealReq, quoting]);
  const ids = { steps: useId(), sum: useId() };

  const cErr = contactErrors(contact); const aErr = addressErrors(address);
  const zipDigits = address.zip.replace(/\D/g, "");
  const quoteFresh = quote && quote.zip === zipDigits;
  const selected = quoteFresh ? quote.options.find((o) => o.id === optionId) ?? null : null;

  const go = (n: CheckoutStep) => { setStep(n); setVisited((v) => (n > v ? n : v)); setBanner(null); };
  const mounted = useRef(false);
  // troca de etapa: mostra as etapas no topo e foca o título SEM nova rolagem (nada de foco rolando para baixo do cabeçalho fixo); não rouba o foco ao abrir a página
  useEffect(() => { if (mounted.current) { revealElement(stepsRef.current, { block: "start", focus: false }); headRef.current?.focus({ preventScroll: true }); } mounted.current = true; }, [step]);
  useEffect(() => { if (banner) revealElement(bannerRef.current, { block: "start" }); }, [banner]);

  // ---------------------------------------------------------------- servidor
  const applyReview = (r: CheckoutReview) => {
    const moved = changedPriceOfferIds(seenLines.current, r.lines);
    seenLines.current = r.lines.map((l) => ({ offerId: l.offerId, unitPriceCents: l.unitPriceCents }));
    if (moved.length) setChanged((c) => [...new Set([...c, ...moved])]);
    setReview(r);
  };
  // só a resposta do ÚLTIMO pedido de revisão vale (Arq 49: a revisão pedida antes de aplicar o cupom pode chegar depois da nova)
  const reviewSeq = useRef(0);
  const fetchReview = (zip: string, option: string | null, then?: () => void) => startReview(async () => {
    const my = ++reviewSeq.current;
    const r = await checkoutReviewAction(zip, option);
    if (my !== reviewSeq.current) return;
    if (r.ok) { applyReview(r.review); then?.(); return; }
    setReview(null);
    if (r.step === 2) { setStep(2); setQuote(null); setOptionId(null); }
    setBanner({ text: r.message, issues: r.issues, cart: r.field === "cart" });
  });
  const calculate = (zipRaw = address.zip, reveal = false) => {
    const zip = zipRaw.replace(/\D/g, "");
    if (zip.length !== 8) { setQuoteMsg("Informe um CEP com 8 dígitos."); return; }
    setQuoteMsg(null);
    startQuote(async () => {
      const r = await checkoutShippingAction(zip);
      if (!r.ok) { setQuote(null); setQuoteMsg(r.message); if (reveal) ask("options"); return; }   // o formulário continua preenchido
      setQuote({ zip: r.zip, options: r.options, unavailableReason: r.unavailableReason, unquotedAllowed: r.unquotedAllowed, dispatchDays: r.dispatchDays, pickupNotice: r.pickupNotice });
      const keep = r.options.find((o) => o.id === optionId)?.id ?? (r.options.length === 1 ? r.options[0].id : null);
      setOptionId(keep); setReview(null);
      if (keep) fetchReview(r.zip, keep);
      if (reveal) ask("options");   // só o clique em "Calcular frete" leva até as opções; digitar o CEP calcula sem rolar
      if (!calculated.current.has(r.zip)) { calculated.current.add(r.zip); sendAnalytics({ type: "shipping_calculated", optionsCount: r.options.length }); }
    });
  };
  // clique em "Calcular frete": CEP faltando/curto leva ao campo do CEP, com a mensagem ao lado; senão calcula e leva até as opções
  const onCalculateClick = () => {
    if (zipDigits.length !== 8) { setZipTouched(true); setQuoteMsg(null); ask("errors"); return; }
    calculate(address.zip, true);
  };
  const chooseOption = (id: string) => {
    setOptionId(id); setReview(null);
    sendAnalytics({ type: "shipping_option_selected", shippingOption: id });
    fetchReview(zipDigits, id);
  };
  // CEP → endereço (conveniência): só a resposta do CEP ATUAL vale; campos editados pelo cliente não são sobrescritos
  const lookupZip = (zip: string) => {
    const my = zipSeq.current.next();
    setZipLookup({ busy: true, text: "", tone: "info" });
    void (async () => {
      let r: Awaited<ReturnType<typeof lookupZipAction>>;
      try { r = await lookupZipAction(zip); } catch { r = { status: "unavailable" }; }
      if (!zipSeq.current.isLatest(my)) return;
      if (r.status === "found") {
        const a = r.address;
        const m = mergeAutofill(addressRef.current, lastAuto.current, a); lastAuto.current = m.auto; const filled = m.filled;
        setAddress(m.next);
        setZipLookup({ busy: false, tone: "info", text: !a.street
          ? "CEP geral da cidade: informe a rua e o bairro."
          : filled.length ? "Endereço preenchido pelo CEP. Confira e informe o número." : "Encontramos o CEP; mantivemos o que você já tinha digitado." });
      } else if (r.status === "not_found") setZipLookup({ busy: false, tone: "warn", text: "Não encontramos este CEP. Confira os números ou preencha o endereço manualmente." });
      else setZipLookup({ busy: false, tone: "warn", text: "Não conseguimos preencher o endereço automaticamente. Você pode continuar preenchendo manualmente." });
    })();
  };
  // CEP completo → calcula uma vez (sem recalcular a cada tecla); mudar o CEP invalida opções e revisão
  const onZip = (v: string) => {
    const next = formatZipInput(v); setAddress((a) => ({ ...a, zip: next }));
    const d = next.replace(/\D/g, "");
    if (d.length === 8 && d !== quote?.zip) { calculate(d); lookupZip(d); }
    if (d.length < 8) { setReview(null); setQuoteMsg(null); zipSeq.current.cancel(); setZipLookup({ busy: false, text: "", tone: "info" }); }
  };
  // endereço salvo escolhido: preenche tudo (continua editável) e recalcula o frete no servidor
  const applySaved = (a: SavedAddress) => {
    zipSeq.current.cancel(); lastAuto.current = null;
    const zip = formatZipInput(a.zip);
    setAddress({ zip, street: a.street, number: a.number, complement: a.complement, district: a.district, city: a.city, state: a.state, recipient: a.recipient === contact.name ? "" : a.recipient });
    setZipLookup({ busy: false, tone: "info", text: "Endereço salvo aplicado. Confira antes de continuar." });
    if (a.zip !== quote?.zip) calculate(a.zip);
  };
  // sugestão escolhida pelo cliente: preenche rua/bairro/cidade/UF/CEP (nunca número/complemento) e recalcula o frete no servidor
  const pickSuggestion = (c: AddressCandidate) => {
    zipSeq.current.cancel();
    const zip = formatZipInput(c.zip);
    lastAuto.current = { street: c.street, district: c.district, city: c.city, state: c.state };
    setAddress((a) => ({ ...a, street: c.street, district: c.district || a.district, city: c.city, state: c.state, zip }));
    setZipLookup({ busy: false, tone: "info", text: "Endereço preenchido pela sugestão. Confira e informe o número." });
    if (c.zip !== quote?.zip) calculate(c.zip);
  };
  useEffect(() => { if (initialZip && initialZip.replace(/\D/g, "").length === 8) { calculate(initialZip); lookupZip(initialZip.replace(/\D/g, "")); } /* uma vez, CEP vindo do link */ // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // ---------------------------------------------------------------- etapas
  const next1 = () => { setTouched((t) => ({ ...t, 1: true })); if (Object.keys(cErr).length) { ask("errors"); return; } go(2); };
  const canLeave2 = quoteFresh && (selected || (quote.options.length === 0 && quote.unquotedAllowed));
  const next2 = () => {
    setTouched((t) => ({ ...t, 2: true }));
    if (Object.keys(aErr).length) { ask("errors"); return; }
    const warn = (m: string) => { setQuoteMsg(m); ask("options"); };   // aviso da entrega: leva até a área "Forma de entrega", onde ele aparece
    if (!quoteFresh) { warn(quoting ? "Aguarde o cálculo do frete." : "Calcule o frete para este CEP."); return; }
    if (!canLeave2) { warn(quote.options.length ? "Escolha uma forma de entrega." : "Sem forma de entrega para este CEP — fale conosco para concluir a compra."); return; }
    if (isPickupExpressOptionId(optionId) && !pickupAck) { warn("Marque \"Entendi como funciona a retirada por aplicativo\" para continuar."); return; }
    setQuoteMsg(null);
    go(3);
  };
  const next3 = () => { go(4); fetchReview(zipDigits, optionId); };

  // Arq 49 (CUPOM_NO_CHECKOUT.md): cupom aplicado/removido no servidor → a revisão da tela ficou velha: sai da tela (o "Finalizar" desliga) e é
  // pedida de novo com o CEP e a entrega já escolhidos; sem revisão ainda, o resumo usa o que a página recebe de novo do servidor
  const onCouponChanged = () => {
    const refetch = review || step === 4;
    setReview(null);
    if (refetch) fetchReview(zipDigits, optionId);
  };
  const onCouponBusy = (b: boolean) => setCouponBusy((n) => Math.max(0, n + (b ? 1 : -1)));

  const finalize = () => {
    if (!review || review.totalCents == null || sending.current || couponBusy > 0) return;
    sending.current = true;
    const expected = { totalCents: review.totalCents, shippingCents: review.shipping?.priceCents ?? 0,
      lines: review.lines.map((l) => ({ offerId: l.offerId, quantity: l.quantity, unitPriceCents: l.unitPriceCents ?? 0 })),
      couponCode: review.coupon?.code ?? null,   // R-231: o cupom que a caixa mostrava (só para reconhecer o envio repetido)
      ...(review.partner ? { partnerDiscount: review.partner.applied } : {}) };   // só com parceiro: qual desconto a tela mostrou
    startSubmit(async () => {
      let r: CheckoutState | undefined;
      try { r = await placeOrderAction({ contact, address, shippingOptionId: optionId, ...(isPickupExpressOptionId(optionId) ? { pickupTermsAccepted: pickupAck } : {}), paymentMethod: submittedPaymentChoice(payMode, payment), notes, idempotencyKey, expected }); }
      catch (e) { if (isRedirect(e)) throw e; r = { error: "Não foi possível concluir o pedido agora. Tente novamente — o pedido não será duplicado.", step: 4 }; }
      finally { sending.current = false; }
      if (!r) return;   // redirecionado para a página do pedido
      if (r.changedOfferIds?.length) setChanged((c) => [...new Set([...c, ...r!.changedOfferIds!])]);
      if (r.changed === "shipping") { setOptionId(null); setReview(null); setStep(2); calculate(); }
      else if (r.step && r.step !== 4) setStep(r.step);
      else if (r.changed === "price") fetchReview(zipDigits, optionId);
      if (r.step === 1 || r.step === 2) setTouched({ 1: true, 2: true });
      setBanner({ text: r.error ?? "Confira os dados.", issues: r.issues, cart: r.changed === "cart" });
    });
  };

  // ---------------------------------------------------------------- resumo (desktop fixo, celular recolhível)
  const lines = review?.lines ?? initial.lines;
  const subtotal = review?.subtotalCents ?? initial.subtotalCents;
  const discount = review?.discountCents ?? initial.discountCents;
  // a revisão mais recente manda; sem ela, o que a página recebeu do servidor (nunca as duas misturadas)
  const couponNow: CouponLike = review ? review.coupon : initial.coupon;
  const coupon = couponNow?.code ?? null;                     // só o cupom DIGITADO vai à caixa (Arq 51: o do parceiro não tem "Remover")
  const couponProblem = review ? review.couponProblem : initial.couponProblem;
  const partner = review ? review.partner : initial.partner;
  const discountLabel = discountRowLabel(couponNow);
  // Arq 49 (LINK_PARCEIRO.md §17): o desconto que o servidor deu, repartido pelas linhas (a soma é o total dos produtos)
  const deals = partnerLines(lines.map((l) => l.lineTotalCents), { partnerDiscount: !!couponNow?.partner && !!partner?.positions.checkout, discountCents: discount });
  const linePrice = (l: CartLine, i: number) => { const d = deals[i]; return d ? <PartnerPriceTag price={d} size="line" /> : l.unitPriceCents != null ? formatBRL(l.unitPriceCents * l.quantity) : "—"; };
  const partnerSavings = couponNow?.partner && partner?.positions.checkout ? discount : 0;
  const couponBox = (<CouponBox applied={coupon} problem={couponProblem} onChanged={onCouponChanged} onBusyChange={onCouponBusy} disabled={submitting} />);
  const summary = (<div className="text-sm">
    <ul className="grid gap-3">{lines.map((l, i) => (<li key={l.offerId} className="flex justify-between gap-3">
      <span className="min-w-0"><span className="block font-medium leading-snug">{l.productName}</span>
        <span className="block text-xs text-st-muted">{offerText(l)}</span>
        {changed.includes(l.offerId) && <span className="mt-0.5 block text-xs font-medium text-amber-700 dark:text-amber-300">O preço deste item foi atualizado.</span>}</span>
      <span className="shrink-0 text-right tabular-nums">{linePrice(l, i)}</span></li>))}</ul>
    <div className="mt-4 border-t border-st-line pt-3">{couponBox}</div>
    <Values subtotal={subtotal} discount={discount} discountLabel={discountLabel} shipping={review?.shipping ?? (selected ? { ...selected } : null)} total={review?.totalCents ?? null} loading={reviewing} />
    <SavingsBadge cents={partnerSavings} className="mt-3" />
    {partner?.positions.checkout && <PartnerNote partner={partner} where="checkout" savingsCents={couponNow?.partner ? discount : 0} className="mt-3" />}
  </div>);
  const totalText = review?.totalCents != null ? formatBRL(review.totalCents) : formatBRL(subtotal - discount);

  return (<div className="grid grid-cols-[minmax(0,1fr)] gap-8 lg:grid-cols-[minmax(0,1fr)_22rem] lg:gap-10">
    <div ref={rootRef} className="min-w-0">
      {/* celular: resumo compacto no topo, total sempre à vista */}
      <details className="group mb-6 rounded-2xl border border-st-line bg-st-surface lg:hidden">
        <summary className="flex min-h-14 cursor-pointer list-none items-center justify-between gap-3 px-4 [&::-webkit-details-marker]:hidden">
          <span className="text-sm"><span className="font-medium">Resumo do pedido</span> <span className="text-st-muted">· {itemsLabel(lines.length)}</span></span>
          <span className="flex items-center gap-2"><span className="text-xs text-st-muted">{review?.totalCents != null ? "Total" : "Subtotal"}</span>
            <span className="font-semibold tabular-nums" aria-live="polite">{totalText}</span><ChevronDown className="h-4 w-4 transition-transform group-open:rotate-180" aria-hidden /></span>
        </summary>
        <div className="border-t border-st-line px-4 py-4">{summary}</div>
      </details>

      <ol ref={stepsRef} aria-label="Etapas do checkout" id={ids.steps} className="mb-7 grid scroll-mt-28 grid-cols-4 gap-2">
        {CHECKOUT_STEPS.map((s) => { const cur = s.n === step; const reach = s.n <= visited && !cur;
          return (<li key={s.n}><button type="button" disabled={!reach || submitting} onClick={() => reach && go(s.n)} aria-current={cur ? "step" : undefined}
            className={`flex min-h-11 w-full flex-col items-start gap-1 border-t-[3px] pt-2 text-left text-xs transition-colors sm:text-sm ${cur ? "border-st-ink font-semibold" : s.n < visited || reach ? "border-[var(--st-g-ui)] text-st-ink" : "border-st-line text-st-muted"} ${reach ? "cursor-pointer hover:text-st-ink" : ""}`}>
            <span className="tabular-nums text-st-muted">{s.n}</span><span className="leading-tight">{s.label}{s.n < visited && !cur && <Check className="ml-1 inline h-3.5 w-3.5" aria-label="(concluída)" />}</span></button></li>); })}
      </ol>

      {banner && <div ref={bannerRef} tabIndex={-1} role="alert" className="mb-6 scroll-mt-32 rounded-xl bg-amber-50 px-4 py-3 text-sm text-amber-900 dark:bg-amber-950 dark:text-amber-200">
        <p className="font-medium">{banner.text}</p>
        {banner.issues && banner.issues.length > 0 && <ul className="mt-1 list-disc pl-5">{banner.issues.map((i) => <li key={i}>{i}</li>)}</ul>}
        {banner.cart && <Link href="/carrinho" className="ui-link mt-2 inline-flex min-h-10 items-center">Voltar ao carrinho</Link>}
      </div>}

      {/* ===== 1. identificação ===== */}
      {step === 1 && <section aria-labelledby="co-passo">
        <StepHead refEl={headRef} title="Seus dados" hint="Para enviar a confirmação do pedido e falar com você sobre a entrega." />
        {account
          ? <p className="mb-5 flex items-start gap-2.5 rounded-xl bg-[color-mix(in_srgb,var(--st-g-ui)_12%,transparent)] px-3.5 py-3 text-sm"><UserRound className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
            <span>Você está comprando com a sua conta. O pedido aparece em <b>Minha conta</b> e as atualizações vão para <b>{account.email}</b>.</span></p>
          // decisão do dono (10/10): o convite para entrar continua em destaque; quem segue sem conta vê, antes de preencher,
          // como vai acompanhar o pedido — só o que existe de fato (e-mails do pedido, consulta com código, conta para pós-venda)
          : <div className="mb-6 rounded-2xl border border-st-line bg-st-surface p-4 sm:p-5">
            <p className="font-semibold">Entre na sua conta</p>
            <ul className="mt-2 grid gap-1 text-sm text-st-muted sm:grid-cols-2">
              {["Acompanhe seus pedidos", "Consulte o histórico", "Informações da compra em um só lugar", "Compras futuras mais rápidas"].map((b) =>
                <li key={b} className="flex items-center gap-2"><Check className="h-3.5 w-3.5 shrink-0 text-st-ink" aria-hidden />{b}</li>)}
            </ul>
            <Link href="/entrar?voltar=/checkout" className="st-btn st-btn-primary mt-4 min-h-11 w-full sm:w-auto">Entrar ou criar conta</Link>
            <div className="mt-4 border-t border-st-line pt-3 text-sm">
              <p className="font-medium">Ou continue sem cadastro.</p>
              <p className="mt-1 text-st-muted">Sem conta, é assim que você acompanha este pedido:</p>
              <ul className="mt-2 grid gap-1.5 text-st-muted">
                <li className="flex items-start gap-2"><Mail className="mt-0.5 h-3.5 w-3.5 shrink-0 text-st-ink" aria-hidden /><span>As atualizações chegam no <b className="font-medium text-st-ink">e-mail que você informar abaixo</b>: pedido recebido, pagamento aprovado, envio, entrega, cancelamento e reembolso.</span></li>
                <li className="flex items-start gap-2"><Search className="mt-0.5 h-3.5 w-3.5 shrink-0 text-st-ink" aria-hidden /><span>Para ver o pedido depois, use <b className="font-medium text-st-ink">Meus pedidos</b> com o número do pedido e um código que enviamos para o seu e-mail.</span></li>
                <li className="flex items-start gap-2"><RotateCcw className="mt-0.5 h-3.5 w-3.5 shrink-0 text-st-ink" aria-hidden /><span>Para pedir cancelamento, troca ou devolução, use <b className="font-medium text-st-ink">a página do pedido</b> neste navegador ou <b className="font-medium text-st-ink">Meus pedidos</b> com o número do pedido e um código enviado ao seu e-mail. Não precisa criar conta.</span></li>
              </ul>
            </div>
          </div>}
        <div className="grid gap-5 sm:grid-cols-2">
          <Field label="Nome completo" error={touched[1] ? cErr.name : undefined} className="sm:col-span-2"><input value={contact.name} onChange={(e) => setContact({ ...contact, name: e.target.value })} autoComplete="name" maxLength={120} className={field} /></Field>
          {account
            ? <Field label="E-mail da conta" hint="As atualizações do pedido vão para o e-mail da sua conta."><input value={account.email} readOnly aria-readonly className={`${field} bg-st-soft`} /></Field>
            : <Field label="E-mail" error={touched[1] ? cErr.email : undefined}><input value={contact.email} onChange={(e) => setContact({ ...contact, email: e.target.value.trim() })} type="email" inputMode="email" autoComplete="email" maxLength={160} className={field} /></Field>}
          <Field label="Telefone / WhatsApp" error={touched[1] ? cErr.phone : undefined}><input value={contact.phone} onChange={(e) => setContact({ ...contact, phone: formatPhone(e.target.value) })} type="tel" inputMode="tel" autoComplete="tel-national" placeholder="(11) 90000-0000" className={field} /></Field>
          <Field label="CPF ou CNPJ (opcional)" hint="Se quiser a nota no seu nome ou no da empresa." error={touched[1] ? cErr.document : undefined}><input value={contact.document} onChange={(e) => setContact({ ...contact, document: formatDocument(e.target.value) })} inputMode="numeric" autoComplete="off" className={field} /></Field>
        </div>
        <StepNav next={next1} />
      </section>}

      {/* ===== 2. entrega ===== */}
      {step === 2 && <section aria-labelledby="co-passo">
        <StepHead refEl={headRef} title="Entrega" hint="Informe o CEP para ver as formas de entrega e preencha o endereço." />
        {/* endereços salvos da conta: nada é assumido — o cliente escolhe um (e pode editar) ou preenche outro */}
        {account && account.addresses.length > 0 && <fieldset className="mb-6">
          <legend className="mb-2 text-sm font-medium">Usar um endereço salvo</legend>
          <div className="grid gap-2 sm:grid-cols-2">{account.addresses.slice(0, 4).map((a) => (<button key={a.id} type="button" onClick={() => applySaved(a)}
            className="min-h-14 rounded-xl border border-st-line bg-st-surface px-3.5 py-2.5 text-left text-sm hover:border-st-ink">
            <span className="block font-medium">{a.street}, {a.number}{a.complement ? ` — ${a.complement}` : ""}</span>
            <span className="block text-st-muted">{a.district} · {a.city}/{a.state} · CEP {formatZipInput(a.zip)}</span></button>))}</div>
        </fieldset>}
        <div className="grid gap-5 sm:grid-cols-6">
          <div className="sm:col-span-3">
            <Field label="CEP" error={touched[2] || zipTouched ? aErr.zip : undefined} alert={zipTouched}>
              <input value={address.zip} onChange={(e) => onZip(e.target.value)} inputMode="numeric" autoComplete="postal-code" placeholder="00000-000" className={field} /></Field>
          </div>
          <div className="flex items-end sm:col-span-3">
            <button type="button" onClick={onCalculateClick} disabled={quoting} className="st-btn st-btn-secondary min-h-12 w-full sm:w-auto">
              {quoting ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : <Truck className="h-4 w-4" aria-hidden />}{quoting ? "Calculando…" : "Calcular frete"}</button>
          </div>
          {/* resultado da busca pelo CEP: só conveniência — nunca bloqueia; tudo continua editável */}
          <p aria-live="polite" className={`-mt-3 text-sm sm:col-span-6 ${zipLookup.tone === "warn" ? "text-amber-700 dark:text-amber-300" : "text-st-muted"} empty:hidden`}>
            {zipLookup.busy ? <span className="inline-flex items-center gap-1.5"><Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden />Buscando endereço do CEP…</span> : zipLookup.text}</p>
          {/* cidade e UF antes da rua: são o contexto que a busca por logradouro exige */}
          <Field label="Cidade" error={touched[2] ? aErr.city : undefined} className="sm:col-span-4"><input value={address.city} onChange={(e) => setAddress({ ...address, city: e.target.value })} autoComplete="address-level2" maxLength={80} className={field} /></Field>
          <Field label="Estado (UF)" error={touched[2] ? aErr.state : undefined} className="sm:col-span-2"><input value={address.state} onChange={(e) => setAddress({ ...address, state: e.target.value.replace(/[^A-Za-z]/g, "").slice(0, 2).toUpperCase() })} autoComplete="address-level1" placeholder="SP" className={`${field} uppercase`} /></Field>
          <Field label="Rua / avenida" hint="Sem o CEP? Com cidade e UF preenchidas, digite a rua e escolha uma sugestão." error={touched[2] ? aErr.street : undefined} className="sm:col-span-4">
            <StreetAutocomplete value={address.street} onChange={(v) => setAddress((a) => ({ ...a, street: v }))} onPick={pickSuggestion}
              city={address.city} state={address.state} zipPrefix={zipDigits.length < 8 ? zipDigits : ""} className={field} /></Field>
          <Field label="Número" error={touched[2] ? aErr.number : undefined} className="sm:col-span-2"><input value={address.number} onChange={(e) => setAddress({ ...address, number: e.target.value })} inputMode="text" maxLength={20} className={field} /></Field>
          <Field label="Complemento (opcional)" error={touched[2] ? aErr.complement : undefined} className="sm:col-span-3"><input value={address.complement} onChange={(e) => setAddress({ ...address, complement: e.target.value })} autoComplete="address-line2" maxLength={60} className={field} /></Field>
          <Field label="Bairro" error={touched[2] ? aErr.district : undefined} className="sm:col-span-3"><input value={address.district} onChange={(e) => setAddress({ ...address, district: e.target.value })} autoComplete="address-level3" maxLength={80} className={field} /></Field>
          <details className="sm:col-span-6" open={!!address.recipient}>
            <summary className="inline-flex min-h-10 cursor-pointer list-none items-center text-sm text-st-muted hover:text-st-ink [&::-webkit-details-marker]:hidden"><span className="st-link py-0.5">Outra pessoa vai receber?</span></summary>
            <Field label="Nome de quem recebe" error={touched[2] ? aErr.recipient : undefined} className="mt-2 sm:max-w-md"><input value={address.recipient} onChange={(e) => setAddress({ ...address, recipient: e.target.value })} autoComplete="off" maxLength={120} className={field} /></Field>
          </details>
        </div>

        <fieldset ref={optionsRef} tabIndex={-1} className="mt-8 scroll-mt-32 scroll-mb-28">
          <legend className="text-lg font-semibold">Forma de entrega</legend>
          <div aria-live="polite" className="mt-3">
            {quoting && <p className="flex items-center gap-2 text-sm text-st-muted"><Loader2 className="h-4 w-4 animate-spin" aria-hidden />Calculando opções para o CEP {address.zip}…</p>}
            {!quoting && quoteMsg && <p role="alert" data-form-error tabIndex={-1} className="scroll-mt-32 text-sm text-amber-700 dark:text-amber-300">{quoteMsg}</p>}
            {!quoting && !quoteFresh && !quoteMsg && <p className="text-sm text-st-muted">As opções aparecem aqui depois do CEP.</p>}
            {!quoting && quoteFresh && quote.options.length === 0 && <div className="rounded-xl bg-st-soft px-4 py-3 text-sm">
              <p>{quote.unavailableReason ?? "Nenhuma forma de entrega disponível para este CEP no momento."}</p>
              {quote.unquotedAllowed ? <p className="mt-1 text-st-muted">Você pode finalizar e combinamos o envio e o valor do frete antes do pagamento.</p>
                : <p className="mt-1">Sem frete calculado não é possível fechar o pedido pelo site. <Link href="/institucional/contato" className="ui-link">Fale conosco</Link> para concluir a compra.</p>}
            </div>}
            {/* R-183: os prazos das opções são do transporte; o despacho vem antes (o maior prazo dos itens, como na página do produto) */}
            {/* B2 da revisão do #190: o aviso vale também sem opção cotada (frete a combinar) e diz o que vale para a retirada */}
            {!quoting && quoteFresh && quote.dispatchDays ? <p className="mb-3 flex items-start gap-2 rounded-xl bg-st-soft px-4 py-3 text-sm"><Clock className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
              <span>Este pedido fica pronto para envio ou retirada em até {businessDays(quote.dispatchDays)} depois do pagamento.{quote.options.some((o) => !o.id.startsWith("pickup:") && !isPickupExpressOptionId(o.id)) ? " Os prazos de entrega abaixo são da transportadora e contam a partir do envio." : ""}{quote.options.some((o) => isPickupExpressOptionId(o.id)) ? " A retirada expressa tem prazo próprio, indicado na opção." : ""}</span></p> : null}
            {!quoting && quoteFresh && quote.options.length > 0 && <div role="radiogroup" aria-label="Formas de entrega" className="grid gap-2.5">
              {quote.options.map((o) => { const on = o.id === optionId; const eta = etaLabel(o.etaDays, o.estimated); const pickup = o.id.startsWith("pickup:"); const express = isPickupExpressOptionId(o.id);
                return (<div key={o.id} className="contents"><label className={`relative flex min-h-16 cursor-pointer items-center gap-3.5 rounded-2xl border px-4 py-3 transition-colors has-[:focus-visible]:outline has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-st-ink ${on ? "border-st-ink bg-st-surface shadow-[inset_0_0_0_1px_var(--st-ink)]" : "border-st-line bg-st-surface hover:border-st-line-strong"} ${express ? "bg-amber-50/60 dark:bg-amber-950/40" : ""}`}>
                  <input type="radio" name="entrega" value={o.id} checked={on} onChange={() => chooseOption(o.id)} className="absolute inset-0 z-10 m-0 cursor-pointer appearance-none rounded-2xl opacity-0" />
                  <span aria-hidden className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full border ${on ? "border-st-ink bg-st-ink text-st-bg" : "border-st-line-strong"}`}>{on && <Check className="h-3 w-3" strokeWidth={3} />}</span>
                  {express ? <Zap className="h-5 w-5 shrink-0 text-amber-600" aria-hidden /> : pickup ? <Store className="h-5 w-5 shrink-0 text-st-muted" aria-hidden /> : <Truck className="h-5 w-5 shrink-0 text-st-muted" aria-hidden />}
                  <span className="min-w-0 flex-1"><span className="block font-medium leading-snug">{o.name}</span>
                    {/* decisão 15 do dono: o rótulo da retirada expressa é uma frase; à direita, espremia a opção no celular */}
                    {express && <span className="block font-semibold">{shippingPriceLabel(o)}</span>}
                    {(eta || o.note) && <span className="block text-sm text-st-muted">{[eta, o.note].filter(Boolean).join(" · ")}</span>}</span>
                  {!express && <span className="shrink-0 font-semibold tabular-nums">{shippingPriceLabel(o)}</span>}</label>
                  {express && on && <PickupExpressTerms closed={o.pickupClosed} accepted={pickupAck} onAccept={(v) => { setPickupAck(v); setQuoteMsg(null); }} />}</div>); })}
            </div>}
            {/* M-3 da revisão do #214: só a expressa na lista — o cliente fica sabendo por que não há as outras entregas (sem expressa, o aviso de sempre, acima) */}
            {!quoting && quoteFresh && quote.unavailableReason && quote.options.some((o) => isPickupExpressOptionId(o.id)) && <p className="mt-3 flex items-start gap-2 rounded-xl bg-amber-50 px-4 py-3 text-sm text-amber-900 dark:bg-amber-950 dark:text-amber-200" data-testid="entregas-indisponiveis"><Info className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />As outras formas de entrega não estão disponíveis agora: {quote.unavailableReason}</p>}
            {!quoting && quoteFresh && quote.pickupNotice && <p className="mt-3 flex items-start gap-2 rounded-xl bg-st-soft px-4 py-3 text-sm" data-testid="retirada-item-fora"><Info className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />{quote.pickupNotice}</p>}
          </div>
        </fieldset>
        <StepNav back={() => go(1)} next={next2} busy={quoting} />
      </section>}

      {/* ===== 3. pagamento ===== */}
      {step === 3 && <section aria-labelledby="co-passo">
        <StepHead refEl={headRef} title="Pagamento" hint={payMode === "checkout_pro" ? "O pagamento é feito no Mercado Pago depois de finalizar, com o valor calculado pela loja."
          : payMode === "direct" ? "Escolha como vai pagar. O pagamento é gerado depois de finalizar, com o valor calculado pela loja." : undefined} />
        {payMode === "checkout_pro" && checkoutPro ? (() => { const t = checkoutProStepText(checkoutPro.maxInstallments); return (
          <div className="rounded-2xl border border-st-ink bg-st-surface p-5 shadow-[inset_0_0_0_1px_var(--st-ink)]" data-payment-mode="checkout-pro">
            <p className="flex items-start gap-3 font-semibold"><CreditCard className="mt-0.5 h-5 w-5 shrink-0" aria-hidden />{t.title}</p>
            <p className="mt-1.5 text-sm font-semibold">{t.notice}</p>
            <p className="mt-1.5 text-sm">{t.detail}</p>
            <p className="mt-2 text-sm text-st-muted">{t.when}</p>
          </div>); })()
        : payMode === "direct" ? <fieldset>
          <legend className="sr-only">Forma de pagamento</legend>
          <div role="radiogroup" aria-label="Forma de pagamento" className="grid gap-2.5 sm:grid-cols-2">
            {PAYMENT_OPTIONS.map(({ code, label, hint, Icon }) => { const on = payment === code;
              return (<label key={code} className={`relative flex min-h-20 cursor-pointer items-start gap-3.5 rounded-2xl border px-4 py-3.5 transition-colors has-[:focus-visible]:outline has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-st-ink ${on ? "border-st-ink shadow-[inset_0_0_0_1px_var(--st-ink)]" : "border-st-line hover:border-st-line-strong"} bg-st-surface`}>
                <input type="radio" name="pagamento" value={code} checked={on} onChange={() => setPayment(code)} className="absolute inset-0 z-10 m-0 cursor-pointer appearance-none rounded-2xl opacity-0" />
                <Icon className="mt-0.5 h-5 w-5 shrink-0" aria-hidden />
                <span className="min-w-0 flex-1"><span className="block font-semibold">{label}</span><span className="block text-sm text-st-muted">{hint}</span></span>
                <span aria-hidden className={`mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full border ${on ? "border-st-ink bg-st-ink text-st-bg" : "border-st-line-strong"}`}>{on && <Check className="h-3 w-3" strokeWidth={3} />}</span></label>); })}
          </div>
          <p className="mt-3 flex items-center gap-2 text-sm text-st-muted"><CreditCard className="h-4 w-4" aria-hidden />Pagamento com cartão ainda não está disponível no site.</p>
        </fieldset>
          : <div className="rounded-2xl border border-st-line bg-st-surface p-5">
            <p className="flex items-start gap-2.5 font-medium"><Info className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />O pagamento online ainda não está ativo nesta loja.</p>
            <p className="mt-2 text-sm text-st-muted">Você pode finalizar o pedido normalmente: os itens ficam separados por {reservationMinutes} minutos e combinamos o pagamento com você pelos contatos informados.</p>
            {whatsappUrl && <a href={whatsappUrl} target="_blank" rel="noopener noreferrer" className="st-btn st-btn-secondary mt-4 min-h-11 text-sm"><WhatsAppIcon className="h-4 w-4" />Falar no WhatsApp</a>}
          </div>}
        <p className="mt-4 flex items-center gap-2 text-sm text-st-muted"><Lock className="h-4 w-4" aria-hidden />Nenhum dado de cartão é pedido ou guardado nesta etapa.</p>
        <StepNav back={() => go(2)} next={next3} nextLabel="Revisar pedido" />
      </section>}

      {/* ===== 4. revisão ===== */}
      {step === 4 && <section aria-labelledby="co-passo">
        <StepHead refEl={headRef} title="Revise seu pedido" hint="Confira tudo antes de finalizar. Os valores abaixo foram calculados agora pela loja." />
        <dl className="grid gap-4 rounded-2xl border border-st-line bg-st-surface p-5 text-sm">
          <ReviewBlock title="Produtos" edit={{ href: "/carrinho" }}>
            <ul className="grid gap-2">{lines.map((l, i) => (<li key={l.offerId} className="flex justify-between gap-3">
              <span className="min-w-0"><span className="block font-medium">{l.productName}</span><span className="block text-st-muted">{offerText(l)}</span>
                {isPack(l) && l.unitPriceCents != null && l.quantity > 1 && <span className="block text-st-muted">{deals[i] ? eachText(deals[i]!.finalCents, l.quantity, "pacote") : `${formatBRL(l.unitPriceCents)} por pacote`}</span>}
                {changed.includes(l.offerId) && <span className="block font-medium text-amber-700 dark:text-amber-300">O preço deste item foi atualizado.</span>}</span>
              <span className="shrink-0 text-right tabular-nums">{linePrice(l, i)}</span></li>))}</ul>
          </ReviewBlock>
          <ReviewBlock title="Entrega" edit={{ onClick: () => go(2) }}>
            {review?.shipping ? (() => { const s = review.shipping; const prazo = deliveryPromise(s.dispatchDays, s.etaDays, s.estimated, s.id.startsWith("pickup:"));
              // R-183: sem despacho cadastrado, a linha fica como antes; com despacho, o prazo total (despacho + transporte) ganha linha própria
              return s.dispatchDays ? <><p>{s.name} · <span className="font-medium">{shippingPriceLabel(s)}</span></p><p className="text-st-muted">Prazo: {prazo}</p></>
                : <><p>{s.name}{prazo ? ` · ${prazo}` : ""} · <span className="font-medium">{shippingPriceLabel(s)}</span></p>{isPickupExpressOptionId(s.id) && s.note && <p className="text-st-muted">{s.note}</p>}</>; })()
              : <p className="text-st-muted">{reviewing ? "Calculando…" : "—"}</p>}
          </ReviewBlock>
          <ReviewBlock title="Endereço" edit={{ onClick: () => go(2) }}>
            <p>{address.recipient || contact.name}</p>
            <p className="text-st-muted">{address.street}, {address.number}{address.complement ? ` — ${address.complement}` : ""} · {address.district} · {address.city}/{address.state} · CEP {address.zip}</p>
          </ReviewBlock>
          <ReviewBlock title="Contato" edit={{ onClick: () => go(1) }}><p>{contact.name} · {contact.email} · {contact.phone}</p></ReviewBlock>
          <ReviewBlock title="Pagamento" edit={{ onClick: () => go(3) }}>
            <p>{payMode === "checkout_pro" && checkoutPro ? checkoutProStepText(checkoutPro.maxInstallments).review
              : payment ? `${PAYMENT_OPTIONS.find((p) => p.code === payment)?.label} — gerado após finalizar` : "Combinado com a loja após o pedido"}</p>
          </ReviewBlock>
        </dl>

        <div className="mt-4 rounded-2xl border border-st-line bg-st-surface p-5">
          <h3 className="text-sm font-semibold">Valores</h3>
          <Values subtotal={subtotal} discount={discount} discountLabel={discountLabel} shipping={review?.shipping ?? null} total={review?.totalCents ?? null} loading={reviewing} large />
          <SavingsBadge cents={partnerSavings} className="mt-3" />
          {/* 2ª passada da revisão final (B-1): o frete grátis do cupom não vale nesta entrega (a combinar) — o cliente fica sabendo */}
          {/* Arq 49: no celular o resumo fica recolhido no topo — o cupom também aparece aqui, colado ao "Finalizar" (no computador está na coluna do resumo) */}
          <div className="mt-3 lg:hidden" data-testid="cupom-valores">{couponBox}</div>
          {review?.couponNotice && <p className="mt-3 flex gap-2 rounded-xl bg-amber-50 px-3.5 py-2.5 text-sm text-amber-900 dark:bg-amber-950 dark:text-amber-200"><Info className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />{review.couponNotice}</p>}
          <FiscalNotice whatsappUrl={whatsappUrl} newTab className="mt-4 border-t border-st-line pt-4" />
        </div>

        <label className="mt-5 block text-sm font-medium">Observações para a loja <span className="font-normal text-st-muted">(opcional)</span>
          <textarea value={notes} onChange={(e) => setNotes(e.target.value.slice(0, 500))} rows={2} className="mt-1.5 w-full rounded-xl border border-st-line bg-st-surface px-3.5 py-3 text-[0.95rem] outline-none focus:border-st-ink" /></label>

        {/* plano §2.3: fora do horário, o aviso volta aqui, colado ao botão — o cliente nunca paga achando que retira em 1 hora */}
        {review?.shipping && isPickupExpressOptionId(review.shipping.id) && review.shipping.pickupClosed && <p className="mt-5 flex items-start gap-2 rounded-xl bg-amber-50 px-3.5 py-2.5 text-sm text-amber-900 dark:bg-amber-950 dark:text-amber-200" data-testid="retirada-fechada-final"><Clock className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />{review.shipping.note}</p>}
        <div className="mt-6 flex flex-col-reverse gap-3 sm:flex-row sm:items-center sm:justify-between">
          <button type="button" onClick={() => go(3)} disabled={submitting} className="st-btn text-st-ink hover:bg-st-soft"><ArrowLeft className="h-4 w-4" aria-hidden />Voltar</button>
          <button type="button" onClick={finalize} disabled={submitting || reviewing || couponBusy > 0 || !review || review.totalCents == null} aria-describedby="co-final-nota"
            className="st-btn st-btn-primary min-h-12 w-full text-base disabled:cursor-not-allowed disabled:opacity-60 sm:w-auto sm:px-8">
            {submitting ? <><Loader2 className="h-4 w-4 animate-spin" aria-hidden />Finalizando pedido…</> : <><Lock className="h-4 w-4" aria-hidden />Finalizar pedido</>}</button>
        </div>
        <p id="co-final-nota" className="mt-3 text-sm text-st-muted sm:text-right">Ao finalizar, os itens ficam separados por {reservationMinutes} minutos para o pagamento.</p>

        <div className="mt-8 grid gap-3">
          <ReturnNotice policyHref="/institucional/trocas" />
          <nav aria-label="Políticas da loja" className="flex flex-wrap gap-x-5 text-sm text-st-muted">
            {POLICIES.map((p) => <Link key={p.href} href={p.href} target="_blank" className="inline-flex min-h-10 items-center hover:text-st-ink"><span className="st-link py-0.5">{p.label}</span></Link>)}</nav>
        </div>
      </section>}
    </div>

    {/* desktop: resumo fixo ao lado */}
    <aside aria-labelledby={ids.sum} className="hidden lg:block lg:self-start">
      <div className="sticky top-28 rounded-2xl border border-st-line bg-st-surface p-5">
        <h2 id={ids.sum} className="mb-4 text-lg font-semibold">Resumo do pedido</h2>{summary}
      </div>
    </aside>
  </div>);
}

// ---------------------------------------------------------------- peças
/** Retirada expressa escolhida (plano §2.3, desenhos 2a/2b): como funciona, o aviso do código e o "Entendi". Nada de endereço aqui. */
function PickupExpressTerms({ closed, accepted, onAccept }: { closed: boolean; accepted: boolean; onAccept: (v: boolean) => void }) {
  return (<div className="rounded-2xl border border-amber-300 bg-amber-50/40 p-4 text-sm dark:border-amber-700 dark:bg-amber-950/30" data-testid="retirada-regras">
    {closed && <p className="mb-3 rounded-xl border border-red-300 bg-red-50 px-3.5 py-2.5 text-red-900 dark:border-red-800 dark:bg-red-950 dark:text-red-200">Se você precisa da peça <b>ainda hoje</b>, esta opção não serve. Escolha outra entrega ou fale no WhatsApp.</p>}
    <p className="font-semibold">Como funciona:</p>
    <ol className="mt-1 list-decimal space-y-1 pl-5">
      <li>Você paga (Pix ou cartão). Só então mostramos o <b>endereço da loja</b> e o seu <b>código de retirada</b>.</li>
      <li>Você chama um Uber, 99 ou motoboy. <b>O app e o valor da corrida são por sua conta</b>: a loja não cobra nada a mais.</li>
      <li>O motorista diz o <b>nº do pedido e o código</b>. Conferimos e entregamos a peça.</li>
    </ol>
    <p className="mt-3 rounded-xl border border-amber-300 bg-amber-100/60 px-3.5 py-2.5 dark:border-amber-700 dark:bg-amber-900/40"><b>Atenção:</b> o <b>código é a confirmação de que {brand.the} entregou o produto ao seu motorista</b>. Sem o código, a peça não sai. Não compartilhe com ninguém além do motorista que você chamou.</p>
    <p className="mt-2 rounded-xl bg-blue-50 px-3.5 py-2.5 text-blue-950 dark:bg-blue-950 dark:text-blue-100">Depois de chamar o app, <b>mande o link de acompanhamento da corrida pelo WhatsApp da loja</b> (a gente mostra o botão depois do pagamento).</p>
    <details className="mt-2">
      <summary className="inline-flex min-h-10 cursor-pointer list-none items-center [&::-webkit-details-marker]:hidden"><span className="st-link py-0.5">Ver as regras completas</span></summary>
      <ul className="mt-1 list-disc space-y-1 pl-5 text-st-muted">
        <li>Vale só para São Paulo (capital) e para itens em estoque que cabem em moto.</li>
        <li>O prazo vale dentro do horário da loja: {pickupHoursLabel()}.</li>
        <li>A loja entrega a quem disser o número do pedido e o código, e isso vale como entrega a você.</li>
        <li>A corrida é contratada por você: a loja não contrata, não recomenda e não responde pelo app ou pelo motorista.</li>
        <li>Você pode desistir da compra em até {afterSalesConfig.withdrawalDays} dias a partir da retirada.</li>
      </ul>
    </details>
    <label className="mt-2 flex min-h-11 cursor-pointer items-start gap-2.5 font-medium">
      <input type="checkbox" checked={accepted} onChange={(e) => onAccept(e.target.checked)} className="mt-0.5 h-5 w-5 shrink-0 accent-[var(--st-ink)]" />
      <span>Entendi como funciona a retirada por aplicativo.</span></label>
  </div>);
}

function Values({ subtotal, discount, discountLabel, shipping, total, loading, large = false }: { subtotal: number; discount: number; discountLabel: string; shipping: { name: string; priceCents: number; priceStatus: "quoted" | "free" | "not_quoted"; priceLabel?: string | null } | null; total: number | null; loading: boolean; large?: boolean }) {
  return (<dl className={`mt-4 grid gap-2 border-t border-st-line pt-4 ${large ? "text-[0.95rem]" : "text-sm"}`}>
    <div className="flex justify-between gap-3"><dt>Produtos</dt><dd className="tabular-nums">{formatBRL(subtotal)}</dd></div>
    {discount > 0 && <div className="flex justify-between gap-3 text-green-700 dark:text-green-400" data-testid="linha-desconto"><dt>{discountLabel}</dt><dd className="tabular-nums">−{formatBRL(discount)}</dd></div>}
    <div className="flex justify-between gap-3"><dt>Frete</dt><dd className={shipping ? "tabular-nums" : "text-st-muted"}>{shipping ? shippingPriceLabel(shipping) : "a calcular"}</dd></div>
    <div className="mt-1 flex items-baseline justify-between gap-3 border-t border-st-line pt-3" aria-live="polite">
      <dt className="font-semibold">Total</dt>
      <dd className={`font-semibold tabular-nums ${large ? "text-2xl" : "text-xl"}`}>{loading ? <Loader2 className="inline h-5 w-5 animate-spin" aria-label="Atualizando total" /> : total != null ? formatBRL(total) : <span className="text-base font-normal text-st-muted">após escolher a entrega</span>}</dd>
    </div>
  </dl>);
}

function StepHead({ refEl, title, hint }: { refEl: React.RefObject<HTMLHeadingElement | null>; title: string; hint?: string }) {
  return (<div className="mb-6"><h2 id="co-passo" ref={refEl} tabIndex={-1} className="text-xl font-semibold tracking-tight sm:text-2xl">{title}</h2>
    {hint && <p className="mt-1.5 text-st-muted">{hint}</p>}</div>);
}

function StepNav({ back, next, nextLabel = "Continuar", busy = false }: { back?: () => void; next: () => void; nextLabel?: string; busy?: boolean }) {
  return (<div className="mt-8 flex flex-col-reverse gap-3 sm:flex-row sm:items-center sm:justify-between">
    {back ? <button type="button" onClick={back} className="st-btn text-st-ink hover:bg-st-soft"><ArrowLeft className="h-4 w-4" aria-hidden />Voltar</button> : <span />}
    <button type="button" onClick={next} disabled={busy} className="st-btn st-btn-primary min-h-12 w-full disabled:opacity-60 sm:w-auto">{nextLabel}<ArrowRight className="st-shift h-4 w-4" aria-hidden /></button>
  </div>);
}

function Field({ label, hint, error, alert = false, className, children }: { label: string; hint?: string; error?: string; alert?: boolean; className?: string; children: React.ReactElement<{ id?: string; "aria-invalid"?: boolean; "aria-describedby"?: string }> }) {
  const id = useId(); const errId = `${id}-e`; const hintId = `${id}-h`;
  // erro e dica associados ao campo; `aria-invalid` é o que o foco-após-erro procura
  const child = cloneElement(children, { id, "aria-invalid": error ? true : undefined, "aria-describedby": [hint ? hintId : "", error ? errId : ""].filter(Boolean).join(" ") || undefined });
  return (<div className={className}><label htmlFor={id} className="block text-sm font-medium">{label}</label>{child}
    {hint && <p id={hintId} className="mt-1 text-xs text-st-muted">{hint}</p>}
    {error && <p id={errId} {...(alert ? { role: "alert" } : {})} className="mt-1 text-sm text-amber-700 dark:text-amber-300">{error}</p>}</div>);
}

function ReviewBlock({ title, edit, children }: { title: string; edit: { onClick?: () => void; href?: string }; children: React.ReactNode }) {
  const cls = "inline-flex min-h-10 items-center gap-1 text-sm text-st-muted hover:text-st-ink";
  return (<div className="grid gap-1 border-t border-st-line pt-4 first:border-t-0 first:pt-0">
    <div className="flex items-center justify-between gap-3"><dt className="text-xs font-semibold uppercase tracking-[0.12em] text-st-muted">{title}</dt>
      {edit.href ? <Link href={edit.href} className={cls}><Pencil className="h-3.5 w-3.5" aria-hidden />Alterar<span className="sr-only"> {title.toLowerCase()}</span></Link>
        : <button type="button" onClick={edit.onClick} className={cls}><Pencil className="h-3.5 w-3.5" aria-hidden />Alterar<span className="sr-only"> {title.toLowerCase()}</span></button>}</div>
    <dd>{children}</dd></div>);
}

/** `redirect()` numa Server Action chega ao cliente como exceção especial — precisa seguir adiante. */
function isRedirect(e: unknown) {
  return typeof e === "object" && e !== null && "digest" in e && String((e as { digest?: unknown }).digest).startsWith("NEXT_REDIRECT");
}
