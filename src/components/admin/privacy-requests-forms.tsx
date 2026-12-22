"use client";
import { useActionState } from "react";
import { Button, Feedback, FieldLabel, Input, Select } from "./ui";
import type { PrivacyRequestState } from "@/app/(admin)/admin/privacidade/actions";
import type { StepUpView } from "@/modules/auth/step-up";
import { StepUpField } from "./step-up-field";
import { useKeepForm } from "../use-keep-form";

type Action = (s: PrivacyRequestState, fd: FormData) => Promise<PrivacyRequestState>;

/** LGPD, PR-L4 — "Registrar pedido": o e-mail vai só no POST; o resultado fica na tela (nunca na URL). */
export function RegisterPrivacyRequestForm({ action, kinds, stepUp, today }: { action: Action; kinds: { value: string; label: string }[]; stepUp: StepUpView; today: string }) {
  const [state, formAction, pending] = useActionState(action, {});
  const form = useKeepForm(!!state.error);
  return (
    <form ref={form} action={formAction} key={state.ok ? state.at : "form"} className="grid gap-4">
      {state.error && <Feedback kind="error">{state.error}</Feedback>}
      {state.ok && state.message && <Feedback kind="success">{state.message}</Feedback>}
      <div className="grid gap-4 sm:grid-cols-3">
        <FieldLabel label="E-mail de quem pediu" hint="Fica guardado só mascarado (a***@…).">
          <Input name="email" type="email" inputMode="email" autoComplete="off" spellCheck={false} required placeholder="nome@exemplo.com" />
        </FieldLabel>
        <FieldLabel label="O que a pessoa pediu">
          <Select name="kind" required defaultValue="">
            <option value="" disabled>Escolha…</option>
            {kinds.map((k) => <option key={k.value} value={k.value}>{k.label}</option>)}
          </Select>
        </FieldLabel>
        <FieldLabel label="Recebido em" hint="O prazo de 15 dias conta desta data.">
          <Input name="receivedAt" type="date" max={today} min="2026-01-01" defaultValue={today} required />
        </FieldLabel>
      </div>
      <StepUpField stepUp={stepUp} id="su-privacidade-registrar" />
      <div><Button type="submit" disabled={pending}>{pending ? "Registrando…" : "Registrar pedido"}</Button></div>
    </form>
  );
}

/** Mudar a situação de UM pedido (fechado não reabre: o servidor recusa). */
export function PrivacyRequestStatusForm({ action, id, number, options, stepUp }: { action: Action; id: string; number: number; options: { value: string; label: string }[]; stepUp: StepUpView }) {
  const [state, formAction, pending] = useActionState(action, {});
  const form = useKeepForm(!!state.error);
  return (
    <form ref={form} action={formAction} className="grid gap-2">
      {state.error && <Feedback kind="error">{state.error}</Feedback>}
      {state.ok && state.message && <Feedback kind="success">{state.message}</Feedback>}
      <input type="hidden" name="id" value={id} />
      <div className="flex flex-wrap items-end gap-2">
        <FieldLabel label={`Nova situação do LGPD-${number}`} className="min-w-[12rem] flex-1">
          <Select name="status" required defaultValue="">
            <option value="" disabled>Escolha…</option>
            {options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
          </Select>
        </FieldLabel>
        <StepUpField stepUp={stepUp} id={`su-privacidade-${number}`} />
        <Button type="submit" variant="secondary" disabled={pending}>{pending ? "Salvando…" : "Salvar situação"}</Button>
      </div>
    </form>
  );
}
