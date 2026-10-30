"use client";
import { cloneElement, Fragment, useEffect, useId, useRef, useState } from "react";
import Link from "next/link";
import type { LucideIcon } from "lucide-react";
import { Activity, ArrowLeft, ArrowRight, Camera, Check, CircleCheck, CircleQuestionMark, Cpu, Droplets, Hammer, ImagePlus, Info, Loader2, MonitorOff, Palette, Pencil, Power, Rows3, ShieldAlert, Trash, Video, X } from "lucide-react";
import { AFFECTED_MODULES, maintenanceLimits, PANEL_ENVIRONMENTS, UNKNOWN_ISSUE_CODE, type IssueGroup, type IssueIcon } from "@config/maintenance";
import { sendAnalytics } from "../track-event";
import { WhatsAppChoice } from "../whatsapp-choice";
import { ALERT_BOX, revealFirstError, SubmitFeedback } from "../guided-form";
import { compressPhoto, PhotoError } from "./photo-compress";
import { buildPayload, contactErrors, countByGroup, emptyPanel, primaryGroups, secondaryGroups, selectUnknown, stepForField, STEPS, summarize, toggleIssue, whatsappText, type Contact, type Panel } from "./wizard-model";

const ICONS: Record<IssueIcon, LucideIcon> = { dark: MonitorOff, flicker: Activity, colors: Palette, lines: Rows3, damage: Hammer, power: Power, water: Droplets, chip: Cpu, question: CircleQuestionMark };
type Photo = { id: string; blob: Blob; url: string };
type Step = 1 | 2 | 3 | 4;

/**
 * Fluxo guiado de manutenção: sintomas → painel → fotos → contato/revisão → envio.
 * Todo o estado fica aqui durante o fluxo (voltar/avançar não perde nada). O servidor valida tudo de novo.
 * Nada aqui diagnostica: sintomas são o que o cliente vê.
 */
