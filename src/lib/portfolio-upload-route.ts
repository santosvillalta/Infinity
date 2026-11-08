/**
 * ENVIO de foto/vídeo da tela Trabalhos (`POST /api/painel/trabalhos/[id]/midia` — fora do middleware do `/admin`, que corta o corpo em
 * 10 MB). Rota própria porque Server Actions limitam o corpo a 1 MB.
 * Um arquivo por envio (o celular perde só aquele se a rede cair). Defesas ANTES de ler o corpo: as comuns do painel (`guardPanelUpload`:
 * mesma origem (CSRF) → tamanho declarado (sem ele, recusa) → permissão → multipart → limite por pessoa). Depois: tamanho real de cada
 * parte → tipo pelo CONTEÚDO, limpeza (`validatePortfolioFile`) → serviço (trava, tetos, nada órfão). Desenho:
 * docs/03-funcionalidades/TRABALHOS_E_MANUTENCAO.md §4.1.
 */
import { DomainError, NotFoundError } from "@/lib/errors";
import { guardPanelUpload, isUploadFile as isFile, panelJson as json } from "@/lib/panel-upload-guard";
import { createRateLimiter } from "@/lib/rate-limit";
import type { SessionUser } from "@/modules/auth/rbac";
import { addMedia, replacePoster } from "@/modules/portfolio/portfolio.service";
import { validatePortfolioFile, validatePortfolioPoster } from "@/modules/portfolio/media-validate";
import { portfolioLimits as L } from "@config/portfolio";

const limiter = createRateLimiter(L.uploadRate);
const TOO_BIG = "Arquivo grande demais. Vídeo até 20 MB e foto até 8 MB.";

export async function handlePortfolioUpload(req: Request, user: SessionUser, caseId: string): Promise<Response> {
  const recusa = guardPanelUpload(req, user, { permission: "portfolio.write", requestMaxBytes: L.requestMaxBytes, tooBig: TOO_BIG,
    forbidden: "Sem permissão para a tela Trabalhos.", limiter, rateKey: "trabalhos" });
  if (recusa) return recusa;

  let form: FormData;
  try { form = await req.formData(); } catch { return json(400, { error: "Não foi possível ler o envio." }); }
  const file = form.get("file"); const poster = form.get("poster");
  if (!isFile(file) || file.size === 0) return json(400, { error: "Escolha uma foto ou um vídeo.", field: "file" });
  if (file.size > Math.max(L.photoMaxBytes, L.videoMaxBytes)) return json(413, { error: TOO_BIG, field: "file" });
  if (isFile(poster) && poster.size > L.posterMaxBytes) return json(413, { error: "A capa do vídeo é grande demais.", field: "file" });
  try {
    const upload = validatePortfolioFile({ bytes: Buffer.from(await file.arrayBuffer()), name: file.name, declaredType: file.type,
      poster: isFile(poster) && poster.size ? Buffer.from(await poster.arrayBuffer()) : null });
    const r = await addMedia(user, caseId, { phase: form.get("phase"), file: upload, alt: form.get("alt"), confirmPrivacy: form.get("confirmPrivacy") === "on" });
    return json(200, { ok: true, id: r.id });
  } catch (e) {
    if (e instanceof NotFoundError) return json(404, { error: e.message });
    if (e instanceof DomainError) return json(400, { error: e.message, field: e.field ?? null });
    console.error("[trabalhos:envio]", (e as Error).name);                     // sem conteúdo, nome de arquivo nem caminho
    return json(500, { error: "Não foi possível enviar agora. Tente de novo em instantes." });
  }
}

/** Corpo do "Trocar capa": a foto (até `posterMaxBytes`) + folga do multipart. */
const POSTER_REQUEST_MAX = L.posterMaxBytes + 256 * 1024;

/**
 * TROCAR A CAPA de um vídeo já enviado (`POST /api/painel/trabalhos/[id]/midia/[mediaId]/capa` — TRABALHOS_E_MANUTENCAO.md §12).
 * As MESMAS defesas do envio, na mesma ordem (`guardPanelUpload`: mesma origem → tamanho declarado → permissão → multipart → limite
 * por pessoa, que é o MESMO contador do envio), com teto de corpo de 2 MB + folga; depois a capa pelo CONTEÚDO (`validatePortfolioPoster`)
 * e o serviço (trava, confirmação de publicado, teto de espaço, capa antiga apagada).
 */
export async function handlePortfolioPosterUpload(req: Request, user: SessionUser, caseId: string, mediaId: string): Promise<Response> {
  const recusa = guardPanelUpload(req, user, { permission: "portfolio.write", requestMaxBytes: POSTER_REQUEST_MAX, tooBig: "A capa do vídeo pode ter até 2 MB.",
    forbidden: "Sem permissão para a tela Trabalhos.", limiter, rateKey: "trabalhos" });
  if (recusa) return recusa;

  let form: FormData;
  try { form = await req.formData(); } catch { return json(400, { error: "Não foi possível ler o envio." }); }
  const poster = form.get("poster");
  if (!isFile(poster) || poster.size === 0) return json(400, { error: "Escolha um quadro do vídeo ou uma foto para capa.", field: "file" });
  if (poster.size > L.posterMaxBytes) return json(413, { error: "A capa do vídeo pode ter até 2 MB.", field: "file" });
  try {
    const image = validatePortfolioPoster(Buffer.from(await poster.arrayBuffer()));
    const r = await replacePoster(user, caseId, mediaId, { poster: image, confirmPrivacy: form.get("confirmPrivacy") === "on" });
    return json(200, { ok: true, id: r.id, ...(r.oldPosterPending ? { warning: "Capa trocada. A capa antiga não pôde ser apagada do servidor agora; ficou anotada para limpeza." } : {}) });
  } catch (e) {
    if (e instanceof NotFoundError) return json(404, { error: e.message });
    if (e instanceof DomainError) return json(400, { error: e.message, field: e.field ?? null });
    console.error("[trabalhos:capa]", (e as Error).name);                      // sem conteúdo, nome de arquivo nem caminho
    return json(500, { error: "Não foi possível trocar a capa agora. Tente de novo em instantes." });
  }
}
