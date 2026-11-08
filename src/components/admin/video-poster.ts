/**
 * CAPA DO VÍDEO tirada no NAVEGADOR do painel (Trabalhos — TRABALHOS_E_MANUTENCAO.md §12). Conforto só: o servidor valida a capa pelo
 * CONTEÚDO como qualquer foto (`validatePortfolioPoster`/`validatePortfolioFile`). Sem dependência nova e sem ffmpeg no servidor.
 *
 * Por que a versão antiga falhava no iPhone (achado do Arquiteto 30, 06/11): o `<video>` ficava FORA da página. O Safari do iPhone não
 * carrega (ignora `preload`) nem decodifica quadro de vídeo que não está no documento, e o prazo de 10 s acabava → "Escolha uma foto
 * de capa" → o dono tirava print. Agora:
 *  1. o `<video>` entra na página (1 px, invisível, sem clique) e recebe `load()` explícito; `play()` mudo destrava o Safari;
 *  2. tenta vários instantes (1 s, 0,5 s, 2 s, ¼ e ½ do vídeo) e PULA quadro preto/vazio (vídeo que começa escuro);
 *  3. espera o quadro de verdade chegar (`requestVideoFrameCallback` quando existe) antes de desenhar;
 *  4. se mesmo assim falhar, a tela mostra o PRÓPRIO vídeo para o dono escolher o quadro com um toque (`frameFromVideo`), e só no fim
 *     a foto — nunca print.
 * Funções puras (`posterTimes`, `frameIsBlank`) são testadas sem navegador; o resto pelo E2E (Chrome, computador e celular).
 */

/** Maior lado da capa (px) — a capa é miniatura; 1280 cabe folgado nos 2 MB do servidor em JPEG 0,85. */
export const POSTER_MAX_SIDE = 1280;
const JPEG_QUALITY = 0.85;

/** Instantes (em segundos) a tentar, na ordem, sem repetir e sempre dentro do vídeo. Vídeo sem duração conhecida: só os fixos. */
export function posterTimes(duration: number): number[] {
  const d = Number.isFinite(duration) && duration > 0 ? duration : 0;
  const raw = d ? [1, 0.5, 2, d * 0.25, d * 0.5, 0.1] : [1, 0.5, 0.1];
  const inside = raw.map((t) => (d ? Math.min(t, Math.max(0, d - 0.05)) : t)).map((t) => Math.round(t * 100) / 100);
  return [...new Set(inside)].filter((t) => t >= 0);
}

/**
 * Quadro "vazio": quase todo preto (brilho médio baixo) ou de uma cor só (pouca variação) — tela preta do começo do vídeo, quadro
 * ainda não decodificado (transparente) ou cinza chapado. `rgba` = pixels de uma miniatura (ex.: 32×18).
 */
export function frameIsBlank(rgba: ArrayLike<number>): boolean {
  let n = 0, sum = 0, sum2 = 0, opaque = 0;
  for (let i = 0; i + 3 < rgba.length; i += 4) {
    const y = 0.2126 * rgba[i] + 0.7152 * rgba[i + 1] + 0.0722 * rgba[i + 2];
    n++; sum += y; sum2 += y * y; if (rgba[i + 3] > 200) opaque++;
  }
  if (!n || opaque < n * 0.9) return true;
  const mean = sum / n; const sd = Math.sqrt(Math.max(0, sum2 / n - mean * mean));
  return mean < 18 || sd < 4;
}

/** Nota do quadro para escolher "o menos ruim" quando todos parecem vazios: brilho + variação. */
function frameScore(rgba: ArrayLike<number>): number {
  let n = 0, sum = 0, sum2 = 0;
  for (let i = 0; i + 3 < rgba.length; i += 4) { const y = 0.2126 * rgba[i] + 0.7152 * rgba[i + 1] + 0.0722 * rgba[i + 2]; n++; sum += y; sum2 += y * y; }
  const mean = n ? sum / n : 0; return mean + Math.sqrt(Math.max(0, (n ? sum2 / n : 0) - mean * mean)) * 2;
}

const wait = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
/** Espera um evento do vídeo, com prazo. `true` = aconteceu. */
function once(v: HTMLVideoElement, event: string, ms: number): Promise<boolean> {
  return new Promise((resolve) => {
    const t = setTimeout(() => { v.removeEventListener(event, on); resolve(false); }, ms);
    const on = () => { clearTimeout(t); resolve(true); };
    v.addEventListener(event, on, { once: true });
  });
}
/** O quadro pedido chegou à tela (Chrome/Safari novos); senão, um respiro curto. */
async function frameReady(v: HTMLVideoElement) {
  const rvfc = (v as HTMLVideoElement & { requestVideoFrameCallback?: (cb: () => void) => number }).requestVideoFrameCallback;
  if (typeof rvfc === "function") await Promise.race([new Promise<void>((r) => rvfc.call(v, () => r())), wait(400)]);
  else await wait(120);
}

