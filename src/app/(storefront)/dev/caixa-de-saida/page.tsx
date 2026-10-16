import { notFound } from "next/navigation";
import { env } from "@config/env";
import { isProductionRuntime } from "@/lib/runtime-guard";
import { readOutbox } from "@/integrations/email/outbox/outbox-sender";

export const dynamic = "force-dynamic";
export const metadata = { title: "Caixa de saída (teste)", robots: { index: false, follow: false } };

/** SÓ desenvolvimento/prévia com EMAIL_TRANSPORT=outbox: lê os e-mails gravados localmente (ex.: código de acesso). 404 em qualquer outro caso. */
export default function DevOutbox() {
  if (isProductionRuntime() || env.EMAIL_TRANSPORT !== "outbox") notFound();
  const msgs = readOutbox(20);
  return (<div className="mx-auto max-w-3xl">
    <p className="mb-2 inline-block rounded-full bg-amber-100 px-3 py-1 text-xs font-semibold text-amber-950">Ambiente de teste — nada aqui é enviado de verdade</p>
    <h1 className="text-2xl font-semibold">Caixa de saída local</h1>
    <p className="mt-1 text-sm text-st-muted">Últimos {msgs.length} e-mails (mais novos primeiro). Atualize a página para ver novos.</p>
    <ul className="mt-6 grid gap-3">{msgs.map((m) => (<li key={m.id} className="rounded-2xl border border-st-line bg-st-surface p-4 text-sm">
      <p className="text-xs text-st-muted">{new Date(m.at).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo" })} · para {m.to}</p>
      <p className="mt-1 font-semibold">{m.subject}</p>
      <p className="mt-1"><a className="underline" href={`/dev/caixa-de-saida/${m.id}`} target="_blank" rel="noopener noreferrer">Ver como o cliente vê (HTML)</a></p>
      <details className="mt-2"><summary className="cursor-pointer text-xs text-st-muted">Versão texto</summary><pre className="mt-2 whitespace-pre-wrap font-sans">{m.text}</pre></details></li>))}</ul>
  </div>);
}
