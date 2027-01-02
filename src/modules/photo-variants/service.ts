import { randomUUID } from "node:crypto";
import { mkdir, readFile, realpath, rename, stat, unlink, writeFile } from "node:fs/promises";
import path from "node:path";
import { photoVariants } from "@config/photo-variants";
import { isJpegSpec, originalAndCachePaths, originalContentType, safeOriginalRel, type VariantSpec } from "./paths";
import { squareFrom } from "./square";

/**
 * Variantes leves das fotos de produto (Arq 42b). Dado o caminho de um ORIGINAL e uma largura da lista fixa, devolve o WebP reduzido (gerado na
 * 1ª visita e guardado em `<UPLOAD_DIR>/_variantes/<largura>/<caminho>.webp`) — ou, se algo falhar (conversão, tempo, fila cheia, disco), o próprio ORIGINAL:
 * a loja nunca fica com imagem quebrada por causa desta camada. O original e o banco nunca são alterados.
 *
 * Defesas (rota pública que lê do disco): caminho validado em `paths.ts`; depois, `realpath` do original (symlink para fora da pasta de uploads
 * ou para dentro de `_variantes` = não encontrado); só arquivo comum, no máximo `maxOriginalBytes` e `maxInputPixels`; no máximo `maxConcurrent`
 * conversões ao mesmo tempo, com teto de espera; pedidos iguais ao mesmo tempo dividem UMA conversão; escrita no cache por arquivo temporário + `rename`.
 */
/**
 * O sharp é carregado SÓ na hora de converter (r239 M1): se o binário nativo faltar/for incompatível (troca de imagem base, `--ignore-scripts`, outra
 * arquitetura) o `import` lança — aqui isso cai no `catch` da conversão e a rota responde o ORIGINAL, em vez de derrubar o módulo (500 em todo `/fotos`).
 * Uma vez falhou, não tenta de novo até reiniciar (a falha é de instalação, não passageira).
 */
type SharpFn = (typeof import("sharp"))["default"];
let sharpLoad: Promise<SharpFn | null> | null = null;
export function loadSharp(importer: () => Promise<{ default: SharpFn }> = () => import("sharp")): Promise<SharpFn | null> {
  sharpLoad ??= importer().then((m) => { m.default.cache(false); m.default.concurrency(1); return m.default; })   // sem cache de imagens na memória; 1 thread: deixa 1 vCPU livre
    .catch((e) => { console.error("[fotos] sharp indisponível — respondendo os originais:", (e as NodeJS.ErrnoException).code ?? (e as Error).name); return null; });
  return sharpLoad;
}
/** só para testes */
export function resetSharpLoadForTests() { sharpLoad = null; }

export type VariantResult =
  | { kind: "variant"; data: Buffer; contentType: "image/webp" | "image/jpeg" }   // jpeg = imagem de compartilhamento (`og`, Arq 50) ou foto quadrada (`sq`, Arq 43)
  | { kind: "original"; data: Buffer; contentType: string }   // fallback: conversão falhou/estourou o tempo/arquivo grande demais ou a variante não é possível
  | { kind: "notfound" };

/** Fila com teto: no máximo `max` tarefas ao mesmo tempo; quem espera mais que `waitMs` desiste (devolve null). */
export class Limiter {
  private active = 0;
  private readonly waiters: Array<{ go: () => void }> = [];
  constructor(private readonly max: number) {}
  get running() { return this.active; }
  get waiting() { return this.waiters.length; }
  private acquire(waitMs: number): Promise<boolean> {
    if (this.active < this.max) { this.active++; return Promise.resolve(true); }
    return new Promise((resolve) => {
      const w = { go: () => { clearTimeout(timer); this.active++; resolve(true); } };
      const timer = setTimeout(() => { const i = this.waiters.indexOf(w); if (i >= 0) this.waiters.splice(i, 1); resolve(false); }, Math.max(0, waitMs));
      this.waiters.push(w);
    });
  }
  private release() { this.active--; this.waiters.shift()?.go(); }
  /** `null` = não deu tempo de começar. A tarefa que já começou sempre libera a vaga ao terminar (mesmo se der erro). */
  async run<T>(fn: () => Promise<T>, waitMs: number): Promise<T | null> {
    if (!(await this.acquire(waitMs))) return null;
    try { return await fn(); } finally { this.release(); }
  }
}

export type VariantDeps = {
  root: string;
  limiter?: Limiter;
  timeoutMs?: number;
  /** troca a conversão (testes: lenta, quebrada); o padrão usa o sharp */
  convert?: (original: Buffer, width: number) => Promise<Buffer>;
  /** troca a conversão da imagem de compartilhamento (`og`); o padrão usa o sharp */
  convertShare?: (original: Buffer) => Promise<Buffer>;
  /** troca a conversão da foto quadrada (`sq`, Arq 43); `null` = "esta foto fica como está" (decisão, não erro). O padrão usa o sharp */
  convertSquare?: (original: Buffer) => Promise<Buffer | null>;
};

