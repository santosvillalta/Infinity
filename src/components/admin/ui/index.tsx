/**
 * DESIGN SYSTEM DO PAINEL (Etapa 23A). Um único lugar para tipografia, botões, campos, cards,
 * tabelas, badges, estados vazios e feedback — no estilo shadcn/ui (Tailwind + CVA + Radix-free).
 * As páginas não escrevem mais classes soltas.
 */
import Link from "next/link";
import { useId } from "react";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "./cn";
import { labelFor, type LabelDef, type Tone } from "@config/labels";

// ------------------------------------------------------------------ botões
// 26A.1: tokens `ad-*` (grafite/off-white). Alvo de toque ≥ 40–44px no celular; compacto a partir de `sm`.
export const buttonVariants = cva(
  "inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-lg text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:ring-ad-focus focus-visible:ring-offset-ad-base disabled:pointer-events-none disabled:opacity-50",
  {
    variants: {
      variant: {
        primary: "bg-ad-accent text-ad-on-accent shadow-sm hover:opacity-90",
        secondary: "border border-ad-line-strong bg-ad-raised text-ad-ink hover:bg-ad-subtle",
        ghost: "text-ad-ink-2 hover:bg-ad-subtle hover:text-ad-ink",
        danger: "border border-ad-danger/40 bg-ad-raised text-ad-danger hover:bg-ad-danger-bg",
        link: "px-0 text-ad-ink underline decoration-ad-line-strong underline-offset-4 hover:decoration-ad-ink",
      },
      size: { sm: "min-h-10 px-3 text-xs sm:min-h-8", md: "min-h-11 px-4 sm:min-h-9", lg: "min-h-11 px-5" },
    },
    defaultVariants: { variant: "primary", size: "md" },
  },
);
export type ButtonProps = React.ButtonHTMLAttributes<HTMLButtonElement> & VariantProps<typeof buttonVariants>;
export function Button({ className, variant, size, ...props }: ButtonProps) {
  return <button className={cn(buttonVariants({ variant, size }), className)} {...props} />;
}
export function ButtonLink({ className, variant, size, ...props }: React.ComponentProps<typeof Link> & VariantProps<typeof buttonVariants>) {
  return <Link className={cn(buttonVariants({ variant, size }), className)} {...props} />;
}

// ------------------------------------------------------------------ campos
export const inputClass = "h-11 w-full rounded-lg border border-ad-line-strong bg-ad-raised px-3 text-sm text-ad-ink placeholder:text-ad-muted/80 focus-visible:border-ad-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ad-focus/40 disabled:opacity-60 sm:h-9";
export function Input(props: React.InputHTMLAttributes<HTMLInputElement>) { return <input {...props} className={cn(inputClass, props.className)} />; }
export function Select(props: React.SelectHTMLAttributes<HTMLSelectElement>) { return <select {...props} className={cn(inputClass, props.className)} />; }
export function Textarea(props: React.TextareaHTMLAttributes<HTMLTextAreaElement>) { return <textarea {...props} className={cn(inputClass, "h-auto py-2 sm:h-auto", props.className)} />; }

/** Campo com rótulo associado (o `htmlFor` sai do id, ou o controle fica dentro do label). */
export function Field({ label, hint, error, htmlFor, children, className }: { label: string; hint?: string; error?: string; htmlFor?: string; children: React.ReactNode; className?: string }) {
  return (
    <div className={cn("space-y-1", className)}>
      {htmlFor ? <label htmlFor={htmlFor} className="block text-sm font-medium">{label}</label> : <span className="block text-sm font-medium">{label}</span>}
      {children}
      {hint && !error && <p className="text-xs text-ad-muted">{hint}</p>}
      {error && <p className="text-xs text-ad-danger">{error}</p>}
    </div>
  );
}
/** Quando o controle fica dentro do rótulo (formulários curtos). */
export function FieldLabel({ label, hint, children, className }: { label: string; hint?: string; children: React.ReactNode; className?: string }) {
  return <label className={cn("block space-y-1", className)}><span className="block text-sm font-medium">{label}</span>{children}{hint && <span className="block text-xs text-ad-muted">{hint}</span>}</label>;
}

