import { notFound } from "next/navigation";
import { ArrowDown, ArrowUp } from "lucide-react";
import { requireCurrentUser } from "@/lib/auth";
import { NotFoundError } from "@/lib/errors";
import { hasPermission } from "@/modules/auth/rbac";
import { getCaseForAdmin } from "@/modules/portfolio/portfolio.service";
import { listKinds } from "@/modules/portfolio/portfolio-kinds.service";
import { Badge, BackLink, Button, Card, EmptyState, Feedback, Input, PageHeader } from "@/components/admin/ui";
import { ConfirmButton } from "@/components/admin/confirm-button";
import { ImpactPanel } from "@/components/admin/impact-panel";
import { PageFeedback } from "@/components/admin/page-feedback";
import { adminMediaUrl } from "@/components/admin/portfolio-media";
import { PortfolioCaseForm } from "@/components/admin/portfolio-case-form";
import { PortfolioUploader } from "@/components/admin/portfolio-uploader";
import { PosterChanger } from "@/components/admin/poster-changer";
import { PortfolioCard } from "@/components/store/portfolio-card";
import { portfolioCaseView, type PortfolioMediaView } from "@/components/store/home-content";
import { kindText, PORTFOLIO_PHASE_LABEL, PORTFOLIO_PHASES, portfolioLimits, type PortfolioPhaseCode } from "@config/portfolio";
import { deleteCaseAction, moveMediaAction, publishCaseAction, removeMediaAction, unpublishCaseAction, updateCaseAction, updateMediaAction } from "../actions";

export const dynamic = "force-dynamic";
export const metadata = { title: "Trabalho" };

const size = (n: number) => `${(n / 1024 / 1024).toLocaleString("pt-BR", { maximumFractionDigits: 1, minimumFractionDigits: 1 })} MB`;
const secs = (ms: number) => `${Math.round(ms / 1000)} s`;

/**
 * TRABALHOS — editar um trabalho (docs/03-funcionalidades/TRABALHOS_E_MANUTENCAO.md §5.2): texto, fotos e vídeos de antes e de depois
 * (envio pela rota `/api/painel/trabalhos/[id]/midia`, um arquivo por vez; capa do vídeo automática e "Trocar capa" — §12), descrição para leitor de tela, ordem por botões, publicar com a confirmação (D-3),
 * tirar do ar e excluir. Tudo checado no serviço (`portfolio.write`).
 */
