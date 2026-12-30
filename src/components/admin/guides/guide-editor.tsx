"use client";
import Link from "next/link";
import { startTransition, useActionState, useEffect, useMemo, useRef, useState } from "react";
import { slugify } from "@/lib/slug";
import type { StepUpView } from "@/modules/auth/step-up";
import { hasSentence, isConfirmed, reconcileChecks, textMark, type GuideCheck, type GuideDoc, type ResolvedLink } from "@/modules/guides/guides.model";
import type { GuideTargets } from "@/modules/guides/guides.service";
import { guideLimits as L, type GuideTexts } from "@config/guides";
import { ImpactPanel } from "../impact-panel";
import { StepUpField } from "../step-up-field";
import { SuccessToast } from "../toast";
import { useKeepForm } from "../../use-keep-form";
import { DraftNotices, useDraftGuard } from "../draft-guard";
import { Badge, Button, Card, Feedback, Input, PageHeader, Select, Textarea } from "../ui";
import { BlocksEditor, type EditorBlock } from "./blocks-editor";
import { GuidePreview } from "./guide-preview";
import { Field, Segmented, TextField, offline, riskyWords, useUnsavedGuard, when, type GuideAction as Action } from "./shared";

export type EditorGuide = {
  id: string; status: "draft" | "published" | "archived"; slug: string; version: number; updatedAt: string; publishedAt: string | null;
  doc: GuideDoc; hasUnpublishedChanges: boolean;
};

/** O conteúdo como vai para o servidor. A conferência NÃO vai junto: quem vale é a lista gravada no banco. */
const fieldsOf = (d: Omit<GuideDoc, "checks" | "blocks">) => ({
  kind: d.kind, crumb: d.crumb, title: d.title, cardTitle: d.cardTitle, cardSummary: d.cardSummary, seoTitle: d.seoTitle,
  seoDescription: d.seoDescription, slug: d.slug, answer: d.answer, maintenance: d.maintenance !== false,
});
const contentOf = (d: Omit<GuideDoc, "checks">) => ({ ...fieldsOf(d), blocks: d.blocks });
const typedSlug = (v: string) => v.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9-]+/g, "-").slice(0, L.slug);

