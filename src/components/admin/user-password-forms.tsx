"use client";
import { useActionState } from "react";
import { Button, Input, FieldLabel, Feedback } from "./ui";
import type { PasswordState } from "@/app/(admin)/admin/usuarios/actions";
import type { StepUpView } from "@/modules/auth/step-up";
import { StepUpField } from "./step-up-field";
import { useKeepForm } from "../use-keep-form";

/** Mostra a senha provisória uma única vez, com orientação. Some ao recarregar a página. */
function TemporaryPassword({ s }: { s: PasswordState }) {
  if (s.error) return <Feedback kind="error">{s.error}</Feedback>;
  if (!s.temporaryPassword) return null;
  return (
    <Feedback kind="success">
      <p>{s.ok}</p>
      <p className="mt-2">Senha provisória de <b>{s.forEmail}</b>: <code className="select-all rounded bg-white/60 px-1 font-mono dark:bg-black/30">{s.temporaryPassword}</code></p>
      <p className="mt-1 text-xs">Ela aparece só agora. Entregue-a pessoalmente ou por um canal seguro — não por e-mail aberto.</p>
    </Feedback>
  );
}

export function CreateUserForm({ action, roles, stepUp }: { action: (s: PasswordState, fd: FormData) => Promise<PasswordState>; roles: { code: string; label: string; description: string }[]; stepUp: StepUpView }) {
  const [state, formAction, pending] = useActionState(action, {});
  const form = useKeepForm(!!state.error);
  return (
    <form ref={form} action={formAction} className="space-y-3">
      <TemporaryPassword s={state} />
      <div className="grid gap-3 md:grid-cols-2">
        <FieldLabel label="Nome completo"><Input name="name" required minLength={3} /></FieldLabel>
        <FieldLabel label="E-mail (login)"><Input name="email" type="email" required /></FieldLabel>
      </div>
      <fieldset className="space-y-1"><legend className="text-sm font-medium">Papel</legend>
        {roles.map((r) => <label key={r.code} className="flex items-start gap-2 text-sm"><input type="checkbox" name="roles" value={r.code} className="mt-1 h-4 w-4" /><span><b>{r.label}</b> — {r.description}</span></label>)}
      </fieldset>
      <StepUpField stepUp={stepUp} id="su-novo-usuario" always />
      <Button type="submit" disabled={pending}>{pending ? "Criando…" : "Criar usuário"}</Button>
    </form>
  );
}

export function ResetPasswordForm({ action, userId, email, stepUp }: { action: (s: PasswordState, fd: FormData) => Promise<PasswordState>; userId: string; email: string; stepUp: StepUpView }) {
  const [state, formAction, pending] = useActionState(action, {});
  return (
    <form action={formAction} onSubmit={(e) => { if (!window.confirm(`Gerar nova senha para ${email}? A senha atual deixa de funcionar.`)) e.preventDefault(); }}>
      <input type="hidden" name="userId" value={userId} /><input type="hidden" name="$email" value={email} />
      <TemporaryPassword s={state} />
      <div className="mb-2"><StepUpField stepUp={stepUp} id={`su-senha-${userId}`} always /></div>
      <Button size="sm" variant="secondary" type="submit" disabled={pending}>Gerar nova senha</Button>
    </form>
  );
}