async function sharpConvert(original: Buffer, width: number): Promise<Buffer> {
  const sharp = await loadSharp();
  if (!sharp) throw new Error("sharp indisponível");
  return sharp(original, { limitInputPixels: photoVariants.maxInputPixels, failOn: "error" })
    .rotate()                                                  // respeita a orientação EXIF, se houver (os envios já saem sem metadados)
    .resize({ width, withoutEnlargement: true })
    .webp({ quality: photoVariants.quality })
    .toBuffer();
}

/**
 * Imagem de compartilhamento (Arq 50): JPEG `share.width`×`share.height` com a foto INTEIRA (`contain`, nunca corta) sobre fundo branco (PNG com transparência é achatado no
 * branco — JPEG não tem transparência), qualidade em degraus até caber em `share.maxBytes`. Devolve a menor tentativa; quem chama recusa se ainda passar do limite.
 */
async function sharpShare(original: Buffer): Promise<Buffer> {
  const sharp = await loadSharp();
  if (!sharp) throw new Error("sharp indisponível");
  const { width, height, background, qualities, maxBytes } = photoVariants.share;
  const { data, info } = await sharp(original, { limitInputPixels: photoVariants.maxInputPixels, failOn: "error" })
    .rotate()
    .resize({ width, height, fit: "contain", background })
    .flatten({ background })
    .raw().toBuffer({ resolveWithObject: true });                // decodifica e redimensiona UMA vez; só a codificação se repete
  let out = Buffer.alloc(0);
  for (const quality of qualities) {
    out = await sharp(data, { raw: { width: info.width, height: info.height, channels: info.channels } }).jpeg({ quality, mozjpeg: true, chromaSubsampling: "4:2:0" }).toBuffer();
    if (out.length <= maxBytes) break;
  }
  return out;
}

/** Foto quadrada para o Google (Arq 43): o desenho e os critérios estão em `square.ts`; `null` = fica a original. */
async function sharpSquare(original: Buffer): Promise<Buffer | null> {
  const sharp = await loadSharp();
  if (!sharp) throw new Error("sharp indisponível");
  const r = await squareFrom(original, sharp);
  return r.kind === "square" ? r.data : null;
}

/** Resolve o original de verdade (sem symlink para fora) — null se não existir, não for arquivo comum ou escapar da pasta de uploads. */
async function realOriginal(root: string, file: string): Promise<{ real: string; size: number; mtimeMs: number } | null> {
  try {
    const [realRoot, real] = await Promise.all([realpath(root), realpath(file)]);
    const cacheRoot = path.join(realRoot, photoVariants.cacheDir);
    if (!real.startsWith(realRoot + path.sep) || real.startsWith(cacheRoot + path.sep)) return null;
    const s = await stat(real);
    return s.isFile() ? { real, size: s.size, mtimeMs: s.mtimeMs } : null;
  } catch { return null; }
}

