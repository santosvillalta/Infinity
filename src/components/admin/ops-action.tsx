"use client";
import { useId, useState } from "react";
import { useFormStatus } from "react-dom";
import type { AdminActionKey } from "@config/admin-actions";
import { Button } from "./ui";
import { ImpactPanel, isIrreversible } from "./impact-panel";

export type PreviewRow = { label: string; before: string; after: string };

function Submit({ label, armed, danger }: { label: string; armed: boolean; danger?: boolean }) {
  const { pending } = useFormStatus();
  return <Button type="submit" size="sm" variant={danger ? "danger" : "primary"} disabled={!armed || pending} aria-disabled={!armed || pending}>
    {pending ? "Enviando…" : label}</Button>;
}

/**
 * Ação operacional SENSÍVEL do painel (Etapa 25; barreiras 26A.5): mostra o que vai mudar (ANTES → DEPOIS, valores vindos
 * do SERVIDOR), a CLASSE da ação e se é reversível (`actionKey` → `config/admin-actions.ts`), exige confirmação explícita
 * ("Entendi") e, se IRREVERSÍVEL, uma segunda confirmação. Trava o botão enquanto envia (clique duplo). Sem hover nem
 * window.confirm; teclado/leitor de tela funcionam. A garantia real (permissão, lock, idempotência) continua no servidor.
 */
export function OpsAction({ action, title, description, preview, warning, submitLabel, danger, children, defaultOpen = false, actionKey }: {
  action: (fd: FormData) => void | Promise<void>; title: string; description?: string; preview?: PreviewRow[]; warning?: string;
  submitLabel: string; danger?: boolean; children?: React.ReactNode; defaultOpen?: boolean; actionKey?: AdminActionKey;
}) {
  const [armed, setArmed] = useState(false); const [irrevOk, setIrrevOk] = useState(false);
  const id = useId();
  const irreversible = actionKey ? isIrreversible(actionKey) : false;
  return (
    <details className="group rounded-xl border border-ad-line bg-ad-raised p-3" open={defaultOpen}>
      <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 text-sm font-semibold sm:min-h-9">
        <span>{title}</span><span aria-hidden className="text-ad-muted transition-transform group-open:rotate-90 motion-reduce:transition-none">›</span>
      </summary>
      <form action={action} className="mt-3 grid gap-3 text-sm">
        {description && <p className="text-ad-ink-2">{description}</p>}
        {children}
        {preview && preview.length > 0 && (
          <div className="overflow-x-auto"><table className="w-full min-w-[18rem] text-left text-xs" aria-label="O que vai mudar">
            <thead><tr className="text-ad-muted"><th scope="col" className="py-1 font-medium">O que muda</th><th scope="col" className="py-1 font-medium">Antes</th><th scope="col" className="py-1 font-medium">Depois</th></tr></thead>
            <tbody>{preview.map((p) => <tr key={p.label} className="border-t border-ad-line"><td className="py-1">{p.label}</td><td className="py-1 tabular-nums">{p.before}</td><td className="py-1 font-semibold tabular-nums">{p.after}</td></tr>)}</tbody>
          </table></div>)}
        {/* L7 (revisão do #124): aqui o "Entendi" vem logo depois — o impacto fica sempre aberto */}
        {actionKey && <ImpactPanel action={actionKey} sempreAberto />}
        {warning && <p className="rounded-lg bg-ad-warning-bg p-2 text-ad-warning" role="note">{warning}</p>}
        <label htmlFor={id} className="flex min-h-11 items-center gap-2 sm:min-h-0">
          <input id={id} type="checkbox" className="size-5" checked={armed} onChange={(e) => setArmed(e.target.checked)} /> Entendi o que vai mudar
        </label>
        {irreversible && <label htmlFor={`${id}-i`} className="flex min-h-11 items-center gap-2 font-medium text-ad-danger sm:min-h-0">
          <input id={`${id}-i`} type="checkbox" className="size-5" checked={irrevOk} onChange={(e) => setIrrevOk(e.target.checked)} /> Sei que esta ação NÃO pode ser desfeita
        </label>}
        <div><Submit label={submitLabel} armed={armed && (!irreversible || irrevOk)} danger={danger} /></div>
      </form>
    </details>
  );
}
