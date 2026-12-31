"use client";
import { useState } from "react";
import { Button, Textarea } from "@/components/admin/ui";
import { SHARE_MESSAGE, whatsappHref } from "@/modules/shared-cart/share-message";

/** Copia um texto (link, e-mail). Sem permissão de área de transferência, mostra o texto para copiar à mão. */
export function CopyButton({ link, label = "Copiar link", done: doneText = "Link copiado", size = "sm" }: { link: string; label?: string; done?: string; size?: "sm" | "md" }) {
  const [done, setDone] = useState(false);
  return (<>
    <Button type="button" variant="secondary" size={size} onClick={async () => { try { await navigator.clipboard.writeText(link); setDone(true); setTimeout(() => setDone(false), 2500); } catch { window.prompt(`${label}:`, link); } }}>
      {done ? "Copiado!" : label}</Button>
    <span className="sr-only" role="status">{done ? doneText : ""}</span>
  </>);
}

export function ShareMessage({ link }: { link: string }) {
  const [message, setMessage] = useState(SHARE_MESSAGE);
  return (<div className="grid gap-3">
    <label className="grid gap-1 text-sm font-medium">Mensagem
      <Textarea rows={3} value={message} onChange={(e) => setMessage(e.target.value)} /></label>
    <code className="break-all rounded-md bg-ad-subtle px-2 py-1 text-sm">{link}</code>
    <div className="flex flex-wrap gap-2">
      <CopyButton link={link} />
      <a className="inline-flex min-h-10 items-center rounded-lg bg-emerald-700 px-4 text-sm font-medium text-white" href={whatsappHref(link, message)} target="_blank" rel="noopener noreferrer">WhatsApp</a>
    </div>
  </div>);
}