export function MaintenanceWizard({ whatsappUrl }: { whatsappUrl: string | null }) {
  const [step, setStep] = useState<Step>(1);
  const [visited, setVisited] = useState<Step>(1);
  const [issues, setIssues] = useState<string[]>([]);
  const [openGroup, setOpenGroup] = useState<string | null>(null);
  const [details, setDetails] = useState("");
  const [panel, setPanel] = useState<Panel>(emptyPanel);
  const [photos, setPhotos] = useState<Photo[]>([]);
  const [photoMsg, setPhotoMsg] = useState<string | null>(null);
  const [processing, setProcessing] = useState(false);
  const [contact, setContact] = useState<Contact>({ name: "", phone: "", email: "" });
  const [touched, setTouched] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const [done, setDone] = useState<string | null>(null);
  const [idem] = useState(() => (typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID() : ""));
  const headRef = useRef<HTMLHeadingElement>(null);
  const started = useRef(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const formRef = useRef<HTMLFormElement>(null);
  // erro ao tentar avançar/enviar: depois de renderizado, leva a pessoa até ele (campo inválido ou o aviso) — bug da demo
  const [revealTick, setRevealTick] = useState(0);
  useEffect(() => { if (revealTick) revealFirstError(formRef.current); }, [revealTick]);
  const reveal = () => setRevealTick((n) => n + 1);
  const ids = { details: useId(), photosHelp: useId() };

  useEffect(() => { sendAnalytics({ type: "maintenance_view" }); }, []);
  useEffect(() => { if (done) headRef.current?.focus(); }, [done]);
  useEffect(() => () => photos.forEach((p) => URL.revokeObjectURL(p.url)), []); // eslint-disable-line react-hooks/exhaustive-deps

  const go = (n: Step) => {
    setError(null); setStep(n); setVisited((v) => (n > v ? n : v));
    if (n > 1 && !started.current) { started.current = true; sendAnalytics({ type: "maintenance_form_started", step: n }); }
    requestAnimationFrame(() => { headRef.current?.focus({ preventScroll: true }); headRef.current?.closest("section")?.scrollIntoView({ block: "start", behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" }); });
  };
  const toggle = (code: string) => {
    const next = toggleIssue(issues, code);
    // evento só ao MARCAR (fora do atualizador de estado: sem disparo duplicado)
    if (next.length > issues.length) { const g = [...primaryGroups, ...secondaryGroups].find((x) => x.issues.some((i) => i.code === code)); sendAnalytics({ type: "maintenance_issue_selected", issueCode: code, groupCode: g?.code }); }
    setIssues(next);
  };
  const markUnknown = () => { if (!issues.includes(UNKNOWN_ISSUE_CODE)) sendAnalytics({ type: "maintenance_issue_selected", issueCode: UNKNOWN_ISSUE_CODE, groupCode: "other" }); setIssues(selectUnknown); };

  const addFiles = async (list: FileList | null) => {
    if (!list?.length) return;
    setPhotoMsg(null);
    const room = maintenanceLimits.maxPhotos - photos.length;
    const files = [...list].slice(0, Math.max(0, room));
    if (list.length > room) setPhotoMsg(`Você pode enviar até ${maintenanceLimits.maxPhotos} fotos.`);
    setProcessing(true);
    const added: Photo[] = []; const problems: string[] = [];
    for (const f of files) {
      try {
        const blob = await compressPhoto(f);
        if (blob.size > maintenanceLimits.maxPhotoBytes) { problems.push(`${f.name}: foto grande demais.`); continue; }
        added.push({ id: crypto.randomUUID(), blob, url: URL.createObjectURL(blob) });
      } catch (e) { problems.push(`${f.name}: ${e instanceof PhotoError ? e.message : "não foi possível usar esta foto."}`); }
    }
    setProcessing(false);
    if (problems.length) setPhotoMsg(problems.join(" "));
    if (added.length) { setPhotos((p) => [...p, ...added]); sendAnalytics({ type: "maintenance_media_added", mediaCount: photos.length + added.length }); }
    if (fileRef.current) fileRef.current.value = "";
  };
  const removePhoto = (id: string) => setPhotos((p) => { const x = p.find((y) => y.id === id); if (x) URL.revokeObjectURL(x.url); return p.filter((y) => y.id !== id); });

  const state = { issues, details, panel, contact, photoCount: photos.length };
  const cErr = contactErrors(contact);
  const submit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault(); setTouched(true); setError(null);
    if (issues.length === 0) { go(1); setError("Escolha pelo menos uma opção — pode ser \"Não sei identificar o problema\"."); return; }
    if (Object.keys(cErr).length) { reveal(); return; }
    const fd = new FormData();
    fd.set("payload", JSON.stringify(buildPayload(state, idem)));
    fd.set("website", String(new FormData(e.currentTarget).get("website") ?? ""));
    photos.forEach((p, i) => fd.append("photos", new File([p.blob], `foto-${i + 1}.jpg`, { type: "image/jpeg" })));
    setSending(true);
    try {
      const r = await fetch("/api/manutencao", { method: "POST", body: fd });
      const body = await r.json().catch(() => ({}));
      if (r.ok && body.quoteNumber) { setDone(String(body.quoteNumber)); return; }   // foco: efeito abaixo, depois de renderizada
      const target = stepForField(body.field);
      if (target !== 4) go(target);
      setError(body.error ?? "Não foi possível enviar agora. Tente de novo em instantes.");
      if (target === 4) reveal();   // fica na etapa: o aviso aparece junto do botão
    } catch { setError("Sem conexão. Seus dados continuam aqui — tente enviar de novo."); reveal(); }
    finally { setSending(false); }
  };

  // ===================================================== enviado
  if (done) return (<section aria-labelledby="man-ok" className="rounded-[1.5rem] border border-st-line bg-st-surface p-6 text-center sm:p-12">
    <CircleCheck className="mx-auto h-12 w-12 text-[var(--st-g-ui)]" aria-hidden />
    <h2 id="man-ok" ref={headRef} tabIndex={-1} className="mt-4 text-2xl font-semibold tracking-tight outline-none sm:text-3xl">Recebemos sua solicitação.</h2>
    <p className="mt-3 text-st-muted">Número da solicitação</p>
    <p className="text-3xl font-semibold tabular-nums">#{done}</p>
    <p className="mx-auto mt-4 max-w-lg leading-relaxed text-st-muted">A Infinity vai analisar as informações e entrar em contato pelo telefone/WhatsApp ou e-mail que você informou. Para acompanhar, use “Acompanhar solicitação” com esse mesmo e-mail — enviamos um código para confirmar.</p>
    <div className="mt-6 flex flex-col justify-center gap-2 sm:flex-row">
      <Link href={`/orcamento?numero=${done}`} className="st-btn st-btn-primary">Acompanhar solicitação</Link>
      <Link href="/" className="st-btn text-st-ink hover:bg-st-soft">Voltar ao início</Link>
    </div>
    {whatsappUrl && <div className="mx-auto mt-6 max-w-md border-t border-st-line pt-5">
      <WhatsAppChoice url={whatsappUrl} generic="Olá! Enviei uma solicitação de manutenção pelo site." withContext={whatsappText(done, issues)} contextLabel={`Incluir o número da solicitação (#${done}) e os sintomas marcados`} className="st-btn st-btn-secondary w-full" />
    </div>}
  </section>);

  const sum = summarize(state);
  const counts = countByGroup(issues);
  const groupCard = (g: IssueGroup, compact = false) => {
    const Icon = ICONS[g.icon]; const open = openGroup === g.code; const n = counts[g.code] ?? 0;
    return (<button type="button" key={g.code} onClick={() => setOpenGroup(open ? null : g.code)} aria-expanded={open} aria-controls={`grupo-${g.code}`}
      // celular: ícone ao lado do texto (cartão baixo); a partir de sm: ícone acima (grade)
      className={`st-tile h-full items-start pr-9 text-left ${compact ? "min-h-[4.5rem]" : "min-h-[4.5rem] sm:min-h-[6.5rem] sm:flex-col sm:gap-3"} ${open ? "border-st-ink shadow-[inset_0_0_0_1px_var(--st-ink)]" : ""}`}>
      <span aria-hidden className="st-tile-icon flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-st-soft"><Icon className="h-5 w-5" /></span>
      <span className="min-w-0 flex-1"><span className="block font-semibold leading-snug">{g.label}</span><span className="mt-0.5 block text-sm leading-snug text-st-muted">{g.hint}</span></span>
      {n > 0 && <span className="absolute right-3 top-3 rounded-full bg-st-ink px-2 text-xs font-semibold leading-5 text-st-bg">{n}<span className="sr-only"> {n === 1 ? "marcado" : "marcados"}</span></span>}
    </button>);
  };
  const groupPanel = (g: IssueGroup) => (<div id={`grupo-${g.code}`} key={`${g.code}-p`} role="group" aria-label={g.label} className="col-span-full rounded-2xl border border-st-line-strong bg-st-surface p-4 sm:p-5">
    <div className="mb-3 flex items-center justify-between gap-3"><p className="font-semibold">{g.label}: <span className="font-normal text-st-muted">marque o que você vê</span></p>
      <button type="button" onClick={() => setOpenGroup(null)} className="st-icon-btn -mr-2 shrink-0" aria-label="Fechar opções"><X className="h-4 w-4" aria-hidden /></button></div>
    <div className="grid gap-2 sm:grid-cols-2">{g.issues.map((i) => { const on = issues.includes(i.code);
      return (<label key={i.code} className={`relative flex min-h-12 cursor-pointer items-center gap-3 rounded-xl border px-3.5 py-2.5 transition-colors has-[:focus-visible]:outline has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-st-ink ${on ? "border-st-ink bg-st-soft" : "border-st-line hover:border-st-line-strong"}`}>
        <input type="checkbox" checked={on} onChange={() => toggle(i.code)} className="absolute inset-0 z-10 m-0 cursor-pointer appearance-none rounded-xl opacity-0" />
        <span aria-hidden className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-[6px] border ${on ? "border-st-ink bg-st-ink text-st-bg" : "border-st-line-strong bg-st-surface"}`}>{on && <Check className="h-3.5 w-3.5" strokeWidth={3} />}</span>
        <span className="text-[0.95rem] leading-snug">{i.label}</span></label>); })}</div>
  </div>);
  const grid = (groups: IssueGroup[], compact = false) => groups.map((g) => <Fragment key={g.code}>{groupCard(g, compact)}{openGroup === g.code && groupPanel(g)}</Fragment>);
  const field = "mt-1.5 h-12 w-full rounded-xl border border-st-line bg-st-surface px-3.5 text-[0.95rem] outline-none transition-colors placeholder:text-st-muted focus:border-st-ink";
  const pill = (name: keyof Panel, list: readonly { code: string; label: string }[]) => (<div role="radiogroup" className="mt-2 flex flex-wrap gap-2">
    {list.map((o) => { const on = panel[name] === o.code; return (<label key={o.code} className={`relative inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-full border px-4 text-sm has-[:focus-visible]:outline has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-st-ink ${on ? "border-st-ink bg-st-ink text-st-bg" : "border-st-line bg-st-surface hover:border-st-line-strong"}`}>
      <input type="radio" name={name} value={o.code} checked={on} onChange={() => setPanel((p) => ({ ...p, [name]: o.code }))} className="absolute inset-0 m-0 cursor-pointer appearance-none rounded-full opacity-0" />
      {on && <Check className="h-3.5 w-3.5" aria-hidden />}{o.label}</label>); })}
  </div>);

  return (<section aria-labelledby="man-passo" className="scroll-mt-28">
    {/* ===== etapas ===== */}
    <ol aria-label="Etapas da solicitação" className="mb-8 grid grid-cols-4 gap-2">
      {STEPS.map((s) => { const cur = s.n === step; const reach = s.n <= visited && !cur;
        return (<li key={s.n}><button type="button" disabled={!reach} onClick={() => reach && go(s.n as Step)} aria-current={cur ? "step" : undefined}
          className={`flex w-full flex-col items-start gap-1.5 rounded-xl border-t-[3px] pt-2 text-left text-xs transition-colors sm:text-sm ${cur ? "border-st-ink font-semibold" : s.n < step || reach ? "border-[var(--st-g-ui)] text-st-ink" : "border-st-line text-st-muted"} ${reach ? "cursor-pointer hover:text-st-ink" : ""}`}>
          <span className="tabular-nums text-st-muted">Etapa {s.n}</span><span className="leading-tight">{s.label}{s.n < visited && !cur && <Check className="ml-1 inline h-3.5 w-3.5" aria-label="(concluída)" />}</span></button></li>); })}
    </ol>

    <div className="grid gap-8 lg:grid-cols-[minmax(0,1fr)_20rem] lg:gap-10">
      <form ref={formRef} onSubmit={submit} noValidate className="min-w-0">
        {/* honeypot anti-bot: invisível para pessoas */}
        <div aria-hidden className="absolute -left-[9999px] h-px w-px overflow-hidden"><label>Site<input name="website" tabIndex={-1} autoComplete="off" /></label></div>
        {/* na etapa 4 o erro aparece junto do botão de enviar (SubmitFeedback) */}
        {error && step !== 4 && <p role="alert" tabIndex={-1} data-form-error className={`mb-5 scroll-mt-40 outline-none ${ALERT_BOX}`}>{error}</p>}

        {/* ===== 1. sintomas ===== */}
        {step === 1 && <div>
          <h2 id="man-passo" ref={headRef} tabIndex={-1} className="text-2xl font-semibold tracking-tight outline-none sm:text-[1.75rem]">O que está acontecendo com seu painel?</h2>
          <p className="mt-2 text-st-muted">Toque em uma categoria e marque o que você vê. Pode marcar mais de uma coisa — não precisa saber o nome técnico.</p>
          <button type="button" onClick={markUnknown} aria-pressed={issues.includes(UNKNOWN_ISSUE_CODE)}
            className={`st-btn mt-5 w-full sm:w-auto ${issues.includes(UNKNOWN_ISSUE_CODE) ? "st-btn-primary" : "st-btn-secondary"}`}>
            {issues.includes(UNKNOWN_ISSUE_CODE) ? <Check className="h-4 w-4" aria-hidden /> : <CircleQuestionMark className="h-4 w-4" aria-hidden />}Não sei identificar o problema</button>
          <div className="mt-6 grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">{grid(primaryGroups)}</div>
          <p className="mb-2 mt-6 text-sm font-medium text-st-muted">Para quem conhece o painel (opcional)</p>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">{grid(secondaryGroups)}</div>

          <div className="mt-6" aria-live="polite">
            {issues.length > 0 && <><p className="mb-2 text-sm font-medium">Você marcou:</p>
              <ul className="flex flex-wrap gap-2">{issues.map((c, n) => (<li key={c}><button type="button" onClick={() => toggle(c)} aria-label={`Remover ${sum.issues[n]}`}
                className="inline-flex min-h-10 items-center gap-1.5 rounded-full border border-st-line-strong bg-st-surface py-1 pl-3.5 pr-2.5 text-sm hover:border-st-ink">{sum.issues[n]}<X className="h-3.5 w-3.5 text-st-muted" aria-hidden /></button></li>))}</ul></>}
          </div>
          <label htmlFor={ids.details} className="mt-6 block font-medium">Quer contar mais alguma coisa? <span className="font-normal text-st-muted">(opcional)</span></label>
          <textarea id={ids.details} value={details} onChange={(e) => setDetails(e.target.value.slice(0, maintenanceLimits.maxDetailsChars))} rows={3}
            placeholder="Ex.: começou depois de uma chuva forte; o problema aparece só em uma parte da tela…"
            className="mt-1.5 w-full rounded-xl border border-st-line bg-st-surface px-3.5 py-3 text-[0.95rem] outline-none transition-colors placeholder:text-st-muted focus:border-st-ink" />
          <p className="mt-1 text-right text-xs text-st-muted tabular-nums">{details.length}/{maintenanceLimits.maxDetailsChars}</p>
          <p className="mt-3 flex gap-2.5 rounded-xl bg-st-soft px-4 py-3 text-sm text-st-muted"><Info className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />Essas informações ajudam a Infinity a avaliar o problema. A causa real só é definida na avaliação técnica.</p>
          <div className="mt-6 flex justify-end">
            <button type="button" onClick={() => { if (!issues.length) { setError("Escolha pelo menos uma opção — pode ser \"Não sei identificar o problema\"."); reveal(); return; } go(2); }} className="st-btn st-btn-primary w-full sm:w-auto">Continuar<ArrowRight className="st-shift h-4 w-4" aria-hidden /></button>
          </div>
        </div>}

        {/* ===== 2. painel ===== */}
        {step === 2 && <div>
          <h2 id="man-passo" ref={headRef} tabIndex={-1} className="text-2xl font-semibold tracking-tight outline-none sm:text-[1.75rem]">Sobre o seu painel</h2>
          <p className="mt-2 text-st-muted">Tudo aqui é opcional — preencha só o que souber.</p>
          <div className="mt-6 grid gap-5 sm:grid-cols-2">
            <label className="block text-sm font-medium">Modelo do painel <span className="font-normal text-st-muted">(se souber)</span>
              <input value={panel.model} onChange={(e) => setPanel({ ...panel, model: e.target.value.slice(0, 120) })} placeholder="Ex.: painel de fachada 3×2 m" className={field} /></label>
            <label className="block text-sm font-medium">Marca <span className="font-normal text-st-muted">(se souber)</span>
              <input value={panel.brand} onChange={(e) => setPanel({ ...panel, brand: e.target.value.slice(0, 80) })} className={field} /></label>
            <label className="block text-sm font-medium sm:col-span-2">Pitch <span className="font-normal text-st-muted">(ex.: P2.9, P3.9, P5) — se souber</span>
              <input value={panel.pitch} onChange={(e) => setPanel({ ...panel, pitch: e.target.value.slice(0, 20) })} className={`${field} sm:max-w-xs`} />
              <span className="mt-1 block text-xs font-normal text-st-muted">É a distância entre os LEDs; costuma aparecer no nome do módulo.</span></label>
          </div>
          <fieldset className="mt-6"><legend className="text-sm font-medium">O painel fica em ambiente…</legend>{pill("environment", PANEL_ENVIRONMENTS)}</fieldset>
          <fieldset className="mt-5"><legend className="text-sm font-medium">Quantos módulos parecem afetados?</legend>{pill("affectedModules", AFFECTED_MODULES)}</fieldset>
          <Nav back={() => go(1)} next={() => go(3)} skip={Object.values(panel).every((v) => !v) ? "Pular esta etapa" : undefined} />
        </div>}

        {/* ===== 3. fotos ===== */}
        {step === 3 && <div>
          <h2 id="man-passo" ref={headRef} tabIndex={-1} className="text-2xl font-semibold tracking-tight outline-none sm:text-[1.75rem]">Fotos do problema</h2>
          <p className="mt-2 text-st-muted">Fotos ajudam a identificar o problema mais rápido. São opcionais.</p>
          <ul className="mt-4 grid gap-2 text-sm sm:grid-cols-3">
            {["Uma foto geral do painel", "Uma foto de perto do defeito", "A parte de trás, só se já estiver acessível"].map((t) => <li key={t} className="flex gap-2 rounded-xl bg-st-soft px-3.5 py-2.5"><Camera className="mt-0.5 h-4 w-4 shrink-0 text-st-muted" aria-hidden />{t}</li>)}
          </ul>
          <p className="mt-3 flex gap-2 text-sm text-st-muted"><ShieldAlert className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />Não abra, não desmonte e não mexa no painel ligado para fotografar.</p>
          <div className="mt-5">
            <input ref={fileRef} id="fotos" type="file" accept="image/jpeg,image/png,image/webp" multiple className="sr-only" aria-describedby={ids.photosHelp} onChange={(e) => void addFiles(e.target.files)} disabled={photos.length >= maintenanceLimits.maxPhotos || processing} />
            <label htmlFor="fotos" onDragOver={(e) => e.preventDefault()} onDrop={(e) => { e.preventDefault(); void addFiles(e.dataTransfer.files); }}
              className={`flex min-h-32 cursor-pointer flex-col items-center justify-center gap-2 rounded-2xl border-2 border-dashed px-4 py-6 text-center transition-colors has-[:focus-visible]:border-st-ink ${photos.length >= maintenanceLimits.maxPhotos ? "cursor-not-allowed border-st-line opacity-60" : "border-st-line-strong hover:border-st-ink hover:bg-st-soft"}`}>
              {processing ? <Loader2 className="h-6 w-6 animate-spin" aria-hidden /> : <ImagePlus className="h-6 w-6" aria-hidden />}
              <span className="font-semibold">{processing ? "Preparando fotos…" : "Adicionar fotos"}</span>
              <span id={ids.photosHelp} className="text-sm text-st-muted">JPG, PNG ou WebP · até {maintenanceLimits.maxPhotos} fotos · {photos.length} de {maintenanceLimits.maxPhotos}</span>
            </label>
          </div>
          {photoMsg && <p role="alert" className="mt-3 text-sm text-amber-700 dark:text-amber-300">{photoMsg}</p>}
          {photos.length > 0 && <ul className="mt-4 grid grid-cols-3 gap-2 sm:grid-cols-6">{photos.map((p, n) => (<li key={p.id} className="relative aspect-square overflow-hidden rounded-xl border border-st-line">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={p.url} alt={`Foto ${n + 1} escolhida`} className="h-full w-full object-cover" />
            <button type="button" onClick={() => removePhoto(p.id)} aria-label={`Remover foto ${n + 1}`} className="absolute right-1 top-1 flex h-9 w-9 items-center justify-center rounded-full bg-st-surface/95 shadow"><Trash className="h-4 w-4" aria-hidden /></button></li>))}</ul>}
          <p className="mt-5 flex gap-2.5 rounded-xl border border-st-line px-4 py-3 text-sm text-st-muted"><Video className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
            <span>Envio de vídeo pelo site ainda não está disponível. Se o problema aparece melhor em vídeo (piscando, falhando às vezes), conte no relato — a Infinity pede o vídeo pelo atendimento.</span></p>
          <Nav back={() => go(2)} next={() => go(4)} nextLabel={photos.length ? "Continuar" : "Continuar sem fotos"} />
        </div>}

        {/* ===== 4. contato + revisão ===== */}
        {step === 4 && <div>
          <h2 id="man-passo" ref={headRef} tabIndex={-1} className="text-2xl font-semibold tracking-tight outline-none sm:text-[1.75rem]">Seus dados para contato</h2>
          <p className="mt-2 text-st-muted">A Infinity entra em contato pelo telefone/WhatsApp ou pelo e-mail informados. Não pedimos CPF/CNPJ para a avaliação.</p>
          <div className="mt-6 grid gap-5 sm:grid-cols-2">
            <Field label="Nome" error={touched ? cErr.name : undefined} className="sm:col-span-2"><input value={contact.name} onChange={(e) => setContact({ ...contact, name: e.target.value })} autoComplete="name" className={field} /></Field>
            <Field label="WhatsApp / telefone" error={touched ? cErr.phone : undefined}><input value={contact.phone} onChange={(e) => setContact({ ...contact, phone: e.target.value })} inputMode="tel" autoComplete="tel" placeholder="(11) 90000-0000" className={field} /></Field>
            <Field label="E-mail" hint="Para enviarmos a avaliação e você acompanhar a solicitação." error={touched ? cErr.email : undefined}><input value={contact.email} onChange={(e) => setContact({ ...contact, email: e.target.value })} type="email" inputMode="email" autoComplete="email" className={field} /></Field>
          </div>

          <div className="mt-8 rounded-2xl border border-st-line bg-st-surface p-5">
            <h3 className="font-semibold">Confira antes de enviar</h3>
            <dl className="mt-3 grid gap-4 text-sm">
              <Review title="Problema informado" edit={() => go(1)}><ul className="list-disc pl-5">{sum.issues.map((l) => <li key={l}>{l}</li>)}</ul>{sum.details && <p className="mt-1 whitespace-pre-line text-st-muted">“{sum.details}”</p>}</Review>
              <Review title="Painel" edit={() => go(2)}>{sum.panel.join(" · ")}</Review>
              <Review title="Arquivos" edit={() => go(3)}>{sum.photos}</Review>
            </dl>
          </div>
          <p className="mt-4 text-xs text-st-muted">Seus dados são usados só para responder esta solicitação. <Link href="/institucional/privacidade" className="ui-link inline-flex min-h-10 items-center">Privacidade</Link></p>
          <div className="mt-6 grid gap-3">
          <SubmitFeedback error={error} fieldsInvalid={touched && Object.keys(cErr).length > 0} />
          <div className="flex flex-col-reverse gap-3 sm:flex-row sm:justify-between">
            <button type="button" onClick={() => go(3)} className="st-btn text-st-ink hover:bg-st-soft"><ArrowLeft className="h-4 w-4" aria-hidden />Voltar</button>
            <button disabled={sending} className="st-btn st-btn-primary w-full sm:w-auto disabled:opacity-60">{sending ? <><Loader2 className="h-4 w-4 animate-spin" aria-hidden />Enviando…</> : <>Solicitar avaliação<ArrowRight className="st-shift h-4 w-4" aria-hidden /></>}</button>
          </div>
          </div>
        </div>}
      </form>

      {/* ===== resumo lateral (desktop) ===== */}
      <aside aria-label="Resumo da solicitação" className="hidden lg:block">
        <div className="sticky top-28 rounded-2xl border border-st-line bg-st-surface p-5 text-sm">
          <p className="font-semibold">Sua solicitação</p>
          <p className="mt-3 text-xs font-semibold uppercase tracking-[0.12em] text-st-muted">Problema</p>
          {sum.issues.length ? <ul className="mt-1 space-y-0.5">{sum.issues.map((l) => <li key={l} className="flex gap-1.5"><Check className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden />{l}</li>)}</ul> : <p className="mt-1 text-st-muted">Nada marcado ainda.</p>}
          <p className="mt-3 text-xs font-semibold uppercase tracking-[0.12em] text-st-muted">Painel</p><p className="mt-1">{sum.panel.join(" · ")}</p>
          <p className="mt-3 text-xs font-semibold uppercase tracking-[0.12em] text-st-muted">Fotos</p><p className="mt-1">{sum.photos}</p>
        </div>
      </aside>
    </div>
  </section>);
}

function Nav({ back, next, skip, nextLabel = "Continuar" }: { back: () => void; next: () => void; skip?: string; nextLabel?: string }) {
  return (<div className="mt-8 flex flex-col-reverse gap-3 sm:flex-row sm:items-center sm:justify-between">
    <button type="button" onClick={back} className="st-btn text-st-ink hover:bg-st-soft"><ArrowLeft className="h-4 w-4" aria-hidden />Voltar</button>
    <button type="button" onClick={next} className="st-btn st-btn-primary w-full sm:w-auto">{skip ?? nextLabel}<ArrowRight className="st-shift h-4 w-4" aria-hidden /></button>
  </div>);
}

function Field({ label, hint, error, className, children }: { label: string; hint?: string; error?: string; className?: string; children: React.ReactElement<React.InputHTMLAttributes<HTMLInputElement>> }) {
  const id = useId(); const errId = `${id}-e`; const hintId = `${id}-h`;
  // erro e dica ficam associados ao campo (leitor de tela anuncia junto com o rótulo)
  const child = cloneElement(children, { id, "aria-invalid": error ? true : undefined, "aria-describedby": [hint ? hintId : "", error ? errId : ""].filter(Boolean).join(" ") || undefined });
  return (<div className={className}><label htmlFor={id} className="block text-sm font-medium">{label}</label>{child}
    {hint && <p id={hintId} className="mt-1 text-xs text-st-muted">{hint}</p>}
    {error && <p id={errId} className="mt-1 text-sm text-amber-700 dark:text-amber-300">{error}</p>}</div>);
}

function Review({ title, edit, children }: { title: string; edit: () => void; children: React.ReactNode }) {
  return (<div className="grid gap-1 border-t border-st-line pt-3 first:border-t-0 first:pt-0">
    <div className="flex items-center justify-between gap-3"><dt className="text-xs font-semibold uppercase tracking-[0.12em] text-st-muted">{title}</dt>
      <button type="button" onClick={edit} className="inline-flex min-h-10 items-center gap-1 text-sm text-st-muted hover:text-st-ink"><Pencil className="h-3.5 w-3.5" aria-hidden />Alterar</button></div>
    <dd>{children}</dd></div>);
}
