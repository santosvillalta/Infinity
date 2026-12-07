"use client";
import { useId, useState } from "react";
import { WhatsAppIcon } from "@/components/store/whatsapp-icon";

/**
 * Link do WhatsApp (só com número configurado) com mensagem GENÉRICA por padrão. Incluir contexto — número do pedido
 * ou sintomas — só se o cliente marcar, e o texto exato aparece antes. Nunca vai nome, e-mail, telefone, endereço, código
 * de acesso ou foto. Nada abre sozinho: é um link comum que o cliente aciona.
 */
export function WhatsAppChoice({ url, generic, withContext, contextLabel, className = "st-btn st-btn-secondary" }: {
  url: string; generic: string; withContext: string; contextLabel: string; className?: string;
}) {
  const [include, setInclude] = useState(false);
  const id = useId();
  const text = include ? withContext : generic;
  return (<div className="grid gap-2 text-left">
    <a href={`${url}?text=${encodeURIComponent(text)}`} target="_blank" rel="noopener noreferrer" aria-describedby={`${id}-t`} className={className}>
      <WhatsAppIcon className="h-4 w-4" />Falar no WhatsApp</a>
    <label className="inline-flex min-h-10 cursor-pointer items-start gap-2.5 text-sm">
      <input type="checkbox" checked={include} onChange={(e) => setInclude(e.target.checked)} className="mt-0.5 h-5 w-5 shrink-0 accent-[var(--st-ink)]" />
      <span>{contextLabel}</span></label>
    <p id={`${id}-t`} className="text-xs text-st-muted">Mensagem que será aberta no WhatsApp: “{text}”</p>
  </div>);
}
