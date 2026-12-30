"use client";
import { useActionState, useState } from "react";
import type { ActionState } from "@/lib/admin-action";
import type { StepUpView } from "@/modules/auth/step-up";
import { couponsConfig as C } from "@config/coupons";
import { partnersConfig as P } from "@config/partners";
import { PARTNER_POSITIONS, POSITION_LABELS, type PartnerLogo, type PartnerPositions } from "@/modules/partners/partner-display";
import type { LookFormValues } from "@/modules/partners/partner-look";
import { PartnerLookEditor } from "./partner-look-editor";
import { FormDraftGuard } from "./draft-guard";
import { offlineAction } from "@/lib/offline-action";
import { PartnerPreview } from "./partner-preview";
import { Button, Feedback, Field, Input } from "./ui";
import { StepUpField } from "./step-up-field";
import { useKeepForm } from "../use-keep-form";

export type PartnerFormValues = { name: string; slug: string; percent: string; cookieDays: string; startsAt: string; endsAt: string;
  notifyEnabled: boolean; notifyEmail: string; positions: PartnerPositions; look: LookFormValues };
const FIELDS = ["name", "slug", "percent", "cookieDays", "startsAt", "endsAt", "notifyEmail", "colorBg", ...PARTNER_POSITIONS.map((p) => `text_${p}`)];

/**
 * Formulário do parceiro (criar e editar — docs/03-funcionalidades/LINK_PARCEIRO.md §5). Cada campo explica o efeito em linguagem simples;
 * o SERVIDOR confere tudo de novo (teto do % em `config/coupons.ts`, dias do clique, datas, apelido único) e pede o código do aplicativo.
 * Sem hover. `fingerprint` = a "foto" que a tela mostrou (duas abas: a segunda é recusada).
 */
