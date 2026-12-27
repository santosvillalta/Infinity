"use client";
import Link from "next/link";
import { useActionState, useState } from "react";
import { ArrowDown, ArrowUp, Plus } from "lucide-react";
import type { ActionState } from "@/lib/admin-action";
import { cn } from "../ui/cn";
import type { AdminGuideRow } from "@/modules/guides/guides.service";
import { SuccessToast } from "../toast";
import { Badge, Button, ButtonLink, Card, EmptyState, Feedback, buttonVariants } from "../ui";
import { when } from "./shared";

type Action = (s: ActionState, fd: FormData) => Promise<ActionState>;
type Op = "move" | "unpublish" | "archive" | "restore" | "create";
const DONE: Record<Op, string> = { move: "Ordem salva.", unpublish: "Guia fora do ar. O rascunho continua aqui.", archive: "Guia arquivado.", restore: "Guia recuperado como rascunho.", create: "" };

export function GuideList({ guides, archivedView, counts, createAction, moveAction, unpublishAction, archiveAction, restoreAction, unpublishImpact }: {
  guides: AdminGuideRow[]; archivedView: boolean; counts: { active: number; archived: number };
  createAction: Action; moveAction: Action; unpublishAction: Action; archiveAction: Action; restoreAction: Action; unpublishImpact: React.ReactNode;
}) {
  const [last, setLast] = useState<Op>("move");
  const [createState, create, creating] = useActionState(createAction, {});
  const [moveState, move, moving] = useActionState(moveAction, {});
  const [unpublishState, unpublish, unpublishing] = useActionState(unpublishAction, {});
  const [archiveState, archive, archiving] = useActionState(archiveAction, {});
  const [restoreState, restore, restoring] = useActionState(restoreAction, {});
  const pending = creating || moving || unpublishing || archiving || restoring;
  const state = { create: createState, move: moveState, unpublish: unpublishState, archive: archiveState, restore: restoreState }[last];
  const hidden = (g: AdminGuideRow) => (<><input type="hidden" name="id" value={g.id} /><input type="hidden" name="version" value={g.version} /></>);

  return (<div>
    <div className="mb-5 flex flex-wrap gap-2">
      <ButtonLink href="/admin/guias/textos" variant="secondary">Textos que levam aos guias</ButtonLink>
      <form action={create} onSubmit={() => setLast("create")}><Button type="submit" disabled={pending}><Plus className="h-4 w-4" aria-hidden />{creating ? "Criando…" : "Novo guia"}</Button></form>
    </div>
    {state.error && <Feedback kind="error">{state.error}</Feedback>}
    {state.ok && DONE[last] && <SuccessToast key={`${last}-${guides.map((g) => `${g.id}${g.version}`).join()}`} text={DONE[last]} />}
    <nav aria-label="Guias ou arquivados" className="mb-4 flex overflow-hidden rounded-lg border border-ad-line-strong sm:max-w-sm">
      {([["/admin/guias", `Guias (${counts.active})`, !archivedView], ["/admin/guias?ver=arquivados", `Arquivados (${counts.archived})`, archivedView]] as const).map(([href, label, on]) => (
        <Link key={href} href={href} aria-current={on ? "page" : undefined} className={`flex min-h-11 flex-1 items-center justify-center whitespace-nowrap px-3 text-sm lg:min-h-9 ${on ? "bg-ad-ink font-semibold text-ad-base" : "bg-ad-raised text-ad-ink-2"}`}>{label}</Link>))}
    </nav>
    {!guides.length && <EmptyState title={archivedView ? "Nada arquivado" : "Nenhum guia"} description={archivedView ? "Os guias que você arquivar ficam aqui." : "Toque em “Novo guia” para começar."} />}
    <ul className="grid gap-3">{guides.map((g, i) => (<li key={g.id}>
      <Card as="section" className="grid gap-2 p-4 sm:p-5" aria-label={g.title}>
        {!archivedView && <div className="flex items-center gap-2">
          {/* um formulário por seta: com um campo chamado "id" no formulário, o React perde o nome e o valor do botão enviado (r266) */}
          {([["up", "Subir", ArrowUp, i === 0], ["down", "Descer", ArrowDown, i === guides.length - 1]] as const).map(([dir, verb, Icon, end]) => (
            <form key={dir} action={move} onSubmit={() => setLast("move")}>
              <input type="hidden" name="id" value={g.id} /><input type="hidden" name="dir" value={dir} />
              <Button type="submit" variant="secondary" className="w-11 p-0" disabled={pending || end} aria-label={`${verb}: ${g.title}`}><Icon className="h-4 w-4" aria-hidden /></Button>
            </form>))}
          <span className="text-sm text-ad-muted">posição {i + 1}</span>
        </div>}
        <div className="flex flex-wrap items-center gap-2">
          <Badge tone={g.status === "published" ? "success" : "neutral"}>{g.status === "published" ? "Publicado" : g.status === "archived" ? "Arquivado" : "Rascunho"}</Badge>
          <span className="text-xs font-medium uppercase tracking-wider text-ad-muted">{g.kind === "defeito" ? "Defeito" : "Peça"}</span>
        </div>
        <h2 className="text-base font-semibold">{g.title}</h2>
        <p className="break-all text-xs text-ad-muted">/guias/{g.slug}</p>
        <p className="text-sm text-ad-muted">{g.broken ? "O rascunho está com defeito: peça ajuda técnica."
          : g.status === "published" ? `Publicado em ${when(g.publishedAt!)}.${g.hasUnpublishedChanges ? " Há mudanças salvas que ainda não estão no ar." : ""}`
            : g.refused ? `Você respondeu “Não” em ${g.refused === 1 ? "1 item" : `${g.refused} itens`}: mude o texto e responda de novo.`
              : g.pending ? `Falta conferir ${g.pending === 1 ? "1 item" : `${g.pending} itens`} antes de publicar.` : g.publishedAt ? "Fora do ar." : "Ainda não foi publicado."}</p>
        <div className="mt-1 flex flex-wrap items-start gap-2">
          {g.status === "archived" ? (<form action={restore} onSubmit={() => setLast("restore")}>{hidden(g)}<Button type="submit" variant="secondary" disabled={pending}>Recuperar</Button></form>) : (<>
            {g.status === "published" && <ButtonLink href={`/guias/${g.slug}`} variant="secondary">Ver na loja</ButtonLink>}
            <ButtonLink href={`/admin/guias/${g.id}`}>{g.status !== "published" && g.pending ? "Abrir e conferir" : "Editar"}</ButtonLink>
            {g.status === "published" ? (
              <details className="min-w-0 open:basis-full">
                <summary className={cn(buttonVariants({ variant: "secondary" }), "cursor-pointer list-none [&::-webkit-details-marker]:hidden")}>Tirar do ar</summary>
                <form action={unpublish} onSubmit={() => setLast("unpublish")} className="mt-2 grid gap-2">{hidden(g)}{unpublishImpact}
                  <div><Button type="submit" variant="danger" disabled={pending}>Tirar do ar agora</Button></div></form>
              </details>
            ) : <form action={archive} onSubmit={() => setLast("archive")}>{hidden(g)}<Button type="submit" variant="ghost" disabled={pending}>Arquivar</Button></form>}
          </>)}
        </div>
      </Card>
    </li>))}</ul>
  </div>);
}
