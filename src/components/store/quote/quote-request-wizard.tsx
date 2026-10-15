"use client";
import { useEffect, useId, useRef, useState } from "react";
import Link from "next/link";
import { ArrowLeft, ArrowRight, Check, CircleCheck, Loader2, MessageCircle, Minus, Package, Plus, Send, Trash, Wrench } from "lucide-react";
import { MATERIAL_CONDITIONS, quoteRequestLimits as L } from "@config/quotes";
import { requestQuoteAction } from "@/app/(storefront)/orcamento/actions";
import { WhatsAppChoice } from "../whatsapp-choice";
import { Field, FIELD, revealFirstError, ReviewRow, STEP_TITLE, StepNav, StepProgress, SubmitFeedback, TEXTAREA } from "../guided-form";
import { buildQuotePayload, canAddItem, cleanQuantity, conditionLabel, contactErrors, emptyContact, formatQuantity, itemErrors, itemLabel, MAX_PROBLEM_CHARS, composeMessage, hasRepair, messageOverflow, messageOverflowError, newItem, QUOTE_STEPS, QUOTE_WHATSAPP_TEXT, quoteWhatsappHref, stepForQuoteField, stepQuantity, toggleCondition,
  type QuoteContact, type QuoteItemDraft } from "./quote-request-model";

export type QuoteProduct = { offerId: string; label: string; imageUrl: string | null; href: string | null };
type Step = 1 | 2 | 3;

/**
 * Pedido de orçamento guiado: itens e quantidades → contato → revisão → envio. Três etapas curtas, sem perguntas de
 * manutenção. Todo o estado fica aqui durante o fluxo (voltar/avançar/alterar não perdem nada; nada vai para o
 * localStorage). A mesma chave de idempotência acompanha todas as tentativas deste preenchimento.
 */
