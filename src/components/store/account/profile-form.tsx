"use client";
import { useActionState, useState } from "react";
import { Check, Loader2 } from "lucide-react";
import { saveProfileAction, type ProfileState } from "@/app/(storefront)/minha-conta/dados/actions";
import { formatPhone } from "@/modules/checkout/checkout-request";
import { useKeepForm } from "../../use-keep-form";

export function ProfileForm({ name, phone, email }: { name: string; phone: string | null; email: string }) {
  const [state, action, pending] = useActionState<ProfileState, FormData>(saveProfileAction, {});
  const form = useKeepForm(!!state.error);
  const [tel, setTel] = useState(formatPhone(phone ?? ""));
  const input = "mt-1.5 h-12 w-full rounded-xl border border-st-line bg-st-surface px-3.5 text-[0.95rem] outline-none focus:border-st-ink aria-[invalid=true]:border-amber-600";
  return (<form ref={form} action={action} className="grid gap-5 sm:grid-cols-2">
    <label className="block text-sm font-medium sm:col-span-2">Nome
      <input name="name" defaultValue={name} autoComplete="name" maxLength={120} aria-invalid={state.field === "name" || undefined} className={input} /></label>
    <label className="block text-sm font-medium">Telefone / WhatsApp <span className="font-normal text-st-muted">(opcional)</span>
      <input name="phone" value={tel} onChange={(e) => setTel(formatPhone(e.target.value))} type="tel" inputMode="tel" autoComplete="tel-national" aria-invalid={state.field === "phone" || undefined} className={input} /></label>
    <div className="block text-sm font-medium">E-mail
      <p className="mt-1.5 flex h-12 items-center rounded-xl bg-st-soft px-3.5 text-[0.95rem] font-normal">{email}</p>
      <p className="mt-1 text-xs font-normal text-st-muted">O e-mail identifica a conta e os pedidos; para trocá-lo, fale com o atendimento.</p></div>
    <div className="sm:col-span-2" aria-live="polite">
      {state.error && <p role="alert" className="mb-3 rounded-xl bg-amber-50 px-3.5 py-2.5 text-sm text-amber-900 dark:bg-amber-950 dark:text-amber-200">{state.error}</p>}
      {state.ok && <p className="mb-3 inline-flex items-center gap-2 text-sm font-medium"><Check className="h-4 w-4" aria-hidden />Dados salvos.</p>}
      <button disabled={pending} className="st-btn st-btn-primary min-h-12 w-full sm:w-auto disabled:opacity-60">{pending && <Loader2 className="h-4 w-4 animate-spin" aria-hidden />}Salvar dados</button>
    </div>
  </form>);
}