export function createVariantService(deps: VariantDeps) {
  const limiter = deps.limiter ?? new Limiter(photoVariants.maxConcurrent);
  const timeoutMs = deps.timeoutMs ?? photoVariants.timeoutMs;
  const convert = deps.convert ?? sharpConvert;
  const convertShare = deps.convertShare ?? sharpShare;
  const convertSquare = deps.convertSquare ?? sharpSquare;
  const inflight = new Map<string, Promise<Buffer | null>>();
  /** Fotos que a quadrada decidiu deixar como estão (fundo escuro, transparente…): a decisão não muda enquanto o arquivo for o mesmo, então não se analisa de novo a cada visita. Limitada. */
  const keepAsIs = new Set<string>();
  const KEEP_MAX = 2000;

  async function readCache(cache: string, originalMtimeMs: number): Promise<Buffer | null> {
    try {
      const s = await stat(cache);
      if (!s.isFile() || s.mtimeMs < originalMtimeMs) return null;       // original trocado depois: refaz
      return await readFile(cache);
    } catch { return null; }
  }

  /** Converte e grava no cache (temporário + rename). null = não foi possível (o chamador responde o original). */
  async function build(real: string, cache: string, spec: VariantSpec, key: string, keepKey: string): Promise<Buffer | null> {
    const existing = inflight.get(key);
    if (existing) return existing;                                       // pedidos iguais ao mesmo tempo dividem uma conversão
    const job = (async () => {
      const deadline = Date.now() + timeoutMs;
      let timer: NodeJS.Timeout | undefined;
      const timeout = new Promise<null>((r) => { timer = setTimeout(() => { console.error("[fotos] tempo esgotado (conversão lenta ou fila cheia) — respondendo o original"); r(null); }, timeoutMs); });
      try {
        const work = limiter.run(async () => {
          const original = await readFile(real);
          let data: Buffer | null;
          if (spec === photoVariants.square.token) {
            data = await convertSquare(original);
            if (data === null) { if (keepAsIs.size >= KEEP_MAX) keepAsIs.clear(); keepAsIs.add(keepKey); return null; }   // decisão, não erro: fica a original, sem gravar
          } else data = spec === photoVariants.share.token ? await convertShare(original) : await convert(original, spec);
          if (data.length === 0) return null;
          if (spec === photoVariants.share.token && data.length > photoVariants.share.maxBytes) {   // nunca grava nem serve imagem de compartilhamento pesada: o WhatsApp a ignoraria de qualquer jeito
            console.error("[fotos] foto de compartilhamento acima do limite — respondendo o original");
            return null;
          }
          if (spec === photoVariants.square.token && data.length > photoVariants.square.maxBytes) {   // idem para a quadrada do Google
            console.error("[fotos] foto quadrada acima do limite — respondendo o original");
            return null;
          }
          await mkdir(path.dirname(cache), { recursive: true });
          const tmp = `${cache}.${process.pid}.${randomUUID()}.tmp`;
          try { await writeFile(tmp, data); await rename(tmp, cache); }    // outro pedido (ou processo) pode ter gravado antes: o rename troca por arquivo igual
          catch (e) { await unlink(tmp).catch(() => undefined); throw e; }
          return data;
        }, deadline - Date.now());
        work.catch(() => undefined);                                     // se o tempo estourar, a conversão em andamento termina sozinha sem erro solto
        return await Promise.race([work, timeout]);
      } catch (e) {
        console.error("[fotos] conversão falhou:", (e as NodeJS.ErrnoException).code ?? (e as Error).name);   // código (ENOSPC, EACCES…) ou nome; sem caminho, sem conteúdo
        return null;
      } finally { clearTimeout(timer); inflight.delete(key); }
    })();
    inflight.set(key, job);
    return job;
  }

  return {
    /** `parts` = segmentos do caminho depois de `/fotos/<versão>/<largura>/`; `spec` = largura JÁ validada pela lista, ou `"og"` (imagem de compartilhamento, JPEG). */
    async serve(parts: string[], spec: VariantSpec): Promise<VariantResult> {
      const type = spec === photoVariants.share.token ? photoVariants.share.type : spec === photoVariants.square.token ? photoVariants.square.type : "image/webp" as const;
      const rel = safeOriginalRel(parts);
      if (!rel) return { kind: "notfound" };
      const paths = originalAndCachePaths(deps.root, rel, spec);
      if (!paths) return { kind: "notfound" };
      const orig = await realOriginal(deps.root, paths.original);
      if (!orig) return { kind: "notfound" };

      const original = async (): Promise<VariantResult> => {
        try { return { kind: "original", data: await readFile(orig.real), contentType: originalContentType(rel) }; }
        catch { return { kind: "notfound" }; }
      };
      if (orig.size > photoVariants.maxOriginalBytes) return original();

      const cached = await readCache(paths.cache, orig.mtimeMs);
      if (cached) return { kind: "variant", data: cached, contentType: type };
      const keepKey = `${rel}:${orig.mtimeMs}`;
      if (spec === photoVariants.square.token && keepAsIs.has(keepKey)) return original();
      const made = await build(orig.real, paths.cache, spec, `${spec}:${rel}`, keepKey);
      return made ? { kind: "variant", data: made, contentType: type } : original();
    },
    /** Interruptor desligado (`photoVariants.enabled = false`): devolve o ORIGINAL pelo mesmo caminho validado, sem converter nem tocar no cache. */
    async serveOriginal(parts: string[]): Promise<VariantResult> {
      const rel = safeOriginalRel(parts);
      if (!rel) return { kind: "notfound" };
      const paths = originalAndCachePaths(deps.root, rel, photoVariants.widths[0]);
      if (!paths) return { kind: "notfound" };
      const orig = await realOriginal(deps.root, paths.original);
      if (!orig) return { kind: "notfound" };
      try { return { kind: "original", data: await readFile(orig.real), contentType: originalContentType(rel) }; } catch { return { kind: "notfound" }; }
    },
    /** só para testes */
    get pending() { return inflight.size; },
  };
}

let shared: ReturnType<typeof createVariantService> | null = null;
/** O serviço da loja (um por processo: a fila é compartilhada por todos os pedidos). */
export function variantService(root: string) {
  if (!shared) shared = createVariantService({ root });
  return shared;
}