export function QuoteRequestWizard({ product, whatsappUrl, contactHref }: { product: QuoteProduct | null; whatsappUrl: string | null; contactHref: string }) {
  const [step, setStep] = useState<Step>(1);
  const [visited, setVisited] = useState<Step>(1);
  const [fromReview, setFromReview] = useState(false);
  const seq = useRef(1);
  const [items, setItems] = useState<QuoteItemDraft[]>(() => [product ? { ...newItem("i1"), offerId: product.offerId, offerLabel: product.label } : newItem("i1")]);
  const [message, setMessage] = useState("");
  const [contact, setContact] = useState<QuoteContact>(emptyContact);
  const [touched, setTouched] = useState({ items: false, contact: false });
  const [error, setError] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const [done, setDone] = useState<string | null>(null);
  const [idem] = useState(() => (typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID() : ""));
  const headRef = useRef<HTMLHeadingElement>(null);
  const formRef = useRef<HTMLFormElement>(null);
  const ids = { message: useId(), limit: useId(), usage: useId() };

  useEffect(() => { if (done) headRef.current?.focus(); }, [done]);
  const focusHead = () => requestAnimationFrame(() => {
    headRef.current?.focus({ preventScroll: true });
    headRef.current?.closest("section")?.scrollIntoView({ block: "start", behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
  });
  /** leva o foco ao primeiro campo com erro (o texto do erro está associado a ele) */
  /** erro geral (sem campo): leva o foco à mensagem para ser lida em seguida */
  const focusError = () => requestAnimationFrame(() => formRef.current?.querySelector<HTMLElement>("[data-form-error]")?.focus());
  const focusFirstError = () => requestAnimationFrame(() => formRef.current?.querySelector<HTMLElement>("[aria-invalid=true]")?.focus());
  const go = (n: Step, opts?: { fromReview?: boolean }) => {
    setError(null); setStep(n); setVisited((v) => (n > v ? n : v)); setFromReview(!!opts?.fromReview); focusHead();
  };
  // erro ao enviar (bug da demo no /manutencao, mesmo padrão aqui): depois de renderizado, leva a pessoa até ele
  const [revealTick, setRevealTick] = useState(0);
  useEffect(() => { if (revealTick) revealFirstError(formRef.current); }, [revealTick]);
  const reveal = () => setRevealTick((n) => n + 1);
  /** volta à etapa com erro levando o foco ao 1º campo inválido (ou ao aviso), não ao título da etapa */
  const goFix = (n: Step) => { setError(null); setStep(n); setFromReview(false); reveal(); };

  const iErr = itemErrors(items); const cErr = contactErrors(contact);
  const itemsOk = Object.keys(iErr).length === 0; const contactOk = Object.keys(cErr).length === 0;
  const leaveItems = () => {
    setTouched((t) => ({ ...t, items: true }));
    if (!itemsOk) { focusFirstError(); return; }
    const over = messageOverflow({ items, message });
    if (over) { setError(messageOverflowError(over)); focusError(); return; }
    go(fromReview ? 3 : 2);
  };
  const leaveContact = () => { setTouched((t) => ({ ...t, contact: true })); if (!contactOk) { focusFirstError(); return; } go(3); };

  const setItem = (key: string, patch: Partial<QuoteItemDraft>) => setItems((list) => list.map((i) => (i.key === key ? { ...i, ...patch } : i)));
  const addItem = () => {
    if (!canAddItem(items)) return;
    const key = `i${++seq.current}`; setItems((list) => [...list, newItem(key)]);
    requestAnimationFrame(() => formRef.current?.querySelector<HTMLInputElement>(`[data-item="${key}"] input`)?.focus());
  };
  const removeItem = (key: string) => setItems((list) => (list.length > 1 ? list.filter((i) => i.key !== key) : list));

  const submit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (sending) return;
    if (!itemsOk) { goFix(1); setTouched((t) => ({ ...t, items: true })); return; }
    const over = messageOverflow({ items, message });
    if (over) { goFix(1); setError(messageOverflowError(over)); return; }
    if (!contactOk) { goFix(2); setTouched((t) => ({ ...t, contact: true })); return; }
    setError(null); setSending(true);
    const fd = new FormData();
    fd.set("payload", JSON.stringify(buildQuotePayload({ items, message, contact })));
    fd.set("idempotencyKey", idem);
    try {
      const r = await requestQuoteAction({}, fd);
      if (r.quoteNumber) { setDone(r.quoteNumber); return; }   // foco vai à confirmação no efeito abaixo (depois de renderizada)
      const target = stepForQuoteField(r.field);
      if (target && target !== step) go(target);
      setError(r.error ?? "Não foi possível enviar agora. Tente de novo em instantes.");
      if (!target || target === step) reveal();   // fica na revisão: o aviso aparece junto do botão
    } catch {
      // a resposta pode ter se perdido depois de o pedido chegar: a nova tentativa usa a mesma chave e não duplica
      setError("Não recebemos a confirmação do envio. Seus dados continuam aqui: tente enviar de novo — se o pedido já tiver chegado, ele não será duplicado.");
      reveal();
    } finally { setSending(false); }
  };

  const help = whatsappUrl
    ? <a href={quoteWhatsappHref(whatsappUrl)} target="_blank" rel="noopener noreferrer" className="st-btn st-btn-secondary w-full"><MessageCircle className="h-4 w-4" aria-hidden />Falar no WhatsApp</a>
    : <Link href={contactHref} className="st-btn st-btn-secondary w-full">Falar com a equipe</Link>;

  // ===================================================== enviado
  if (done) return (<section aria-labelledby="orc-ok" className="rounded-[1.5rem] border border-st-line bg-st-surface p-6 text-center sm:p-12">
    <CircleCheck className="mx-auto h-12 w-12 text-[var(--st-g)]" aria-hidden />
    <h2 id="orc-ok" ref={headRef} tabIndex={-1} className="mt-4 text-2xl font-semibold tracking-tight outline-none sm:text-3xl">Recebemos seu pedido de orçamento.</h2>
    <p className="mt-3 text-st-muted">Número do pedido de orçamento</p>
    <p className="text-3xl font-semibold tabular-nums" data-quote-number={done}>#{done}</p>
    <p className="mx-auto mt-4 max-w-lg leading-relaxed text-st-muted">A equipe da Infinity vai preparar os valores e avisar quando o orçamento estiver pronto, neste e-mail:</p>
    <p className="mx-auto mt-1 max-w-lg break-all font-semibold">{contact.email.trim()}</p>
    <p className="mx-auto mt-3 max-w-lg leading-relaxed text-st-muted">Para acompanhar, use “Acompanhar solicitação” com esse mesmo e-mail.</p>
    <div className="mx-auto mt-6 flex max-w-xl flex-col justify-center gap-2 sm:flex-row">
      <Link href={`/orcamento?numero=${done}`} className="st-btn st-btn-primary">Acompanhar solicitação</Link>
      {!whatsappUrl && <Link href={contactHref} className="st-btn st-btn-secondary">Falar com a equipe</Link>}
      <Link href="/" className="st-btn text-st-ink hover:bg-st-soft">Voltar à loja</Link>
    </div>
    {whatsappUrl && <div className="mx-auto mt-6 max-w-md border-t border-st-line pt-5">
      <WhatsAppChoice url={whatsappUrl} generic={QUOTE_WHATSAPP_TEXT} withContext={`Olá! Enviei o pedido de orçamento #${done} pelo site.`} contextLabel={`Incluir o número do pedido (#${done}) na mensagem`} className="st-btn st-btn-secondary w-full" />
    </div>}
  </section>);

  const nItems = items.length;
  return (<section aria-labelledby="orc-passo" className="scroll-mt-28">
    <StepProgress label="Etapas do pedido de orçamento" steps={QUOTE_STEPS} step={step} visited={visited} locked={sending} onGo={(n) => go(n as Step)} />

    <div className="grid gap-8 lg:grid-cols-[minmax(0,1fr)_20rem] lg:gap-10">
      <form ref={formRef} onSubmit={submit} noValidate className="min-w-0">
        {/* na revisão (etapa 3) o erro aparece junto do botão de enviar (SubmitFeedback) */}
        {error && step !== 3 && <p role="alert" tabIndex={-1} data-form-error className="mb-5 scroll-mt-40 outline-none rounded-xl bg-amber-50 px-4 py-3 text-sm text-amber-900 dark:bg-amber-950 dark:text-amber-200">{error}</p>}

        {/* ===== 1. itens ===== */}
        {step === 1 && <div>
          <h2 id="orc-passo" ref={headRef} tabIndex={-1} className={STEP_TITLE}>{product ? "Confirme o produto e a quantidade" : "O que você precisa?"}</h2>
          <p className="mt-2 text-st-muted">{product ? "Você pode incluir outros itens no mesmo pedido." : "Informe o produto ou a peça e a quantidade. Se for para arrumar, conte o que está acontecendo e como o material está — só o produto é obrigatório."}</p>
          <ul className="mt-6 grid gap-3">
            {items.map((it, n) => (<li key={it.key} data-item={it.key}><ItemCard item={it} n={n + 1} total={nItems} product={it.offerId ? product : null}
              errors={touched.items ? iErr[it.key] : undefined} onChange={(p) => setItem(it.key, p)} onRemove={() => removeItem(it.key)} /></li>))}
          </ul>
          <div className="mt-3">
            <button type="button" onClick={addItem} disabled={!canAddItem(items)} aria-describedby={ids.limit} className="st-btn st-btn-secondary w-full sm:w-auto disabled:opacity-60"><Plus className="h-4 w-4" aria-hidden />Adicionar outro item</button>
            <p id={ids.limit} className="mt-1.5 text-xs text-st-muted">Até {L.maxItems} itens por pedido.</p>
          </div>
          <label htmlFor={ids.message} className="mt-6 block font-medium">Algo mais que devemos saber? <span className="font-normal text-st-muted">(opcional)</span></label>
          <textarea id={ids.message} value={message} onChange={(e) => setMessage(e.target.value.slice(0, L.maxMessageChars))} rows={3}
            placeholder="Ex.: prazo desejado, onde o painel será usado, cidade de entrega…" aria-describedby={ids.usage} className={TEXTAREA} />
          {(() => { const repair = items.some(hasRepair); const used = repair ? composeMessage({ items, message }).length : message.length; const over = used > L.maxMessageChars;
            return (<p id={ids.usage} className={`mt-1 text-right text-xs tabular-nums ${over ? "font-medium text-amber-700 dark:text-amber-300" : "text-st-muted"}`}>
              {repair ? "Observações + relatos de conserto: " : ""}{used.toLocaleString("pt-BR")}/{L.maxMessageChars.toLocaleString("pt-BR")}{over ? " — acima do limite" : used >= L.maxMessageChars ? " — limite atingido" : ""}</p>); })()}
          <div className="mt-6 flex flex-col-reverse gap-3 sm:flex-row sm:justify-end">
            <button type="button" onClick={leaveItems} className="st-btn st-btn-primary w-full sm:w-auto">{fromReview ? "Voltar à revisão" : "Continuar"}<ArrowRight className="st-shift h-4 w-4" aria-hidden /></button>
          </div>
        </div>}

        {/* ===== 2. contato ===== */}
        {step === 2 && <div>
          <h2 id="orc-passo" ref={headRef} tabIndex={-1} className={STEP_TITLE}>Para quem enviamos o orçamento?</h2>
          <p className="mt-2 text-st-muted">Avisamos neste e-mail quando o orçamento estiver pronto. Não pedimos CPF/CNPJ nesta etapa.</p>
          <div className="mt-6 grid gap-5 sm:grid-cols-2">
            <Field label="Nome" error={touched.contact ? cErr.name : undefined} className="sm:col-span-2"><input value={contact.name} onChange={(e) => setContact({ ...contact, name: e.target.value.slice(0, L.maxNameChars) })} autoComplete="name" className={FIELD} /></Field>
            <Field label="E-mail" hint="Use o mesmo e-mail para acompanhar o pedido." error={touched.contact ? cErr.email : undefined}><input value={contact.email} onChange={(e) => setContact({ ...contact, email: e.target.value.slice(0, 254) })} type="email" inputMode="email" autoComplete="email" className={FIELD} /></Field>
            <Field label="WhatsApp / telefone" error={touched.contact ? cErr.phone : undefined}><input value={contact.phone} onChange={(e) => setContact({ ...contact, phone: e.target.value.slice(0, 20) })} inputMode="tel" autoComplete="tel" placeholder="(11) 90000-0000" className={FIELD} /></Field>
            <Field label="Empresa" optional error={touched.contact ? cErr.company : undefined}><input value={contact.company} onChange={(e) => setContact({ ...contact, company: e.target.value.slice(0, L.maxCompanyChars) })} autoComplete="organization" className={FIELD} /></Field>
            <Field label="CEP de entrega" optional hint="Ajuda a calcular o frete. Sem CEP, o frete fica a combinar." error={touched.contact ? cErr.zip : undefined}><input value={contact.zip} onChange={(e) => setContact({ ...contact, zip: e.target.value.replace(/[^\d-]/g, "").slice(0, 9) })} inputMode="numeric" autoComplete="postal-code" placeholder="00000-000" className={FIELD} /></Field>
          </div>
          {fromReview ? <div className="mt-8 flex justify-end"><button type="button" onClick={leaveContact} className="st-btn st-btn-primary w-full sm:w-auto">Voltar à revisão<ArrowRight className="st-shift h-4 w-4" aria-hidden /></button></div>
            : <StepNav back={() => go(1)} next={leaveContact} nextLabel="Revisar pedido" />}
        </div>}

        {/* ===== 3. revisão ===== */}
        {step === 3 && <div>
          <h2 id="orc-passo" ref={headRef} tabIndex={-1} className={STEP_TITLE}>Confira e envie</h2>
          <p className="mt-2 text-st-muted">Enviar o pedido não gera compra nem cobrança. A Infinity responde com valores e condições.</p>
          <div className="mt-6 rounded-2xl border border-st-line bg-st-surface p-5">
            <dl className="grid gap-4 text-sm">
              <ReviewRow title={nItems === 1 ? "Item" : `Itens (${nItems})`} edit={() => go(1, { fromReview: true })} editLabel="Alterar itens" disabled={sending}>
                <ul className="grid gap-3">{items.map((i) => { const conds = i.conditions.map(conditionLabel).filter(Boolean);
                  return (<li key={i.key} className="flex gap-3"><span className="w-14 shrink-0 font-semibold tabular-nums">{formatQuantity(i.quantity)} ×</span><span className="min-w-0 break-words">{itemLabel(i)}
                    {i.problem.trim() && <span className="mt-0.5 block text-st-muted">O que está acontecendo: {i.problem.trim()}</span>}
                    {conds.length > 0 && <span className="mt-0.5 block text-st-muted">Condições: {conds.join(", ")}</span>}</span></li>); })}</ul>
              </ReviewRow>
              <ReviewRow title="Observações" edit={() => go(1, { fromReview: true })} editLabel="Alterar observações" disabled={sending}>{message.trim() ? <p className="whitespace-pre-line">{message.trim()}</p> : <p className="text-st-muted">Nenhuma</p>}</ReviewRow>
              <ReviewRow title="Contato" edit={() => go(2, { fromReview: true })} editLabel="Alterar contato" disabled={sending}>
                <p>{contact.name.trim()}{contact.company.trim() && <span className="text-st-muted"> · {contact.company.trim()}</span>}</p>
                <p className="break-all">{contact.email.trim()}</p><p>{contact.phone.trim()}</p>
                <p className="text-st-muted">{contact.zip.trim() ? `CEP de entrega ${contact.zip.trim()}` : "Sem CEP — frete a combinar"}</p>
              </ReviewRow>
            </dl>
          </div>
          <p className="mt-4 text-xs text-st-muted">Seus dados são usados só para responder este pedido. <Link href="/institucional/privacidade" className="inline-flex min-h-10 items-center underline">Privacidade</Link></p>
          <div className="mt-6 grid gap-3">
          <SubmitFeedback error={error} fieldsInvalid={false} />
          <div className="flex flex-col-reverse gap-3 sm:flex-row sm:justify-between">
            <button type="button" onClick={() => go(2)} disabled={sending} className="st-btn text-st-ink hover:bg-st-soft disabled:opacity-60"><ArrowLeft className="h-4 w-4" aria-hidden />Voltar</button>
            <button disabled={sending} className="st-btn st-btn-primary w-full sm:w-auto disabled:opacity-60">{sending ? <><Loader2 className="h-4 w-4 animate-spin" aria-hidden />Enviando pedido…</> : <><Send className="h-4 w-4" aria-hidden />Enviar pedido de orçamento</>}</button>
          </div>
          </div>
          <p role="status" className="sr-only">{sending ? "Enviando pedido de orçamento." : ""}</p>
        </div>}
      </form>

      {/* ===== resumo lateral (desktop) e ajuda ===== */}
      <aside aria-label="Resumo do pedido" className="grid content-start gap-4">
        <div className="hidden rounded-2xl border border-st-line bg-st-surface p-5 text-sm lg:block">
          <p className="font-semibold">Seu pedido</p>
          <p className="mt-3 text-xs font-semibold uppercase tracking-[0.12em] text-st-muted">{nItems === 1 ? "Item" : `Itens (${nItems})`}</p>
          <ul className="mt-1 space-y-1">{items.map((i) => { const label = itemLabel(i);
            return <li key={i.key} className="flex gap-2"><span className="shrink-0 tabular-nums text-st-muted">{formatQuantity(i.quantity)} ×</span><span className={`min-w-0 break-words ${label ? "" : "text-st-muted"}`}>{label || "Ainda sem descrição"}</span></li>; })}</ul>
          <p className="mt-3 text-xs font-semibold uppercase tracking-[0.12em] text-st-muted">Valores</p>
          <p className="mt-1 text-st-muted">Calculados pela equipe. Avisamos por e-mail e você vê os valores no site. Nada é cobrado agora.</p>
        </div>
        <div className="rounded-2xl bg-st-soft p-5 text-sm">
          <p className="font-semibold">Prefere falar com uma pessoa?</p>
          <p className="mt-1 text-st-muted">A equipe ajuda a escolher o produto e a quantidade.</p>
          <div className="mt-3">{help}</div>
        </div>
      </aside>
    </div>
  </section>);
}

/** Um item: produto do catálogo (contexto visível, só a quantidade muda) ou descrição livre. */
function ItemCard({ item, n, total, product, errors, onChange, onRemove }: { item: QuoteItemDraft; n: number; total: number; product: QuoteProduct | null; errors?: { description?: string; quantity?: string }; onChange: (p: Partial<QuoteItemDraft>) => void; onRemove: () => void }) {
  const title = total > 1 ? `Item ${n}` : "Item";
  const [imgFailed, setImgFailed] = useState(false);
  const imgRef = useRef<HTMLImageElement>(null);
  // a imagem pode falhar antes da hidratação (onError já passou): confere ao montar
  useEffect(() => { const i = imgRef.current; if (i && i.complete && i.naturalWidth === 0) setImgFailed(true); }, []);
  return (<div role="group" aria-label={title} className="rounded-2xl border border-st-line bg-st-surface p-4 sm:p-5">
    <div className="flex items-center justify-between gap-3">
      <p className="text-xs font-semibold uppercase tracking-[0.12em] text-st-muted">{item.offerId ? "Produto do catálogo" : title}</p>
      {total > 1 && <button type="button" onClick={onRemove} className="-mr-2 inline-flex min-h-10 items-center gap-1.5 rounded-full px-2 text-sm text-st-muted hover:text-st-ink"><Trash className="h-4 w-4" aria-hidden />Remover<span className="sr-only"> {title.toLowerCase()}</span></button>}
    </div>
    <div className="mt-2 grid gap-4 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-start">
      {item.offerId ? (<div className="flex min-w-0 items-center gap-3">
        <span className="flex h-16 w-16 shrink-0 items-center justify-center overflow-hidden rounded-xl border border-st-line bg-st-soft">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          {product?.imageUrl && !imgFailed ? <img ref={imgRef} src={product.imageUrl} alt="" onError={() => setImgFailed(true)} className="h-full w-full object-contain" /> : <Package className="h-6 w-6 text-st-muted" aria-hidden />}</span>
        <span className="min-w-0"><span className="block font-semibold leading-snug">{item.offerLabel}</span>
          {product?.href && <Link href={product.href} className="inline-flex min-h-10 items-center text-sm text-st-muted underline-offset-4 hover:text-st-ink hover:underline">Ver produto</Link>}</span>
      </div>) : (
        <Field label="Produto ou peça" hint={n === 1 ? "Ex.: módulo P3.9 outdoor 500×500 mm" : undefined} error={errors?.description}>
          <input value={item.description} onChange={(e) => onChange({ description: e.target.value.slice(0, L.maxDescriptionChars) })} className={FIELD} />
        </Field>)}
      <Quantity value={item.quantity} error={errors?.quantity} itemN={total > 1 ? n : undefined} onChange={(quantity) => onChange({ quantity })} />
    </div>
    {!item.offerId && <Repair item={item} n={n} total={total} onChange={onChange} />}
  </div>);
}

/** Quantidade: digitável (teclado numérico), com − e + que NUNCA enviam o formulário. */
function Quantity({ value, error, itemN, onChange }: { value: string; error?: string; itemN?: number; onChange: (v: string) => void }) {
  const id = useId(); const errId = `${id}-e`;
  const btn = "flex h-12 w-12 shrink-0 items-center justify-center text-st-ink hover:bg-st-soft disabled:opacity-40";
  const n = Number(value) || 0;
  return (<div className="min-w-0">
    <label htmlFor={id} className="block text-sm font-medium">Quantidade{itemN && <span className="sr-only"> do item {itemN}</span>}</label>
    <div className={`mt-1.5 flex h-12 w-44 max-w-full items-stretch overflow-hidden rounded-xl border bg-st-surface sm:w-40 ${error ? "border-amber-600" : "border-st-line"} focus-within:border-st-ink`}>
      <button type="button" onClick={() => onChange(stepQuantity(value, -1))} disabled={n <= 1} aria-label="Diminuir quantidade" aria-controls={id} className={`${btn} border-r border-st-line`}><Minus className="h-4 w-4" aria-hidden /></button>
      <input id={id} value={value} onChange={(e) => onChange(cleanQuantity(e.target.value))} onBlur={() => { if (!value) onChange("1"); }} inputMode="numeric" pattern="[0-9]*" autoComplete="off"
        aria-invalid={error ? true : undefined} aria-describedby={error ? errId : undefined} className="min-w-0 flex-1 bg-transparent text-center text-[0.95rem] font-semibold tabular-nums outline-none" />
      <button type="button" onClick={() => onChange(stepQuantity(value, 1))} disabled={n >= L.maxQuantity} aria-label="Aumentar quantidade" aria-controls={id} className={`${btn} border-l border-st-line`}><Plus className="h-4 w-4" aria-hidden /></button>
    </div>
    {error && <p id={errId} className="mt-1 text-sm text-amber-700 dark:text-amber-300">{error}</p>}
  </div>);
}

/** Para conserto (opcional): o que está acontecendo + condições do material. Nada aqui é diagnóstico. */
function Repair({ item, n, total, onChange }: { item: QuoteItemDraft; n: number; total: number; onChange: (p: Partial<QuoteItemDraft>) => void }) {
  const id = useId(); const of = total > 1 ? ` do item ${n}` : "";
  return (<div className="mt-5 border-t border-st-line pt-4">
    <p className="flex items-center gap-2 text-sm font-semibold"><Wrench className="h-4 w-4 text-st-muted" aria-hidden />É para arrumar? <span className="font-normal text-st-muted">Conte mais (opcional)</span></p>
    <label htmlFor={id} className="mt-3 block text-sm font-medium">O que está acontecendo<span className="sr-only">{of}</span> <span className="font-normal text-st-muted">(opcional)</span></label>
    <textarea id={id} value={item.problem} onChange={(e) => onChange({ problem: e.target.value.slice(0, MAX_PROBLEM_CHARS) })} rows={2}
      placeholder="Ex.: metade do módulo apagou depois de uma chuva" aria-describedby={`${id}-n`} className={TEXTAREA} />
    <p id={`${id}-n`} className="mt-1 text-right text-xs text-st-muted tabular-nums">{item.problem.length}/{MAX_PROBLEM_CHARS}{item.problem.length >= MAX_PROBLEM_CHARS ? " — limite atingido" : ""}</p>
    <fieldset className="mt-1">
      <legend className="text-sm font-medium">Condições do material<span className="sr-only">{of}</span> <span className="font-normal text-st-muted">(opcional — marque o que você vê)</span></legend>
      <div className="mt-2 flex flex-wrap gap-2">{MATERIAL_CONDITIONS.map((c) => { const on = item.conditions.includes(c.code);
        return (<label key={c.code} className={`relative inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-full border px-4 text-sm has-[:focus-visible]:outline has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-st-ink ${on ? "border-st-ink bg-st-ink text-st-bg" : "border-st-line bg-st-surface hover:border-st-line-strong"}`}>
          <input type="checkbox" checked={on} onChange={() => onChange({ conditions: toggleCondition(item.conditions, c.code) })} className="absolute inset-0 m-0 cursor-pointer appearance-none rounded-full opacity-0" />
          {on && <Check className="h-3.5 w-3.5" aria-hidden />}{c.label}</label>); })}</div>
    </fieldset>
  </div>);
}
