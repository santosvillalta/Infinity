"use client";
import { useId, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Check } from "lucide-react";
import { changePasswordAction, type ChangePasswordState } from "@/app/(storefront)/minha-conta/seguranca/actions";
import { ErrorBox, PASSWORD_HINT, PasswordField, SubmitButton } from "./auth-forms";

export function ChangePasswordForm() {
  const empty = { current: "", password: "", confirm: "" };
  const [v, setV] = useState(empty);
  const [state, setState] = useState<ChangePasswordState | null>(null);
  const [pending, start] = useTransition();
  const router = useRouter(); const errId = useId();
  const err = state && !state.ok ? state : null;
  const bad = (f: string) => !!err && (err.field === f || !err.field);
  const submit = () => start(async () => {
    const r = await changePasswordAction(v);
    setState(r);
    if (r.ok) { setV(empty); router.refresh(); }
  });
  return (<form onSubmit={(e) => { e.preventDefault(); submit(); }} noValidate className="max-w-md">
    <ErrorBox id={errId} error={err?.error ?? null} />
    {state?.ok && <p role="status" className="mb-4 inline-flex items-center gap-2 text-sm font-medium"><Check className="h-4 w-4" aria-hidden />Senha alterada. As sessões em outros aparelhos foram encerradas.</p>}
    <PasswordField label="Senha atual" value={v.current} onChange={(p) => setV({ ...v, current: p })} autoComplete="current-password" error={bad("current")} errId={errId} />
    <PasswordField label="Nova senha" value={v.password} onChange={(p) => setV({ ...v, password: p })} autoComplete="new-password" error={bad("password")} errId={errId} hint={PASSWORD_HINT} />
    <PasswordField label="Confirmar nova senha" value={v.confirm} onChange={(p) => setV({ ...v, confirm: p })} autoComplete="new-password" error={bad("confirm")} errId={errId} />
    <SubmitButton pending={pending} disabled={!v.current || !v.password || !v.confirm}>Alterar senha</SubmitButton>
  </form>);
}