export function GuideEditor({ guide, targets, texts, others, siteHost, stepUp, saveAction, publishAction, checkAction }: {
  guide: EditorGuide; targets: GuideTargets; texts: GuideTexts; others: ResolvedLink[]; siteHost: string; stepUp: StepUpView;
  saveAction: Action; publishAction: Action; checkAction: Action;
}) {
  const [fields, setFields] = useState(() => fieldsOf(guide.doc));
  const [blocks, setBlocks] = useState<EditorBlock[]>(() => guide.doc.blocks.map((block, i) => ({ key: i + 1, block })));
  const [checks, setChecks] = useState<GuideCheck[]>(guide.doc.checks);
  const [version, setVersion] = useState(guide.version);
  const versionRef = useRef(guide.version);                  // a versão de AGORA, sem esperar a tela redesenhar (a faixa compara na hora em que o servidor responde)
  const content = { ...fields, blocks: blocks.map((b) => b.block) };
  const payload = JSON.stringify(contentOf(content));
  const [saved, setSaved] = useState(() => JSON.stringify(contentOf(guide.doc)));
  const dirty = payload !== saved;
  const savedRef = useRef(saved);
  const mark = textMark(content);
  const shown = reconcileChecks(checks, JSON.parse(saved) as ReturnType<typeof contentOf>, content);   // a frase entrou ou saiu: pede nova resposta
  const follow = useRef(!guide.publishedAt && /^novo-guia(-\d+)?$/.test(guide.doc.slug));
  const sent = useRef(payload);
  const asked = useRef<{ id: string; answer: "sim" | "nao" } | null>(null);
  const [last, setLast] = useState<"save" | "publish" | "check">("save");
  const [tab, setTab] = useState<"editar" | "previa">("editar");

  const [saveState, save, saving] = useActionState(offline(saveAction), {});
  const [publishState, publish, publishing] = useActionState(offline(publishAction), {});
  const [checkState, answerCheck, checking] = useActionState(offline(checkAction), {});
  const form = useKeepForm(true);
  const pending = saving || publishing || checking;
  const state = last === "save" ? saveState : last === "publish" ? publishState : checkState;
  const archived = guide.status === "archived";
  // rascunho local (R-234 B): o conteúdo inteiro do guia, em modo controlado (os campos não têm `name`; quem manda é o estado)
  const failure = useMemo(() => (state.error ? { error: state.error } : null), [state]);
  const guard = useDraftGuard({
    name: "guia", result: failure,
    baseId: () => String(versionRef.current),            // r284 M3: a versão do guia em que o texto nasceu; se mudou, a faixa avisa antes de restaurar
    read: () => ({ payload }),
    apply: (f) => {
      try {
        const d = JSON.parse(f.payload ?? "") as { blocks?: EditorBlock["block"][] } & Record<string, unknown>;
        if (!d || !Array.isArray(d.blocks)) return;
        const { blocks: saved, ...rest } = d;
        setFields((old) => ({ ...old, ...(rest as Partial<typeof old>) }));
        setBlocks(saved.map((block, i) => ({ key: i + 1, block })));
      } catch { /* rascunho ilegível: nada muda */ }
    },
  });
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { guard.schedule(); }, [payload]);

  /** O servidor gravou o que foi enviado: passa a ser o "salvo" (e as respostas seguem a mesma conta do servidor). */
  const accept = (newVersion: string) => {
    const before = JSON.parse(savedRef.current) as ReturnType<typeof contentOf>; const after = JSON.parse(sent.current) as ReturnType<typeof contentOf>;
    savedRef.current = sent.current; setSaved(sent.current); versionRef.current = Number(newVersion); setVersion(Number(newVersion));
    guard.succeeded({ payload: sent.current });   // gravou no servidor: o rascunho do navegador não serve mais
    setChecks((list) => reconcileChecks(list, before, after));
    return after;
  };
  useEffect(() => { if (saveState.ok && saveState.id) accept(saveState.id); }, [saveState]);
  useEffect(() => { if (publishState.ok && publishState.id) accept(publishState.id); }, [publishState]);
  useEffect(() => {
    const a = asked.current;
    if (!checkState.ok || !checkState.id || !a) return;
    const after = accept(checkState.id);
    setChecks((list) => list.map((c) => (c.id === a.id ? { ...c, answer: a.answer, done: a.answer === "sim", answeredAt: new Date().toISOString(), seen: textMark(after) } : c)));
  }, [checkState]);
  useEffect(() => { if (publishState.field === "stepUpCode") document.getElementById("su-guia")?.focus(); }, [publishState]);
  useUnsavedGuard(dirty);

  const set = <K extends keyof typeof fields>(k: K, v: (typeof fields)[K]) => setFields((f) => ({ ...f, [k]: v }));
  const setTitle = (title: string) => setFields((f) => ({ ...f, title, ...(follow.current ? { slug: slugify(title).slice(0, L.slug).replace(/-+$/, "") || guide.doc.slug } : {}) }));
  const remember = (what: "save" | "publish") => { sent.current = payload; setLast(what); };
  const answer = (id: string, value: "sim" | "nao") => {
    if (pending) return;
    asked.current = { id, answer: value }; sent.current = payload; setLast("check");
    const fd = new FormData();
    fd.set("id", guide.id); fd.set("version", String(version)); fd.set("check", id); fd.set("answer", value); fd.set("payload", payload);
    startTransition(() => answerCheck(fd));
  };
  const addSentence = (sentence: string) => setBlocks((list) => {
    const at = list.findIndex((b) => b.block.type === "cta" || b.block.type === "links");
    const item: EditorBlock = { key: list.reduce((m, b) => Math.max(m, b.key), 0) + 1, block: { type: "paragraph", text: sentence } };
    return at < 0 ? [...list, item] : [...list.slice(0, at), item, ...list.slice(at)];
  });

  const confirmed = shown.filter(isConfirmed).length;
  const ready = confirmed === shown.length;
  const risky = riskyWords(content);
  const publishDisabled = pending || archived || !ready || !guard.online;
  const goToPublish = () => { setTab("editar"); requestAnimationFrame(() => { const el = document.getElementById("su-guia"); el?.scrollIntoView({ block: "center" }); el?.focus(); }); };
  // r266 B-2: Enter (ou "Ir" no celular) no campo do código publica, em vez de cair no primeiro botão do formulário
  const enterPublishes = (e: React.KeyboardEvent) => {
    if (e.key !== "Enter" || (e.target as HTMLElement).id !== "su-guia") return;
    e.preventDefault(); document.getElementById("g-publicar")?.click();
  };
  const buttons = (top: boolean) => (<>
    <Button type="submit" variant="secondary" formAction={save} onClick={() => remember("save")} disabled={pending || archived || !guard.online}>{saving ? "Salvando…" : "Salvar rascunho"}</Button>
    {top && stepUp.required
      ? <Button type="button" onClick={goToPublish} disabled={publishDisabled}>Publicar</Button>
      : <Button type="submit" id={top ? undefined : "g-publicar"} formAction={publish} onClick={() => remember("publish")} disabled={publishDisabled}>{publishing ? "Publicando…" : "Publicar"}</Button>}
  </>);
  const status = guide.status === "published"
    ? `Publicado em ${when(guide.publishedAt!)}. ${dirty ? "Há mudanças não salvas." : guide.hasUnpublishedChanges ? "Há mudanças salvas que ainda não estão no ar." : "A loja mostra esta versão."}`
    : archived ? "Arquivado: recupere na lista para editar."
      : `${dirty ? "Há mudanças não salvas." : `Salvo em ${when(guide.updatedAt)}.`} A loja ainda não mostra este guia.`;
  const mine = texts.categoryLines.filter((l) => l.guideId === guide.id).flatMap((l) => l.categories)
    .flatMap((c) => targets.categories.filter((x) => x.id === c || x.slug === c).map((x) => x.name));
  // r266b B-5: erro de resposta é anunciado dentro do item (no celular o topo fica fora da tela); só uma cópia é anunciada
  const failedItem = last === "check" && !checking ? asked.current?.id : undefined;
  const errorCopy = (quiet: boolean) => state.error && <Feedback kind="error" quiet={quiet}>{state.error}</Feedback>;

  return (<form ref={form} action={save} onSubmit={() => { sent.current = payload; guard.submitNow(); }} noValidate>
    <input type="hidden" name="id" value={guide.id} />
    <input type="hidden" name="version" value={version} />
    <input type="hidden" name="payload" value={payload} />
    <DraftNotices guard={guard} />
    {saveState.ok && last === "save" && <SuccessToast key={saveState.id} text="Rascunho salvo. A loja não mudou." />}
    {publishState.ok && last === "publish" && <SuccessToast key={publishState.id} text="Publicado. O guia já está na loja." />}

    <PageHeader title={fields.title || "Guia sem título"} breadcrumbs={[{ label: "Guias", href: "/admin/guias" }, { label: fields.crumb || "Guia" }]}
      meta={<><Badge tone={guide.status === "published" ? "success" : "neutral"}>{guide.status === "published" ? "Publicado" : archived ? "Arquivado" : "Rascunho"}</Badge>
        <span className="text-sm text-ad-muted" data-testid="situacao">{status}</span></>}
      actions={buttons(true)} />
    {errorCopy(last === "check")}
    <Segmented label="Editar ou ver a prévia" value={tab} onChange={setTab} options={[["editar", "Editar"], ["previa", "Prévia"]]} className="mb-4 lg:hidden" />

    <div className="grid grid-cols-1 items-start gap-5 lg:grid-cols-[minmax(0,1fr)_22rem]">
      <div className={`grid min-w-0 grid-cols-1 gap-5 ${tab === "editar" ? "" : "max-lg:hidden"}`}>
        {risky.length > 0 && <Feedback kind="warning" className="mb-0">O texto fala em {risky.join(", ")}. Enquanto o Google analisa a loja, é melhor o guia não falar de preço, estoque nem frete.</Feedback>}

        {checks.length > 0 && <Card as="section" className="grid grid-cols-1 gap-3 p-4 sm:p-5" aria-labelledby="g-confira">
          <div><h2 id="g-confira" className="text-base font-semibold">Confira antes de publicar</h2>
            <p className="text-xs text-ad-muted">{confirmed} de {checks.length} conferidos. Se algo não estiver certo, mude o texto abaixo e depois responda “Sim”. Responder também salva o rascunho; a loja não muda.</p></div>
          <ol className="grid grid-cols-1 gap-3">{shown.map((c) => {
            const inText = !!c.sentence && hasSentence(content, c.sentence);
            return (<li key={c.id} data-testid={`conferencia-${c.id}`} className={`grid grid-cols-1 gap-2 rounded-lg border p-3 ${c.answer === "nao" ? "border-ad-warning/40" : "border-ad-line"}`}>
              <p className="text-sm font-semibold">{c.question}</p>
              {c.sentence && <>
                <p className="text-sm text-ad-muted">&ldquo;{c.sentence}&rdquo;</p>
                <div className="flex flex-wrap items-center gap-2">
                  <Button type="button" variant="secondary" size="sm" disabled={inText || archived} onClick={() => addSentence(c.sentence!)}>{inText ? "A frase está no texto" : "Acrescentar a frase"}</Button>
                  <span className="text-xs text-ad-muted">“Sim” quer dizer que o texto está certo como está agora, {inText ? "com" : "sem"} a frase.</span>
                </div>
              </>}
              {failedItem === c.id && state.error && <Feedback kind="error" className="mb-0">{state.error}</Feedback>}
              <div className="flex flex-wrap gap-2">
                <Button type="button" variant={isConfirmed(c) ? "primary" : "secondary"} aria-pressed={isConfirmed(c)} disabled={pending || archived} onClick={() => answer(c.id, "sim")}>Sim, está certo</Button>
                <Button type="button" variant={c.answer === "nao" ? "primary" : "secondary"} aria-pressed={c.answer === "nao"} disabled={pending || archived} onClick={() => answer(c.id, "nao")}>Não, vou mudar o texto</Button>
              </div>
              {c.answer && <p className="text-xs text-ad-muted">Respondido “{c.answer === "sim" ? "Sim" : "Não"}”{c.answeredAt ? ` em ${when(c.answeredAt)}` : ""}.{c.answer === "nao" ? " Enquanto for “Não”, o guia não é publicado." : ""}</p>}
              {c.answer && c.seen && c.seen !== mark && <p className="text-xs font-medium text-ad-warning">O texto mudou depois desta resposta: confira de novo.</p>}
            </li>);
          })}</ol>
        </Card>}

        <Card as="section" className="grid grid-cols-1 gap-3 p-4 sm:p-5" aria-labelledby="g-conteudo">
          <div><h2 id="g-conteudo" className="text-base font-semibold">Conteúdo da página</h2>
            <p className="text-xs text-ad-muted">Blocos prontos, na ordem em que aparecem. Para negrito, ponha entre asteriscos: *assim*. Sem código (HTML).</p></div>
          <TextField label="Título da página" value={fields.title} max={L.title} onChange={setTitle} />
          <TextField label="Resposta curta (no topo)" rows={4} value={fields.answer} max={L.answer} onChange={(v) => set("answer", v)} />
          <BlocksEditor blocks={blocks} onChange={setBlocks} targets={targets} self={guide.id} />
        </Card>

        <Card as="section" className="grid grid-cols-1 gap-3 p-4 sm:p-5" aria-labelledby="g-google">
          <div><h2 id="g-google" className="text-base font-semibold">Endereço e Google</h2><p className="text-xs text-ad-muted">É o que aparece no resultado da busca.</p></div>
          <Field label="Endereço do guia" hint="Depois de publicado, se você mudar, o endereço antigo leva para o novo.">
            <span className="flex items-center gap-2"><span className="text-sm text-ad-muted">/guias/</span>
              <Input value={fields.slug} maxLength={L.slug} autoCapitalize="none" spellCheck={false} onChange={(e) => { follow.current = false; set("slug", typedSlug(e.target.value)); }}
                onBlur={() => set("slug", fields.slug.replace(/^-+|-+$/g, ""))} /></span>
          </Field>
          <TextField label="Título no Google" value={fields.seoTitle} max={L.seoTitle} onChange={(v) => set("seoTitle", v)} />
          <TextField label="Descrição no Google" rows={3} value={fields.seoDescription} max={L.seoDescription} onChange={(v) => set("seoDescription", v)} />
          <div className="grid gap-0.5 rounded-lg border border-ad-line bg-ad-subtle p-3">
            <span className="text-xs text-ad-muted">{siteHost} › guias</span>
            <span className="text-base font-semibold text-ad-info">{fields.seoTitle || "Título no Google"}</span>
            <span className="text-xs text-ad-muted">{fields.seoDescription || "Descrição no Google"}</span>
            <span className="mt-1 text-[0.7rem] text-ad-muted">Exemplo. O Google pode mostrar de outro jeito.</span>
          </div>
        </Card>

        <Card className="p-4 sm:p-5">
          <details>
            <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-3 [&::-webkit-details-marker]:hidden">
              <span><span className="block text-base font-semibold">Cartão e lugares onde aparece</span>
                <span className="block text-xs text-ad-muted">Tipo ({fields.kind === "defeito" ? "Defeito" : "Peça"}), resumo do cartão{fields.maintenance !== false ? ", Página de Manutenção" : ""}{mine.length ? ` e categoria ${mine.join(", ")}` : ""}.</span></span>
              <span className="shrink-0 text-sm text-ad-muted" aria-hidden>Abrir ▾</span>
            </summary>
            <div className="mt-3 grid gap-3">
              <Field label="Tipo"><Select value={fields.kind} onChange={(e) => set("kind", e.target.value as GuideDoc["kind"])}><option value="defeito">Defeito</option><option value="peca">Peça</option></Select></Field>
              <TextField label="Nome curto (no caminho do topo da página)" value={fields.crumb} max={L.crumb} onChange={(v) => set("crumb", v)} />
              <TextField label="Título do cartão" value={fields.cardTitle} max={L.title} onChange={(v) => set("cardTitle", v)} />
              <Field label="Resumo do cartão" hint={`${fields.cardSummary.length}/${L.cardSummary} caracteres.`}><Textarea rows={2} value={fields.cardSummary} maxLength={L.cardSummary} onChange={(e) => set("cardSummary", e.target.value)} /></Field>
              <label className="flex min-h-11 items-center gap-2.5 text-sm"><input type="checkbox" checked={fields.maintenance !== false} onChange={(e) => set("maintenance", e.target.checked)} className="h-5 w-5 accent-[var(--ad-accent)]" />Mostrar na página de Manutenção</label>
              <p className="text-xs text-ad-muted">Frase nas categorias: escolhida em <Link href="/admin/guias/textos" className="ui-link">Textos que levam aos guias</Link>.</p>
            </div>
          </details>
        </Card>

        <div className="grid gap-3">
          <p className="text-xs text-ad-muted">{ready ? "“Publicar” põe na loja o que está na tela e pede o código do aplicativo." : `“Publicar” libera quando os ${checks.length} itens estiverem com “Sim” e pede o código do aplicativo.`}</p>
          <div onKeyDown={enterPublishes}><StepUpField stepUp={stepUp} id="su-guia" /></div>
          {errorCopy(true)}
          <div className="flex flex-wrap gap-2">{buttons(false)}</div>
          <ImpactPanel action="guide.publish" compact />
          <ImpactPanel action="guide.draft" compact />
        </div>
      </div>

      <div className={`min-w-0 lg:sticky lg:top-4 ${tab === "previa" ? "" : "max-lg:hidden"}`}>
        <GuidePreview doc={{ ...content, checks: [] }} targets={targets} texts={texts} others={others} />
      </div>
    </div>
  </form>);
}
