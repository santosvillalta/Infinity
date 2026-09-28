/**
 * Conversa do atendimento (Etapa 26; visual de conversa na 26A.2) — servidor, sem estado. TEXTO SIMPLES: o corpo é
 * renderizado como texto pelo React (escapado), com quebras preservadas; nada vira HTML, Markdown ou link automático.
 * "Você" à direita, "Equipe Infinity" à esquerda — e o AUTOR sempre em texto (lado/cor nunca são a única pista).
 * Conversa assíncrona: não há indicador de "online"/"digitando" (nada de tempo real prometido).
 */
import { FileText } from "lucide-react";
import { dateBR } from "./order-ui";

export type ThreadMessage = { id: string; author: "customer" | "staff" | "system"; authorLabel: string; body: string; at: Date;
  attachments: { id: string; fileName: string; contentType: string; sizeBytes: number; isImage: boolean }[] };

const kb = (n: number) => (n >= 1024 * 1024 ? `${(n / 1024 / 1024).toFixed(1).replace(".", ",")} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);

export function SupportThread({ messages, fileHref }: { messages: ThreadMessage[]; fileHref: (id: string) => string }) {
  return (<ol className="grid gap-4" aria-label="Mensagens do atendimento">{messages.map((m) => {
    if (m.author === "system") return <li key={m.id} className="flex items-center gap-3 text-xs text-st-muted"><span aria-hidden className="h-px flex-1 bg-st-line" /><span className="text-center">{m.body} · {dateBR(m.at, true)}</span><span aria-hidden className="h-px flex-1 bg-st-line" /></li>;
    const mine = m.author === "customer";
    return (<li key={m.id} className={`flex min-w-0 gap-2.5 ${mine ? "flex-row-reverse" : ""}`} data-author={m.author}>
      {!mine && <span aria-hidden className="mt-5 grid h-8 w-8 shrink-0 place-items-center rounded-full bg-st-ink text-sm font-bold text-st-bg">∞</span>}
      <div className={`flex min-w-0 max-w-[88%] flex-col sm:max-w-[80%] ${mine ? "items-end" : "items-start"}`}>
        <p className={`mb-1 flex flex-wrap items-baseline gap-x-2 px-1 text-xs ${mine ? "justify-end" : ""}`}>
          <span className="font-semibold text-st-ink">{m.authorLabel}</span><time className="text-st-muted" dateTime={new Date(m.at).toISOString()}>{dateBR(m.at, true)}</time></p>
        <div className={`min-w-0 max-w-full rounded-2xl border px-4 py-3 ${mine ? "rounded-tr-md border-st-line-strong bg-st-soft" : "rounded-tl-md border-st-line bg-st-surface"}`}>
          <p className="whitespace-pre-wrap break-words text-[0.95rem] leading-relaxed" data-testid="mensagem-texto">{m.body}</p>
          {m.attachments.length > 0 && <ul className="mt-3 grid gap-2" aria-label="Anexos">{m.attachments.map((a) => (<li key={a.id} className="min-w-0">
            <a href={fileHref(a.id)} target={a.isImage ? "_blank" : undefined} rel="noopener" {...(a.isImage ? {} : { download: a.fileName })}
              className="flex min-h-11 min-w-0 items-center gap-3 rounded-xl border border-st-line bg-st-surface px-3 py-2 text-sm hover:border-st-line-strong">
              {a.isImage
                /* eslint-disable-next-line @next/next/no-img-element -- anexo PRIVADO do próprio atendimento, servido pela rota com dono */
                ? <img src={fileHref(a.id)} alt="" className="h-12 w-12 shrink-0 rounded-lg object-cover" loading="lazy" />
                : <FileText className="h-5 w-5 shrink-0" aria-hidden />}
              <span className="min-w-0 flex-1 break-all">{a.fileName}</span>
              <span className="shrink-0 text-xs text-st-muted">{a.isImage ? "Imagem" : "PDF"} · {kb(a.sizeBytes)}</span></a></li>))}</ul>}
        </div>
      </div>
    </li>);
  })}</ol>);
}