// ------------------------------------------------------------------ superfícies
export function Card({ className, children, as: Tag = "div", ...aria }: { className?: string; children: React.ReactNode; as?: "div" | "section"; "aria-labelledby"?: string }) {
  return <Tag {...aria} className={cn("rounded-xl border border-ad-line bg-ad-raised shadow-[var(--ad-shadow)]", className)}>{children}</Tag>;
}
/**
 * `landmark`: vira `<section>` nomeada pelo título (região navegável por leitor de tela) — só em blocos principais de painel.
 * `anchorId`: destino de link interno da página (`#anchorId`, ex.: "Próxima ação" do pedido) — o TÍTULO recebe o id e é
 * focável (`tabIndex={-1}`): ao seguir o link, o foco chega nele e o leitor de tela anuncia a seção. Sem mudança visual.
 */
export function Section({ title, description, actions, children, className, landmark = false, anchorId }: { title: string; description?: string; actions?: React.ReactNode; children: React.ReactNode; className?: string; landmark?: boolean; anchorId?: string }) {
  const generatedId = useId();
  const headingId = anchorId ?? generatedId;
  return (
    <Card className={cn("mt-6", className)} {...(landmark ? { as: "section" as const, "aria-labelledby": headingId } : {})}>
      <div className="flex flex-wrap items-start justify-between gap-3 px-4 pb-2 pt-4 sm:px-5">
        <div className="min-w-0"><h2 id={landmark || anchorId ? headingId : undefined} tabIndex={anchorId ? -1 : undefined} className={cn("text-[15px] font-semibold tracking-tight", anchorId && "scroll-mt-24 focus:outline-none")}>{title}</h2>{description && <p className="mt-0.5 text-xs text-ad-muted">{description}</p>}</div>
        {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
      </div>
      <div className="px-4 pb-4 pt-2 sm:px-5 sm:pb-5">{children}</div>
    </Card>
  );
}

/** Cabeçalho padrão: trilha, título, explicação e ações principais. */
export function PageHeader({ title, description, breadcrumbs, actions, meta }: { title: string; description?: string; breadcrumbs?: { label: string; href?: string }[]; actions?: React.ReactNode;
  /** 26A.1: linha curta de contexto (badges/situação) logo abaixo do título */ meta?: React.ReactNode }) {
  return (
    <header className="mb-6">
      {breadcrumbs && breadcrumbs.length > 0 && (
        <nav aria-label="Trilha de navegação" className="mb-2 text-xs text-ad-muted">
          <ol className="flex flex-wrap items-center gap-1">
            {breadcrumbs.map((b, i) => (
              <li key={`${b.label}-${i}`} className="flex items-center gap-1">
                {b.href ? <Link href={b.href} className="ui-link">{b.label}</Link> : <span aria-current="page">{b.label}</span>}
                {i < breadcrumbs.length - 1 && <span aria-hidden="true">›</span>}
              </li>
            ))}
          </ol>
        </nav>
      )}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h1 className="break-words text-2xl font-semibold tracking-tight">{title}</h1>
          {description && <p className="mt-1 max-w-2xl text-sm text-ad-muted">{description}</p>}
          {meta && <div className="mt-2 flex flex-wrap items-center gap-2">{meta}</div>}
        </div>
        {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
      </div>
    </header>
  );
}

const toneText: Record<Tone, string> = { neutral: "", info: "text-ad-info", success: "text-ad-success", warning: "text-ad-warning", danger: "text-ad-danger" };
const toneTint: Record<Tone, string> = { neutral: "bg-ad-raised", info: "bg-ad-info-bg/45", success: "bg-ad-success-bg/45", warning: "bg-ad-warning-bg/45", danger: "bg-ad-danger-bg/45" };
/** 26A.1: número-resumo (Visão geral, filas). Sem cor por padrão; o tom só entra quando há algo a fazer. */
export function StatCard({ label, value, hint, href, tone, accent }: { label: string; value: React.ReactNode; hint?: React.ReactNode; href?: string; tone?: Tone; accent?: string }) {
  // com situação (tone): faixa colorida no topo + fundo levemente tingido — o rótulo/dica explicam (cor nunca sozinha).
  // `accent` = cor de IDENTIDADE da métrica (faixa + ponto), sem tingir o fundo; o tom da situação tem prioridade.
  const strip = tone && tone !== "neutral" ? `var(--ad-${tone})` : accent;
  const body = (<>
    {strip && <span aria-hidden="true" className="absolute inset-x-0 top-0 h-1" style={{ background: strip }} />}
    <p className="flex items-center gap-1.5 text-xs font-medium text-ad-muted">{accent && <span aria-hidden="true" className="h-2 w-2 shrink-0 rounded-full" style={{ background: accent }} />}{label}</p>
    <p className={cn("mt-1 text-2xl font-semibold tabular-nums tracking-tight", tone && toneText[tone])}>{value}</p>
    {hint && <p className="mt-1 text-xs text-ad-muted">{hint}</p>}
  </>);
  const cls = cn("relative block overflow-hidden rounded-xl border border-ad-line p-4 shadow-[var(--ad-shadow)]", tone && tone !== "neutral" ? toneTint[tone] : "bg-ad-raised");
  return href ? <Link href={href} className={cn(cls, "transition-colors hover:border-ad-line-strong")}>{body}</Link> : <div className={cls}>{body}</div>;
}

// ------------------------------------------------------------------ situação (badge)
const toneClass: Record<Tone, string> = {
  neutral: "bg-ad-neutral-bg text-ad-neutral",
  info: "bg-ad-info-bg text-ad-info",
  success: "bg-ad-success-bg text-ad-success",
  warning: "bg-ad-warning-bg text-ad-warning",
  danger: "bg-ad-danger-bg text-ad-danger",
};
/** Situação sempre com TEXTO (nunca só cor); o ponto reforça a leitura mas não substitui o texto. */
export function Badge({ children, tone = "neutral", title }: { children: React.ReactNode; tone?: Tone; title?: string }) {
  return <span title={title} className={cn("inline-flex max-w-full items-center gap-1.5 rounded-full px-2 py-0.5 text-xs font-medium", toneClass[tone])}>
    <span aria-hidden="true" className="h-1.5 w-1.5 shrink-0 rounded-full bg-current opacity-70" />{children}</span>;
}
export function StatusBadge({ value, dict }: { value: string | null | undefined; dict: Record<string, LabelDef> }) {
  const l = labelFor(dict, value);
  return <Badge tone={l.tone} title={l.help}>{l.label}</Badge>;
}

// ------------------------------------------------------------------ feedback
const feedbackTone: Record<"success" | "error" | "warning" | "info", { cls: string; prefix: string }> = {
  success: { cls: "border-ad-success/25 bg-ad-success-bg text-ad-success", prefix: "Tudo certo:" },
  error: { cls: "border-ad-danger/25 bg-ad-danger-bg text-ad-danger", prefix: "Não foi possível:" },
  warning: { cls: "border-ad-warning/25 bg-ad-warning-bg text-ad-warning", prefix: "Atenção:" },
  info: { cls: "border-ad-line bg-ad-subtle text-ad-ink-2", prefix: "" },
};
/** `quiet`: cópia visível do mesmo aviso, sem ser anunciada de novo pelo leitor de tela. */
export function Feedback({ kind, children, className, quiet }: { kind: "success" | "error" | "warning" | "info"; children: React.ReactNode; className?: string; quiet?: boolean }) {
  const t = feedbackTone[kind];
  return (
    <div role={quiet ? undefined : kind === "error" ? "alert" : "status"} className={cn("mb-4 flex flex-wrap gap-x-2 gap-y-1 rounded-lg border px-3 py-2.5 text-sm", t.cls, className)}>
      {t.prefix && <span className="font-medium">{t.prefix}</span>}
      <div>{children}</div>
    </div>
  );
}

// ------------------------------------------------------------------ estados vazios e carregamento
export function EmptyState({ title, description, action }: { title: string; description?: string; action?: React.ReactNode }) {
  return (
    <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-ad-line-strong bg-ad-raised/60 px-6 py-10 text-center">
      <p className="text-sm font-medium">{title}</p>
      {description && <p className="mt-1 max-w-md text-sm text-ad-muted">{description}</p>}
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}
export function Skeleton({ className }: { className?: string }) {
  return <div aria-hidden="true" className={cn("animate-pulse rounded bg-ad-subtle", className)} />;
}
export function LoadingRows({ rows = 5 }: { rows?: number }) {
  return <div className="space-y-2" role="status" aria-label="Carregando"><span className="sr-only">Carregando…</span>{Array.from({ length: rows }, (_, i) => <Skeleton key={i} className="h-9 w-full" />)}</div>;
}

// ------------------------------------------------------------------ tabela responsiva
/**
 * Tabela do painel. No desktop é `<table>`; abaixo de `md` cada linha vira um cartão COMPACTO (prévia UI/UX):
 * a 1ª coluna é o título do cartão e as demais formam uma grade de 2 colunas com o rótulo (`data-label`) em cima
 * do valor — metade da altura do formato "rótulo: valor" em linha. Ações ocupam a largura toda. CSS em globals.css (`.adm-tabela`).
 * V-62: classe ou id nunca começa com os prefixos que a EasyList caça (anúncio, banner, promoção — ver o teste
 * `config/__tests__/v62-adblock-seletores.test.ts`): o nome antigo desta tabela fazia a lista sumir com o AdBlock ligado.
 */
export function DataTable({ children, caption }: { children: React.ReactNode; caption?: string }) {
  return (
    <div className="-mx-4 overflow-x-auto px-4 md:mx-0 md:px-0">
      <table className="adm-tabela w-full border-collapse text-sm max-md:block">
        {caption && <caption className="sr-only">{caption}</caption>}
        {children}
      </table>
    </div>
  );
}
export function THead({ children }: { children: React.ReactNode }) {
  return <thead className="max-md:sr-only"><tr className="border-b border-ad-line text-left text-xs font-medium text-ad-muted">{children}</tr></thead>;
}
export function TH({ children, className }: { children?: React.ReactNode; className?: string }) { return <th scope="col" className={cn("py-2.5 pr-3 font-medium", className)}>{children}</th>; }
export function TBody({ children }: { children: React.ReactNode }) { return <tbody className="max-md:block">{children}</tbody>; }
export function TR({ children, className }: { children: React.ReactNode; className?: string }) {
  return <tr className={cn("border-b border-ad-line align-middle last:border-b-0", className)}>{children}</tr>;
}
/** Papel da célula no cartão do celular (prévia UI/UX). Sem `m`: valor com rótulo, em grade de 2 colunas.
 *  `title` = título do cartão · `badge` = situação ao lado do título · `meta` = linha discreta sem rótulo ·
 *  `wide` = largura toda · `hide` = só no desktop. Sem nenhum `title` na linha, a 1ª célula vira o título. */
export type MobileRole = "title" | "badge" | "meta" | "wide" | "hide";
export function TD({ children, label, className, m }: { children?: React.ReactNode; label?: string; className?: string; m?: MobileRole }) {
  return (
    <td data-label={label} data-m={m} className={cn("py-3 pr-3", className)}>
      <span className="adm-td-valor">{children}</span>
    </td>
  );
}

// ------------------------------------------------------------------ barra de filtros
export function Toolbar({ children, className }: { children: React.ReactNode; className?: string }) {
  return <div className={cn("mb-4 flex flex-wrap items-end gap-2", className)}>{children}</div>;
}
/** Abas de filtro por situação, com contagem opcional. */
/** `label` = nome do grupo para leitor de tela (padrão "Filtrar por situação"); duas faixas na mesma tela precisam de nomes diferentes. */
export function FilterTabs({ items, current, label = "Filtrar por situação" }: { items: { label: string; href: string; count?: number; value?: string }[]; current?: string; label?: string }) {
  return (
    // prévia UI/UX: no celular as abas ficam numa faixa com rolagem horizontal (antes quebravam em até 3 linhas)
    <nav aria-label={label} className="mb-4 flex max-w-full gap-1 overflow-x-auto rounded-xl border border-ad-line bg-ad-subtle p-1 text-sm [scrollbar-width:none] sm:inline-flex sm:flex-wrap sm:overflow-visible">
      {items.map((i) => {
        const active = (i.value ?? "") === (current ?? "");
        return (
          <Link key={i.href} href={i.href} aria-current={active ? "page" : undefined}
            className={cn("inline-flex min-h-10 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg px-3 sm:min-h-8", active ? "bg-ad-raised font-medium text-ad-ink shadow-sm" : "text-ad-muted hover:bg-ad-raised/70 hover:text-ad-ink")}>
            {i.label}{i.count != null && <span className={cn("rounded-full px-1.5 text-xs tabular-nums", active ? "bg-ad-subtle text-ad-ink-2" : "text-ad-muted")}>{i.count}</span>}
          </Link>
        );
      })}
    </nav>
  );
}

// ------------------------------------------------------------------ compatibilidade (Etapas 7–22)
/** Classes usadas pelas telas ainda não migradas. Novas telas devem usar <Button>/<Input>. */
export const btn = buttonVariants({ variant: "primary", size: "sm" });
export const btnGhost = buttonVariants({ variant: "secondary", size: "sm" });
export const input = inputClass;
/** Alias do feedback antigo (`kind: ok|warn|error`). */
export function Alert({ kind, children }: { kind: "error" | "ok" | "warn"; children: React.ReactNode }) {
  return <Feedback kind={kind === "ok" ? "success" : kind === "warn" ? "warning" : "error"}>{children}</Feedback>;
}
export function BackLink({ href, children }: { href: string; children: React.ReactNode }) {
  return <Link href={href} className="mb-3 inline-flex min-h-10 items-center gap-1 text-sm text-ad-muted hover:text-ad-ink sm:min-h-0"><span aria-hidden="true">←</span>{children}</Link>;
}
