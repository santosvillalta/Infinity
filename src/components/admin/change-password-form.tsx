"use client";
import { useActionState } from "react";
import { Button, Input, FieldLabel, Feedback } from "./ui";
import type { ChangeState } from "@/app/(admin)/admin/trocar-senha/actions";

export function ChangePasswordForm({ action }: { action: (s: ChangeState, fd: FormData) => Promise<ChangeState> }) {
  const [state, formAction, pending] = useActionState(action, {});
  return (
    <form action={formAction} className="space-y-3">
      {state.error && <Feedback kind="error">{state.error}</Feedback>}
      <FieldLabel label="Senha atual (a provisória que você recebeu)"><Input name="currentPassword" type="password" autoComplete="current-password" required /></FieldLabel>
      <FieldLabel label="Nova senha" hint="Pelo menos 14 caracteres e 3 destes tipos: maiúscula, minúscula, número, símbolo."><Input name="newPassword" type="password" autoComplete="new-password" required minLength={14} /></FieldLabel>
      <FieldLabel label="Confirme a nova senha"><Input name="confirmPassword" type="password" autoComplete="new-password" required minLength={14} /></FieldLabel>
      <Button type="submit" disabled={pending} className="w-full">{pending ? "Salvando…" : "Definir nova senha"}</Button>
    </form>
  );
}
