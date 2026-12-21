"use client";
import { useActionState } from "react";
import { Button, Feedback, FieldLabel, Input, Select } from "./ui";
import type { UnlockState } from "@/app/(admin)/admin/atendimento/codigos/actions";
import type { StepUpView } from "@/modules/auth/step-up";
import { StepUpField } from "./step-up-field";
import { useKeepForm } from "../use-keep-form";

/** R-88 — formulário "Liberar códigos deste e-mail": confirmação antes de enviar; o resultado fica na tela (não na URL). */
export function UnlockCodesForm({ action, purposes, stepUp }: { action: (s: UnlockState, fd: FormData) => Promise<UnlockState>; purposes: { value: string; label: string }[]; stepUp: StepUpView }) {
  const [state, formAction, pending] = useActionState(action, {});
  const form = useKeepForm(!!state.error);
  return (
    <form ref={form} action={formAction} key={state.ok ? state.at : "form"} className="grid gap-4">
      {state.error && <Feedback kind="error">{state.error}</Feedback>}
      {state.ok && state.message && <Feedback kind="success">{state.message}</Feedback>}
      <div className="grid gap-4 sm:grid-cols-2">
        <FieldLabel label="E-mail do cliente"><Input name="email" type="email" inputMode="email" autoComplete="off" spellCheck={false} required placeholder="nome@exemplo.com" /></FieldLabel>
        <FieldLabel label="Qual código" hint="Na dúvida, “Todas”: também libera o envio de códigos novos.">
          <Select name="purpose" defaultValue="all">
            <option value="all">Todas as finalidades</option>
            {purposes.map((p) => <option key={p.value} value={p.value}>{p.label}</option>)}
          </Select>
        </FieldLabel>
      </div>
      <label className="flex min-h-11 items-start gap-3 rounded-lg border border-ad-line bg-ad-subtle p-3 text-sm">
        <input type="checkbox" name="confirmed" value="1" required data-once className="mt-0.5 h-5 w-5 shrink-0" />
        <span>O próprio cliente pediu a liberação e eu conferi a identidade dele (por exemplo, pelo WhatsApp, com os dados do pedido).</span>
      </label>
      <StepUpField stepUp={stepUp} id="su-liberar" />
      <div>
        <Button type="submit" disabled={pending}
          onClick={(e) => { if (!window.confirm("Liberar os códigos deste e-mail? As tentativas erradas e os códigos já enviados serão apagados. Se incluir “Confirmar cadastro”, o cadastro em andamento é encerrado.")) e.preventDefault(); }}>
          {pending ? "Liberando…" : "Liberar códigos deste e-mail"}
        </Button>
      </div>
    </form>
  );
}