export function PartnerForm({ action, stepUp, initial, id, fingerprint, siteUrl, logo = null }: {
  action: (s: ActionState, fd: FormData) => Promise<ActionState>; stepUp: StepUpView; initial: PartnerFormValues; id?: string; fingerprint?: string; siteUrl: string; logo?: PartnerLogo | null;
}) {
  const [state, formAction, pending] = useActionState(offlineAction(action, "parceiro"), {});
  const keep = useKeepForm(true);
  const [v, setV] = useState<PartnerFormValues>(initial);
  const set = (k: keyof PartnerFormValues) => (e: React.ChangeEvent<HTMLInputElement>) => setV((o) => ({ ...o, [k]: e.target.value }));
  const err = (f: string) => (state.field === f ? state.error : undefined);
  const editing = !!id;
  const p = editing ? "pte" : "ptn";
  const link = `${siteUrl.replace(/\/$/, "")}${P.linkPath}/${v.slug || "apelido"}`;
  return (<form ref={keep} action={formAction} className="grid gap-5" id={editing ? "partner-edit" : "partner-new"} noValidate>
    <FormDraftGuard name={editing ? `parceiro-editar-${id}` : "parceiro-novo"} result={state} />
    {id && <input type="hidden" name="id" value={id} />}
    {fingerprint && <input type="hidden" name="fingerprint" value={fingerprint} />}
    {state.error && (!state.field || !FIELDS.includes(state.field)) && <Feedback kind={state.unconfirmed ? "warning" : "error"} className="self-start">{state.error}</Feedback>}

    <div className="grid gap-4 md:grid-cols-2">
      <Field label="Nome do parceiro" htmlFor={`${p}-name`} error={err("name")} hint="Como aparece para o cliente na faixa, no carrinho e no pedido (ex.: RGBTech).">
        <Input id={`${p}-name`} name="name" value={v.name} onChange={set("name")} maxLength={60} autoComplete="off" />
      </Field>
      <Field label="Apelido do link" htmlFor={`${p}-slug`} error={err("slug")}
        hint={`Letras minúsculas sem acento, números e hífen (ex.: rgbtech). O link fica: ${link}${editing ? " — trocar o apelido faz o link antigo parar de dar desconto." : ""}`}>
        <Input id={`${p}-slug`} name="slug" value={v.slug} onChange={(e) => setV((o) => ({ ...o, slug: e.target.value.toLowerCase().replace(/\s+/g, "") }))} maxLength={40}
          autoComplete="off" spellCheck={false} autoCapitalize="none" className="font-mono" />
      </Field>
      <Field label="Desconto (%)" htmlFor={`${p}-percent`} error={err("percent")} hint={`De 1% a ${C.maxPercent}%, sobre o valor dos produtos (o frete não muda). Automático, sem digitar cupom.`}>
        <Input id={`${p}-percent`} name="percent" value={v.percent} onChange={set("percent")} inputMode="numeric" autoComplete="off" placeholder="10" />
      </Field>
      <Field label="Validade do clique (dias)" htmlFor={`${p}-days`} error={err("cookieDays")} hint={`Depois de clicar no link, o desconto fica guardado no aparelho do cliente por estes dias (1 a ${P.maxCookieDays}).`}>
        <Input id={`${p}-days`} name="cookieDays" value={v.cookieDays} onChange={set("cookieDays")} inputMode="numeric" autoComplete="off" placeholder={String(P.defaultCookieDays)} />
      </Field>
      <Field label="Começa em" htmlFor={`${p}-start`} error={err("startsAt")} hint="Horário de Brasília. Vazio = vale a partir de agora.">
        <Input id={`${p}-start`} name="startsAt" type="datetime-local" value={v.startsAt} onChange={set("startsAt")} />
      </Field>
      <Field label="Termina em" htmlFor={`${p}-end`} error={err("endsAt")} hint="Horário de Brasília. Vale até este minuto. Vazio = sem data para acabar.">
        <Input id={`${p}-end`} name="endsAt" type="datetime-local" value={v.endsAt} onChange={set("endsAt")} />
      </Field>
    </div>

    <fieldset className="grid gap-2 rounded-xl border border-ad-line-strong p-3">
      <legend className="px-1 text-sm font-medium">Onde o desconto aparece para o cliente</legend>
      <p className="text-xs text-ad-muted">Nos cartões, na página do produto, no carrinho e no checkout, a posição liga o preço cortado com o valor da parceria. Para os valores não se contradizerem, deixe as quatro ligadas ou desligadas juntas. Desligar uma posição só esconde o aviso daquele lugar. O valor do desconto e o total continuam aparecendo no carrinho, no checkout e no pedido.</p>
      <div className="grid gap-2 sm:grid-cols-2">{PARTNER_POSITIONS.map((pos) => (
        <label key={pos} className="flex min-h-11 items-center gap-3 rounded-lg border border-ad-line px-3 text-sm">
          <input type="checkbox" name={`pos_${pos}`} checked={v.positions[pos]} onChange={(e) => setV((o) => ({ ...o, positions: { ...o.positions, [pos]: e.target.checked } }))}
            className="h-5 w-5 shrink-0 accent-[var(--ad-accent)]" />{POSITION_LABELS[pos]}
        </label>))}</div>
    </fieldset>

    <PartnerLookEditor value={v.look} onChange={(next) => setV((o) => ({ ...o, look: next(o.look) }))} logo={logo} serverError={err} />
    <PartnerPreview name={v.name} percent={v.percent} cookieDays={v.cookieDays} positions={v.positions} look={v.look} logo={logo} />

    <fieldset className="grid gap-3 rounded-xl border border-ad-line-strong p-3">
      <legend className="px-1 text-sm font-medium">Aviso de venda por e-mail</legend>
      <label className="flex min-h-11 items-start gap-3 text-sm">
        <input type="checkbox" name="notifyEnabled" checked={v.notifyEnabled} onChange={(e) => setV((o) => ({ ...o, notifyEnabled: e.target.checked }))} className="mt-0.5 h-5 w-5 shrink-0 accent-[var(--ad-accent)]" />
        <span>Mandar um e-mail a cada venda <strong>paga</strong> que veio deste link (só número do pedido, valores e desconto — sem dados do cliente).</span>
      </label>
      <Field label="Para qual e-mail" htmlFor={`${p}-email`} error={err("notifyEmail")} hint="Vazio = o e-mail de avisos da loja (Painel › Empresa).">
        <Input id={`${p}-email`} name="notifyEmail" type="email" value={v.notifyEmail} onChange={set("notifyEmail")} autoComplete="off" disabled={!v.notifyEnabled} />
      </Field>
      {!v.notifyEnabled && <input type="hidden" name="notifyEmail" value={v.notifyEmail} />}
    </fieldset>

    {!editing && <label className="flex min-h-11 items-start gap-3 rounded-xl border border-ad-line-strong p-3 text-sm">
      <input type="checkbox" name="isActive" defaultChecked className="mt-0.5 h-5 w-5 shrink-0 accent-[var(--ad-accent)]" />
      <span><strong>Ativo</strong>: o link dá o desconto assim que for criado (dentro das datas). Desmarcado, nasce pausado.</span>
    </label>}
    {editing && <p className="text-xs text-ad-muted">Pedidos já feitos mantêm o desconto e a marca que tiveram; a mudança vale para os próximos.</p>}

    <StepUpField stepUp={stepUp} id={`${p}-stepup`} />
    <div><Button type="submit" disabled={pending}>{pending ? "Salvando…" : editing ? "Salvar parceiro" : "Criar parceiro"}</Button></div>
  </form>);
}

/** Botão "Copiar link" (sem hover; mostra o link escrito também, para quem não puder copiar). */
export function CopyLink({ link }: { link: string }) {
  const [done, setDone] = useState(false);
  return (<div className="flex flex-wrap items-center gap-2">
    <code className="break-all rounded-md bg-ad-subtle px-2 py-1 text-sm">{link}</code>
    <Button type="button" variant="secondary" size="sm" onClick={async () => { try { await navigator.clipboard.writeText(link); setDone(true); setTimeout(() => setDone(false), 2500); } catch { /* sem área de transferência: o link está escrito ao lado */ } }}>
      {done ? "Copiado!" : "Copiar link"}</Button>
    <span className="sr-only" role="status">{done ? "Link copiado" : ""}</span>
  </div>);
}
