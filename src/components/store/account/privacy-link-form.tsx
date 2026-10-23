"use client";
import { useId, useState, useTransition } from "react";
import { Check } from "lucide-react";
import { cancelDeletionLinkAction, revertEmailLinkAction, type LinkState } from "@/app/(storefront)/conta/actions";
import { ErrorBox, SubmitButton } from "./auth-forms";

/**
 * O botão dos links de e-mail da privacidade (LGPD, PR-L3): cancelar a exclusão (`#cancelar-exclusao-link`) e "não fui eu"
 * (`#nao-fui-eu`). O token vem da página (do link) e volta só no POST.
 */
export function PrivacyLinkForm({ kind, token, label }: { kind: "cancel" | "revert"; token: string; label: string }) {
  const [state, setState] = useState<LinkState | null>(null);
  const [pending, start] = useTransition();
  const errId = useId();
  if (state?.ok) return <p role="status" className="inline-flex items-start gap-2 text-sm font-medium"><Check className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />{state.message}</p>;
  const submit = () => start(async () => setState(await (kind === "cancel" ? cancelDeletionLinkAction(token) : revertEmailLinkAction(token))));
  return (<form id={kind === "cancel" ? "cancelar-exclusao-link" : "nao-fui-eu"} onSubmit={(e) => { e.preventDefault(); submit(); }} noValidate>
    <ErrorBox id={errId} error={state && !state.ok ? state.error : null} />
    <SubmitButton pending={pending} disabled={!!state && !state.ok}>{label}</SubmitButton>
  </form>);
}
