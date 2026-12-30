"use client";
import { useId, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { FileText, ImageIcon, Loader2, Paperclip, Send, X } from "lucide-react";
import { compressPhoto } from "@/components/store/maintenance/photo-compress";
import { brand } from "@config/brand-text";

/**
 * Atendimento do cliente (Etapa 26) — formulários. Envio para `/api/suporte` (mesma origem; o servidor revalida tudo).
 *  - Idempotência: a chave nasce ao abrir o formulário e só muda depois de um envio BEM-SUCEDIDO — clique duplo, retry
 *    ou timeout reenviam a MESMA chave e o servidor devolve o mesmo atendimento/mensagem.
 *  - Falha: o texto e os arquivos FICAM na tela (nada é limpo sem persistência confirmada).
 *  - Fotos grandes são comprimidas no navegador (≤1600 px JPEG, sem EXIF) só para caber; o servidor valida de novo.
 *  - Estado anunciado por aria-live; botões ≥ 44 px; nada depende de hover.
 */
const ACCEPT = "image/jpeg,image/png,image/webp,application/pdf,.jpg,.jpeg,.png,.webp,.pdf";
/** UUID v4 com getRandomValues (existe também fora de HTTPS, ao contrário de randomUUID). Não é segredo — só chave de idempotência. */
function newKey() {
  const b = crypto.getRandomValues(new Uint8Array(16)); b[6] = (b[6] & 0x0f) | 0x40; b[8] = (b[8] & 0x3f) | 0x80;
  const h = [...b].map((x) => x.toString(16).padStart(2, "0")).join("");
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}
const sizeText = (n: number) => (n >= 1024 * 1024 ? `${(n / 1024 / 1024).toFixed(1).replace(".", ",")} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);

type Limits = { maxFiles: number; maxBytes: number; maxChars: number };

async function prepare(f: File, maxBytes: number): Promise<{ blob: Blob; name: string }> {
  // foto grande demais para o limite: comprime (vira JPEG); PDF e fotos pequenas vão como estão
  if (f.type.startsWith("image/") && f.size > Math.min(maxBytes, 1.5 * 1024 * 1024)) {
    const blob = await compressPhoto(f);
    return { blob, name: `${f.name.replace(/\.[^.]*$/, "") || "foto"}.jpg` };
  }
  return { blob: f, name: f.name };
}

function Composer({ limits, label, submitLabel, placeholder, build, onDone, disabled, endpoint = "/api/suporte", allowFiles = true }: {
  limits: Limits; label: string; submitLabel: string; placeholder?: string; disabled?: boolean;
  build: (fd: FormData, key: string) => void; onDone: (body: Record<string, unknown>) => void;
  /** "Falar com o cliente": a resposta pela página do pedido/orçamento vai para a rota da própria página (só texto) */
  endpoint?: string; allowFiles?: boolean;
}) {
  const [text, setText] = useState(""); const [files, setFiles] = useState<File[]>([]);
  const [pending, setPending] = useState(false); const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [key, setKey] = useState(newKey);
  const id = useId(); const input = useRef<HTMLInputElement>(null);
  const addFiles = (list: FileList | null) => {
    if (!list) return;
    const next = [...files, ...[...list]].slice(0, limits.maxFiles);
    if (files.length + list.length > limits.maxFiles) setMsg({ ok: false, text: `Até ${limits.maxFiles} arquivos por mensagem.` });
    setFiles(next); if (input.current) input.current.value = "";
  };
  const submit = async () => {
    if (pending) return;
    if (text.trim().length < 2) { setMsg({ ok: false, text: "Escreva sua mensagem antes de enviar." }); return; }
    setPending(true); setMsg(null);
    try {
      const fd = new FormData();
      build(fd, key); fd.set("message", text);
      for (const f of files) {
        const p = await prepare(f, limits.maxBytes);
        if (p.blob.size > limits.maxBytes) throw new Error(`“${f.name}” passa de ${sizeText(limits.maxBytes)}. Escolha um arquivo menor.`);
        fd.append("files", p.blob, p.name);
      }
      const res = await fetch(endpoint, { method: "POST", body: fd });
      const body = (await res.json().catch(() => ({}))) as Record<string, unknown>;
      if (res.ok && body.ok) { setText(""); setFiles([]); setKey(newKey()); onDone(body); }
      else setMsg({ ok: false, text: String(body.error ?? "Não foi possível enviar agora. Sua mensagem continua aqui — tente de novo.") });
    } catch (e) {
      setMsg({ ok: false, text: (e as Error)?.message || "Sem conexão. Sua mensagem continua aqui — tente de novo." });
    } finally { setPending(false); }
  };
  return (<form onSubmit={(e) => { e.preventDefault(); void submit(); }} className="grid gap-3" aria-busy={pending}>
    <div>
      <label htmlFor={`${id}-m`} className="text-sm font-medium">{label}</label>
      <textarea id={`${id}-m`} name="message" value={text} onChange={(e) => setText(e.target.value.slice(0, limits.maxChars))} maxLength={limits.maxChars} rows={5} disabled={disabled}
        aria-describedby={`${id}-h`} placeholder={placeholder}
        className="mt-1.5 w-full rounded-xl border border-st-line bg-st-surface px-3.5 py-3 text-base outline-none focus:border-st-ink focus-visible:ring-2 focus-visible:ring-st-ink/20 sm:text-sm" />
      <p id={`${id}-h`} className="mt-1 flex flex-wrap justify-between gap-2 text-xs text-st-muted"><span>Não envie senhas, dados de cartão ou códigos de acesso.</span><span className="tabular-nums">{text.length}/{limits.maxChars}</span></p>
    </div>
    {allowFiles && <div>
      <label htmlFor={`${id}-f`} className={`st-btn st-btn-secondary min-h-11 cursor-pointer text-sm ${pending || files.length >= limits.maxFiles ? "pointer-events-none opacity-60" : ""}`}>
        <Paperclip className="h-4 w-4" aria-hidden />Anexar arquivo</label>
      <input ref={input} id={`${id}-f`} type="file" accept={ACCEPT} multiple className="sr-only" disabled={pending || files.length >= limits.maxFiles} onChange={(e) => addFiles(e.target.files)} />
      <p className="mt-1 text-xs text-st-muted">Opcional · JPG, PNG, WebP ou PDF · até {limits.maxFiles} arquivos de {sizeText(limits.maxBytes)}. Vídeo não é aceito.</p>
      {files.length > 0 && <ul className="mt-2 grid gap-2" aria-label="Arquivos escolhidos">{files.map((f, n) => (
        <li key={`${f.name}-${n}`} className="flex min-w-0 items-center gap-2 rounded-lg border border-st-line px-3 py-2 text-sm">
          {f.type === "application/pdf" ? <FileText className="h-4 w-4 shrink-0" aria-hidden /> : <ImageIcon className="h-4 w-4 shrink-0" aria-hidden />}
          <span className="min-w-0 flex-1 break-all">{f.name}</span><span className="shrink-0 text-xs text-st-muted tabular-nums">{sizeText(f.size)}</span>
          <button type="button" onClick={() => setFiles(files.filter((_, i) => i !== n))} disabled={pending} aria-label={`Remover ${f.name}`}
            className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-full hover:bg-st-soft"><X className="h-4 w-4" aria-hidden /></button></li>))}</ul>}
    </div>}
    <div aria-live="polite" className="empty:hidden">{msg && <p role={msg.ok ? "status" : "alert"} className={`rounded-xl px-3.5 py-2.5 text-sm ${msg.ok ? "bg-st-soft" : "bg-amber-50 text-amber-950 dark:bg-amber-950 dark:text-amber-100"}`}>{msg.text}</p>}</div>
    <div><button type="submit" disabled={pending || disabled} className="st-btn st-btn-primary min-h-12 w-full whitespace-normal text-center disabled:opacity-60 sm:w-auto">
      {pending ? <Loader2 className="h-4 w-4 shrink-0 animate-spin motion-reduce:animate-none" aria-hidden /> : <Send className="h-4 w-4 shrink-0" aria-hidden />}{pending ? "Enviando…" : submitLabel}</button></div>
  </form>);
}

type Category = { code: string; label: string; needsOrder: boolean };
type OrderOpt = { number: string; label: string; hasReturn: boolean };
type Intent = { code: string; label: string; hint: string };

const choice = (on: boolean) => `flex min-h-12 cursor-pointer items-center gap-3 rounded-xl border px-3.5 text-sm transition-colors ${on ? "border-st-ink bg-st-soft font-medium" : "border-st-line bg-st-surface hover:border-st-line-strong"}`;

/**
 * NOVA CONVERSA (26A.2): COMO PODEMOS AJUDAR (tipo) → SOBRE O QUÊ (assunto) → pedido, quando faz sentido → MENSAGEM →
 * anexo opcional. O navegador só envia códigos permitidos (tipo, assunto, número do pedido); prioridade, situação e relógio
 * são sempre do servidor. Etapas aparecem conforme as anteriores são respondidas (sem formulário enorme).
 */
export function NewSupportCase({ intents, categories, orders, initial, limits }: { intents: Intent[]; categories: Category[]; orders: OrderOpt[];
  initial: { intent?: string; category?: string; order?: string; aboutReturn?: boolean }; limits: Limits }) {
  const router = useRouter(); const id = useId();
  const [intent, setIntent] = useState(initial.intent && intents.some((i) => i.code === initial.intent) ? initial.intent : "");
  const [category, setCategory] = useState(initial.category && categories.some((c) => c.code === initial.category) ? initial.category : "");
  const [order, setOrder] = useState(initial.order && orders.some((o) => o.number === initial.order) ? initial.order : "");
  const cat = categories.find((c) => c.code === category);
  const aboutReturn = !!initial.aboutReturn && !!order && order === initial.order;
  const needOrder = !!cat?.needsOrder && !order;
  const showOrder = !!category && category !== "maintenance";
  const n = (k: "cat" | "order" | "msg") => k === "cat" ? 2 : k === "order" ? 3 : showOrder ? 4 : 3;
  return (<div className="grid gap-7">
    <fieldset>
      <legend className="text-base font-semibold">1. Como podemos ajudar?</legend>
      <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-3">{intents.map((i) => (
        <label key={i.code} className={`${choice(intent === i.code)} min-h-16 items-start py-3`}>
          <input type="radio" name={`${id}-tipo`} value={i.code} checked={intent === i.code} onChange={() => setIntent(i.code)} className="mt-0.5 h-4 w-4 shrink-0" />
          <span><span className="block font-semibold">{i.label}</span><span className="block text-xs font-normal text-st-muted">{i.hint}</span></span></label>))}</div>
    </fieldset>
    {(intent || category) && <fieldset>
      <legend className="text-base font-semibold">{n("cat")}. Sobre o quê?</legend>
      <div className="mt-3 grid grid-cols-1 gap-2 min-[380px]:grid-cols-2 sm:grid-cols-3">{categories.map((c) => (
        <label key={c.code} className={choice(category === c.code)}>
          <input type="radio" name={`${id}-cat`} value={c.code} checked={category === c.code} onChange={() => setCategory(c.code)} className="h-4 w-4 shrink-0" />{c.label}</label>))}</div>
    </fieldset>}
    {showOrder && <div>
      <label htmlFor={`${id}-o`} className="text-base font-semibold">{n("order")}. Pedido relacionado {cat?.needsOrder ? "" : <span className="text-sm font-normal text-st-muted">(opcional)</span>}</label>
      {orders.length ? <select id={`${id}-o`} value={order} onChange={(e) => setOrder(e.target.value)} aria-invalid={needOrder || undefined}
        className="mt-2 block min-h-12 w-full rounded-xl border border-st-line bg-st-surface px-3.5 text-base outline-none focus:border-st-ink sm:max-w-md sm:text-sm">
        <option value="">{cat?.needsOrder ? "Escolha o pedido" : "Nenhum pedido específico"}</option>
        {orders.map((o) => <option key={o.number} value={o.number}>{o.label}</option>)}</select>
        : <p className="mt-2 text-sm text-st-muted">Você ainda não tem pedidos na conta.</p>}
      {needOrder && <p className="mt-1 text-sm text-amber-800 dark:text-amber-300">Para este assunto, escolha o pedido.</p>}
      {orders.length > 0 && <p className="mt-1 text-xs text-st-muted">Não achou um pedido mais antigo? Abra a página dele em “Meus pedidos” e use “Preciso de ajuda com este pedido”.</p>}
      {aboutReturn && <p className="mt-2 rounded-lg bg-st-soft px-3 py-2 text-sm">Sobre a devolução deste pedido. Isto é uma conversa — não cria outra devolução nem muda a atual.</p>}
    </div>}
    {intent && category === "maintenance" && <p className="rounded-xl bg-st-soft p-4 text-sm">Para pedir avaliação de um painel com sintomas e fotos, use o <a href="/manutencao" className="ui-link">fluxo de manutenção</a>. Aqui você pode tirar dúvidas gerais.</p>}
    {category && !intent && <p className="rounded-xl bg-st-soft p-3 text-sm" role="status">Escolha acima se é uma dúvida, um problema ou uma reclamação para escrever a mensagem.</p>}
    {intent && category && <div>
      <p className="mb-2 text-base font-semibold">{n("msg")}. Mensagem</p>
      <Composer limits={limits} label="Sua mensagem" submitLabel="Enviar mensagem" disabled={needOrder}
        placeholder="Escreva sua mensagem… Ex.: o rastreio não atualiza desde segunda-feira."
        build={(fd, key) => { fd.set("action", "create"); fd.set("intent", intent); fd.set("category", category); fd.set("createKey", key); if (order && category !== "maintenance") fd.set("orderNumber", order); if (aboutReturn) fd.set("aboutReturn", "1"); }}
        onDone={(b) => router.push(`/minha-conta/suporte/${String(b.number)}?enviado=1`)} />
    </div>}
  </div>);
}

/**
 * "TIRE SUA DÚVIDA SOBRE ESTE PRODUTO" (PR 1): o produto já vem escolhido (cartão acima, montado pelo servidor) — o cliente só escreve.
 * O navegador manda só o SLUG; assunto ("Produto") e tipo ("Dúvida") são do servidor.
 */
export function NewProductQuestion({ productSlug, limits }: { productSlug: string; limits: Limits }) {
  const router = useRouter();
  return (<Composer limits={limits} label="Sua dúvida" submitLabel="Enviar dúvida"
    placeholder="Ex.: Essa peça serve no meu painel P5 com controlador modelo X? Se puder, anexe uma foto da etiqueta da peça que você tem."
    build={(fd, key) => { fd.set("action", "create"); fd.set("intent", "question"); fd.set("category", "product"); fd.set("productSlug", productSlug); fd.set("createKey", key); }}
    onDone={(b) => router.push(`/minha-conta/suporte/${String(b.number)}?enviado=1`)} />);
}

/**
 * "Falar com o cliente": resposta pela página do PEDIDO ou da consulta do ORÇAMENTO (quem chega com o código). A rota da página
 * confere o acesso de novo (cookie assinado / conta dona / sessão da consulta); o navegador só manda o texto e a chave.
 */
export function ReplyToEntity({ endpoint, fields, maxChars }: { endpoint: string; fields: Record<string, string>; maxChars: number }) {
  const router = useRouter(); const [done, setDone] = useState<string | null>(null);
  return (<div>
    <div aria-live="polite" className="empty:hidden">{done && <p role="status" className="mb-3 rounded-xl bg-st-soft px-3.5 py-2.5 text-sm">{done}</p>}</div>
    <Composer limits={{ maxFiles: 0, maxBytes: 0, maxChars }} allowFiles={false} endpoint={endpoint} label="Sua resposta" placeholder="Escreva sua resposta…" submitLabel="Enviar resposta"
      build={(fd, key) => { for (const [k, v] of Object.entries(fields)) fd.set(k, v); fd.set("clientKey", key); }}
      onDone={(b) => { setDone(b.duplicate ? "Esta resposta já tinha sido enviada — nada foi repetido." : `Resposta enviada. A equipe ${brand.name} vai responder aqui.`); router.refresh(); }} />
  </div>);
}

/** Resposta na PRÓPRIA conversa. Resolvida → responder reabre (e o texto avisa). */
export function ReplyToCase({ caseNumber, resolved, limits }: { caseNumber: string; resolved: boolean; limits: Limits }) {
  const router = useRouter(); const [done, setDone] = useState<string | null>(null);
  return (<div>
    <div aria-live="polite" className="empty:hidden">{done && <p role="status" className="mb-3 rounded-xl bg-st-soft px-3.5 py-2.5 text-sm">{done}</p>}</div>
    <Composer limits={limits} label="Sua mensagem" placeholder="Escreva sua mensagem…" submitLabel={resolved ? "Enviar e reabrir a conversa" : "Enviar mensagem"}
      build={(fd, key) => { fd.set("action", "reply"); fd.set("caseNumber", caseNumber); fd.set("clientKey", key); }}
      onDone={(b) => { setDone(b.duplicate ? "Esta mensagem já tinha sido enviada — nada foi repetido." : b.reopened ? `Mensagem enviada. A conversa foi reaberta e a equipe ${brand.name} vai responder aqui.` : `Mensagem enviada. A equipe ${brand.name} vai responder aqui.`); router.refresh(); }} />
  </div>);
}