/** `play()` mudo e pausa: destrava o carregamento no Safari. Com prazo — a promessa do play pode nunca voltar. */
async function nudge(v: HTMLVideoElement) {
  await Promise.race([v.play().then(() => undefined, () => undefined), wait(2500)]);
  v.pause();
}

async function seekTo(v: HTMLVideoElement, t: number): Promise<boolean> {
  if (Math.abs(v.currentTime - t) < 0.01 && v.readyState >= 2) return true;
  const seeked = once(v, "seeked", 4000);
  try { v.currentTime = t; } catch { return false; }
  return seeked;
}

function sample(v: HTMLVideoElement): Uint8ClampedArray | null {
  const c = document.createElement("canvas"); c.width = 32; c.height = 18;
  const g = c.getContext("2d", { willReadFrequently: true }); if (!g) return null;
  try { g.drawImage(v, 0, 0, 32, 18); return g.getImageData(0, 0, 32, 18).data; } catch { return null; }
}

/** O quadro que o `<video>` mostra AGORA → JPEG (≤ 1280 px). Usado também pelo "Usar este quadro" (vídeo visível, tocado pelo dono). */
export function frameFromVideo(v: HTMLVideoElement): Promise<Blob | null> {
  const w = v.videoWidth, h = v.videoHeight;
  if (!w || !h) return Promise.resolve(null);
  const scale = Math.min(1, POSTER_MAX_SIDE / Math.max(w, h));
  const c = document.createElement("canvas"); c.width = Math.max(1, Math.round(w * scale)); c.height = Math.max(1, Math.round(h * scale));
  const g = c.getContext("2d"); if (!g) return Promise.resolve(null);
  try { g.drawImage(v, 0, 0, c.width, c.height); } catch { return Promise.resolve(null); }
  return new Promise((resolve) => c.toBlob((b) => resolve(b && b.size > 0 ? b : null), "image/jpeg", JPEG_QUALITY));
}

/**
 * Capa automática de um vídeo escolhido (arquivo do aparelho). `null` = este navegador não conseguiu (a tela oferece escolher o quadro
 * com um toque ou uma foto). Nunca lança. Prazo total ~20 s (vídeo grande no celular).
 */
export async function autoPoster(file: Blob): Promise<Blob | null> {
  const url = URL.createObjectURL(file);
  const v = document.createElement("video");
  v.muted = true; v.defaultMuted = true; v.playsInline = true; v.preload = "auto";
  v.setAttribute("muted", ""); v.setAttribute("playsinline", ""); v.setAttribute("webkit-playsinline", ""); v.setAttribute("aria-hidden", "true");
  v.tabIndex = -1;
  // NA página (o Safari do iPhone não decodifica vídeo solto), mas sem aparecer nem receber clique
  Object.assign(v.style, { position: "fixed", left: "0", top: "0", width: "2px", height: "2px", opacity: "0.01", pointerEvents: "none", zIndex: "-1" });
  const deadline = Date.now() + 20_000;
  try {
    document.body.appendChild(v);
    const meta = once(v, "loadedmetadata", 8000);
    v.src = url; v.load();
    if (!(await meta) && v.readyState < 1) {
      // Safari pode só carregar depois de um play(): mudo e inline, é permitido sem toque
      await nudge(v);
      if (v.readyState < 1 && !(await once(v, "loadedmetadata", 4000))) return null;
    }
    if (!v.videoWidth) { await once(v, "loadeddata", 3000); if (!v.videoWidth) return null; }
    let best: { t: number; score: number } | null = null; let primed = false;
    for (const t of posterTimes(v.duration)) {
      if (Date.now() > deadline) break;
      let ok = await seekTo(v, t);
      if (!ok && !primed) { primed = true; await nudge(v); ok = await seekTo(v, t); }
      if (!ok) continue;
      await frameReady(v);
      const px = sample(v); if (!px) continue;
      if (!frameIsBlank(px)) return await frameFromVideo(v);
      const score = frameScore(px); if (!best || score > best.score) best = { t, score };
    }
    // todos parecem vazios (ex.: vídeo noturno): usa o mais claro — melhor que nenhum; o dono troca se quiser
    if (best && Date.now() <= deadline && (await seekTo(v, best.t))) { await frameReady(v); return await frameFromVideo(v); }
    return null;
  } catch { return null; }
  finally { v.pause(); v.removeAttribute("src"); v.load(); v.remove(); URL.revokeObjectURL(url); }
}
