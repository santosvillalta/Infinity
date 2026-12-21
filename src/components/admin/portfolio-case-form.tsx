"use client";
import { useActionState, useState } from "react";
import type { ActionState } from "@/lib/admin-action";
import Link from "next/link";
import { kindText, PANEL_TYPE_SUGGESTIONS, portfolioLimits, type PortfolioKindView } from "@config/portfolio";
import { Button, Feedback, Field, Input, Textarea } from "./ui";
import { cn } from "./ui/cn";
import { useKeepForm } from "../use-keep-form";

type Values = { panelType: string; kind: string; problem: string; solution: string };
const MAX = portfolioLimits.text;

/**
 * "Sobre o serviço" da tela Trabalhos (criar e editar). Contadores de caracteres; o servidor valida de novo e guarda a versão (duas abas).
 * Os nomes dos dois textos mudam com o TIPO de serviço (manutenção: problema/solução; instalação e outro: o que o cliente precisava/o que
 * foi feito — config/portfolio.ts, PORTFOLIO_KIND_TEXT). As colunas do banco continuam `problem`/`solution`.
 */
export function PortfolioCaseForm({ action, initial, id, version, published = false, kinds }: {
  action: (s: ActionState, fd: FormData) => Promise<ActionState>; initial?: Values; id?: string; version?: number;
  /** tipos que aparecem como opção: os ATIVOS, mais o atual do trabalho se estiver desativado (lidos da tabela editável — §12) */ kinds: PortfolioKindView[];
  /** trabalho já na loja: o texto muda lá na hora, então pede a confirmação de LGPD (revisão do #128) */ published?: boolean;
}) {
  const [state, formAction, pending] = useActionState(action, {});
  const form = useKeepForm(true);
  const [v, setV] = useState<Values>(initial ?? { panelType: "", kind: kinds[0]?.code ?? "", problem: "", solution: "" });
  const set = (k: keyof Values) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setV((o) => ({ ...o, [k]: e.target.value }));
  const err = (f: string) => (state.field === f ? state.error : undefined);
  const kt = kindText(kinds.find((k) => k.code === v.kind));
  return (<form ref={form} action={formAction} className="grid gap-4">
    {id && <input type="hidden" name="$id" value={id} />}
    {version != null && <input type="hidden" name="version" value={version} />}
    {state.error && !state.field && <Feedback kind="error">{state.error}</Feedback>}
    {state.ok && <Feedback kind="success">Texto salvo.</Feedback>}
    <div className="grid gap-4 md:grid-cols-2">
      <Field label="Tipo de painel" htmlFor="pc-type" error={err("panelType")} hint="Ex.: Painel de fachada P10, Totem outdoor, Painel indoor P3.">
        <Input id="pc-type" name="panelType" value={v.panelType} onChange={set("panelType")} maxLength={MAX.panelType} list="pc-type-list" required autoComplete="off" />
        <datalist id="pc-type-list">{PANEL_TYPE_SUGGESTIONS.map((s) => <option key={s} value={s} />)}</datalist>
      </Field>
      <fieldset className="grid gap-1">
        <legend className="mb-1 text-sm font-medium">Tipo de serviço</legend>
        <div className="grid grid-cols-2 gap-2">{kinds.map(({ code: k, name, active }) => (
          <label key={k} className={cn("flex min-h-11 cursor-pointer items-center justify-center rounded-lg border px-3 text-center text-sm font-medium has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-ad-focus has-[:focus-visible]:ring-offset-2",
            v.kind === k ? "border-2 border-ad-ink bg-ad-subtle" : "border-ad-line-strong")}>
            <input type="radio" name="kind" value={k} checked={v.kind === k} onChange={() => setV((o) => ({ ...o, kind: k }))} className="sr-only" required />{name}{active ? "" : " (desativado)"}
          </label>))}</div>
        {err("kind") && <p className="text-xs text-ad-danger">{err("kind")}</p>}
        <Link href="/admin/trabalhos/tipos" className="ui-link mt-1 inline-flex min-h-11 items-center text-xs md:min-h-0">Criar ou renomear tipos</Link>
      </fieldset>
    </div>
    <Field label={kt.problem} htmlFor="pc-problem" error={err("problem")} hint={`${v.problem.length} de ${MAX.problem}`}>
      <Textarea id="pc-problem" name="problem" rows={3} className="min-h-24" value={v.problem} onChange={set("problem")} maxLength={MAX.problem} required />
    </Field>
    <Field label={kt.solution} htmlFor="pc-solution" error={err("solution")} hint={`${v.solution.length} de ${MAX.solution}`}>
      <Textarea id="pc-solution" name="solution" rows={4} className="min-h-28" value={v.solution} onChange={set("solution")} maxLength={MAX.solution} required />
    </Field>
    <p className="text-xs text-ad-muted">Não escreva nome, cidade ou contato do cliente: este texto vai para a loja quando o trabalho for publicado.</p>
    {published && <label className="flex items-start gap-3 rounded-xl border border-ad-line-strong p-3 text-sm leading-relaxed">
      <input type="checkbox" name="confirmPrivacy" required data-once className="mt-1 h-5 w-5 shrink-0 accent-[var(--ad-accent)]" />
      <span><strong>Este trabalho está publicado:</strong> o texto muda na loja na hora. Conferi: não traz nome, cidade, contato nem outro dado do cliente.</span>
    </label>}
    {err("confirmPrivacy") && <p className="text-xs text-ad-danger">{err("confirmPrivacy")}</p>}
    <div><Button type="submit" disabled={pending}>{pending ? "Salvando…" : id ? "Salvar texto" : "Criar e enviar fotos"}</Button></div>
  </form>);
}