export default async function PortfolioCasePage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ msg?: string; erro?: string }> }) {
  const user = await requireCurrentUser();
  if (!hasPermission(user, "portfolio.write"))
    return (<div><PageHeader title="Trabalho" /><EmptyState title="Sem permissão" description="A tela Trabalhos é só da Administração." /></div>);
  const [{ id }, sp] = await Promise.all([params, searchParams]);
  let c: Awaited<ReturnType<typeof getCaseForAdmin>>;
  try { c = await getCaseForAdmin(user, id); } catch (e) { if (e instanceof NotFoundError) notFound(); throw e; }
  const byPhase = (p: PortfolioPhaseCode) => c.media.filter((m) => m.phase === p);
  const kt = kindText(c.kindRef);
  const kinds = (await listKinds()).filter((k) => k.active || k.code === c.kind);
  const published = c.status === "published";
  const ready = { text: true, before: byPhase("before").length > 0, after: byPhase("after").length > 0 };
  const canPublish = ready.before && ready.after;
  // prévia do card da loja (o MESMO componente), com os arquivos pela rota do painel (rascunho também)
  const view = (p: PortfolioPhaseCode): PortfolioMediaView | null => { const m = byPhase(p)[0]; if (!m) return null; const video = m.contentType === "video/mp4";
    return { src: adminMediaUrl(m.id), poster: video ? adminMediaUrl(m.id, true, m.posterRev) : null, video, alt: m.alt, width: m.width, height: m.height, durationMs: m.durationMs }; };
  const preview = { ...portfolioCaseView({ id: c.id, slug: c.slug, panelType: c.panelType, problem: c.problem, solution: c.solution, kind: c.kindRef,
    before: view("before"), after: view("after"), photos: c.media.filter((m) => m.contentType !== "video/mp4").length, videos: c.media.filter((m) => m.contentType === "video/mp4").length }),
    ...(published ? {} : { href: null }) };

  return (<div>
    <BackLink href="/admin/trabalhos">Voltar para Trabalhos</BackLink>
    <PageHeader title={c.panelType} breadcrumbs={[{ label: "Trabalhos", href: "/admin/trabalhos" }, { label: "Editar" }]}
      meta={published ? <Badge tone="success">Publicado</Badge> : <Badge>Rascunho</Badge>}
      description={published ? "Este trabalho está na loja. O que você mudar aqui aparece lá na hora." : "Rascunho: nada aparece na loja até você publicar."} />
    <PageFeedback sp={sp} />
    <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_22rem] xl:items-start">
    <div className="grid max-w-4xl gap-4">
      <Card as="section" className="p-4 sm:p-6" aria-labelledby="t-sobre">
        <h2 id="t-sobre" className="mb-4 flex items-center gap-2 text-base font-semibold"><Step n={1} />Sobre o serviço</h2>
        <PortfolioCaseForm action={updateCaseAction} id={c.id} version={c.version} published={published}
          initial={{ panelType: c.panelType, kind: c.kind, problem: c.problem, solution: c.solution }} kinds={kinds} />
      </Card>

      {PORTFOLIO_PHASES.map((p, n) => (
        <Card as="section" key={p} className="p-4 sm:p-6" aria-labelledby={`t-${p}`}>
          <h2 id={`t-${p}`} className="flex items-center gap-2 text-base font-semibold"><Step n={n + 2} />{PORTFOLIO_PHASE_LABEL[p]}</h2>
          <p className="mt-1 text-sm text-ad-muted">{kt[p]} Fotos JPG, PNG ou WebP; vídeos MP4 de até {secs(portfolioLimits.videoMaxMs)} e {size(portfolioLimits.videoMaxBytes)}.
            A localização das fotos e o som dos vídeos são retirados.</p>
          {n === 0 && <div className="mt-3"><Feedback kind="warning">Enquadre só o painel. Não mostre a oficina, rostos, placas de carro nem o nome do cliente sem autorização.
            Cortou o vídeo no celular? Salve como <strong>vídeo novo</strong> antes de enviar: alguns celulares só escondem o trecho cortado, e ele continua no arquivo.</Feedback></div>}
          {byPhase(p).length > 0 && <ol className="mt-4 grid gap-2.5">{byPhase(p).map((m, i, list) => {
            const video = m.contentType === "video/mp4";
            return (<li key={m.id} className="grid grid-cols-[6rem_minmax(0,1fr)] gap-3 rounded-xl border border-ad-line p-2.5 sm:grid-cols-[8rem_minmax(0,1fr)]">
              <div className="self-start overflow-hidden rounded-lg bg-[#0c0d10]">
                {video
                  ? <video src={adminMediaUrl(m.id)} poster={adminMediaUrl(m.id, true, m.posterRev)} controls muted playsInline preload="none" className="aspect-[4/3] w-full object-cover" aria-label={m.alt} />
                  : <>{/* eslint-disable-next-line @next/next/no-img-element -- arquivo PRIVADO servido pela rota protegida do painel */}
                    <img src={adminMediaUrl(m.id)} alt={m.alt} loading="lazy" className="aspect-[4/3] w-full object-cover" /></>}
              </div>
              <div className="grid min-w-0 content-start gap-2">
                <p className="text-sm font-semibold">{video ? `Vídeo · ${size(m.bytes)} · ${secs(m.durationMs ?? 0)}` : `Foto · ${size(m.bytes)}`}</p>
                <form action={updateMediaAction} className="flex flex-wrap gap-2">
                  <input type="hidden" name="$id" value={c.id} /><input type="hidden" name="mediaId" value={m.id} />
                  <label className="min-w-0 flex-1 basis-56"><span className="sr-only">Descrição para quem não enxerga a imagem</span>
                    <Input name="alt" defaultValue={m.alt} maxLength={portfolioLimits.text.alt} required /></label>
                  <Button type="submit" variant="secondary">Salvar</Button>
                </form>
                <p className="text-xs text-ad-muted">Descrição para quem não enxerga a imagem (leitor de tela).</p>
                <div className="flex flex-wrap gap-2">
                  {(["up", "down"] as const).map((d) => (
                    <form key={d} action={moveMediaAction}>
                      <input type="hidden" name="$id" value={c.id} /><input type="hidden" name="mediaId" value={m.id} /><input type="hidden" name="dir" value={d} />
                      <Button type="submit" variant="secondary" className="w-11 p-0" disabled={d === "up" ? i === 0 : i === list.length - 1} aria-label={`${d === "up" ? "Subir" : "Descer"}: ${m.alt}`}>
                        {d === "up" ? <ArrowUp className="h-4 w-4" aria-hidden /> : <ArrowDown className="h-4 w-4" aria-hidden />}
                      </Button>
                    </form>))}
                  <form action={removeMediaAction}>
                    <input type="hidden" name="$id" value={c.id} /><input type="hidden" name="mediaId" value={m.id} />
                    <ConfirmButton size="md" message={`Remover ${video ? "este vídeo" : "esta foto"}? O arquivo é apagado do servidor e não tem volta.`}>Remover</ConfirmButton>
                  </form>
                </div>
              </div>
              {/* trocar capa na LINHA INTEIRA: na coluna estreita ao lado da miniatura, o vídeo e os botões passavam da tela no celular */}
              {video && <div className="col-span-2 min-w-0"><PosterChanger caseId={c.id} mediaId={m.id} videoSrc={adminMediaUrl(m.id)} published={published} /></div>}
            </li>);
          })}</ol>}
          <PortfolioUploader caseId={c.id} phase={p} label={PORTFOLIO_PHASE_LABEL[p]} published={published} />
          {n === 1 && byPhase("before").length + byPhase("after").length > 0 && <div className="mt-3"><ImpactPanel action="portfolio.media_remove" compact /></div>}
        </Card>))}

      <Card as="section" className="p-4 sm:p-6" aria-labelledby="t-pub">
        <h2 id="t-pub" className="flex items-center gap-2 text-base font-semibold"><Step n={4} />Publicação</h2>
        {published
          ? <form action={unpublishCaseAction} className="mt-4 grid gap-3">
              <input type="hidden" name="$id" value={c.id} />
              <p className="text-sm">Publicado. Aparece na página de Manutenção e no início da loja.</p>
              <ImpactPanel action="portfolio.unpublish" />
              <div><Button type="submit" variant="secondary">Tirar do ar</Button></div>
            </form>
          : <form action={publishCaseAction} className="mt-4 grid gap-3">
              <input type="hidden" name="$id" value={c.id} />
              <ul className="grid gap-1.5 text-sm">
                <Check ok={ready.text}>Tipo de painel, “{kt.problem}” e “{kt.solution}” preenchidos</Check>
                <Check ok={ready.before}>Pelo menos 1 foto ou vídeo de antes</Check>
                <Check ok={ready.after}>Pelo menos 1 foto ou vídeo de depois</Check>
              </ul>
              <label className="flex items-start gap-3 rounded-xl border border-ad-line-strong p-3 text-sm leading-relaxed">
                <input type="checkbox" name="confirmPrivacy" required className="mt-1 h-5 w-5 shrink-0 accent-[var(--ad-accent)]" />
                <span>Conferi: não aparece rosto, placa de carro, endereço nem dado do cliente — ou o cliente autorizou — e não aparece a oficina.</span>
              </label>
              <ImpactPanel action="portfolio.publish" />
              <div><Button type="submit" disabled={!canPublish}>Publicar na loja</Button></div>
              {!canPublish && <p className="text-xs text-ad-muted">Envie pelo menos uma foto ou vídeo de antes e um de depois para publicar.</p>}
            </form>}
        <div className="mt-6 grid gap-3 border-t border-ad-line pt-5">
          <ImpactPanel action="portfolio.delete" compact />
          <form action={deleteCaseAction}>
            <input type="hidden" name="$id" value={c.id} />
            <ConfirmButton size="md" message={`Excluir o trabalho “${c.panelType}”, com todas as fotos e vídeos? Não tem volta.`}>Excluir trabalho</ConfirmButton>
          </form>
        </div>
      </Card>
    </div>
    <aside aria-labelledby="t-previa" className="xl:sticky xl:top-4">
      <Card className="p-4">
        <h2 id="t-previa" className="mb-3 text-sm font-medium text-ad-muted">Como vai aparecer na loja</h2>
        <div className="store rounded-2xl bg-transparent">{/* o card da loja usa as cores da loja */}<PortfolioCard item={preview} /></div>
        {!published && <p className="mt-3 text-xs text-ad-muted">Rascunho: só você vê. Na loja, o card leva à página do trabalho depois de publicar.</p>}
      </Card>
    </aside>
    </div>
  </div>);
}

function Step({ n }: { n: number }) {
  return <span aria-hidden className="grid h-6 w-6 place-items-center rounded-full bg-ad-accent text-xs font-semibold text-ad-on-accent">{n}</span>;
}
function Check({ ok, children }: { ok: boolean; children: React.ReactNode }) {
  return <li className="flex items-center gap-2"><span aria-hidden className={ok ? "font-bold text-ad-success" : "font-bold text-ad-danger"}>{ok ? "✓" : "✗"}</span>
    <span>{children}<span className="sr-only">{ok ? " (pronto)" : " (falta)"}</span></span></li>;
}
