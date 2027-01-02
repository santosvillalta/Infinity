import { photoVariants } from "@config/photo-variants";
import { uploadRoot } from "@/integrations/storage/local/local-storage";
import { variantService } from "./service";
import { localProductPhotoRel, safeOriginalRel } from "./photo-url";
import { squareImageUrl } from "./square-image";

/**
 * Esquenta a foto quadrada dos produtos (Arq 43; docs/03-funcionalidades/FOTO_QUADRADA_NO_GOOGLE.md §5) para que a 1ª visita do robô do Google não seja lenta: quando ele vem buscar a
 * imagem, ela já está pronta em disco. Dois gatilhos, ambos SEM esperar e sem poder falhar a página:
 *  - `warmSquareImage`: ao montar a página do produto (o robô lê a página antes das imagens) esquenta a foto principal daquele produto;
 *  - `warmSquareSweep`: ao montar o mapa do site (o robô o lê antes de tudo) esquenta a principal de cada produto, UMA por vez e com pausa entre elas, para não ocupar a fila única
 *    de conversão (1 por vez, a VPS tem 2 vCPU) e atrasar as fotos que os visitantes estão pedindo. Uma varredura por vez; no máximo `SWEEP_MAX` fotos.
 * Tudo passa pelo mesmo serviço (mesma fila, mesmo teto de 8 s, mesmas travas de caminho): o que se acrescenta aqui é só "pedir antes". Cada foto é esquentada uma vez por processo.
 * As funções devolvem a promessa só para os testes esperarem; quem chama não espera.
 */
const warmed = new Set<string>();
const MAX_KNOWN = 2000;
export const SWEEP_MAX = 200;
export const SWEEP_PAUSE_MS = 750;

/** Pede a quadrada de `rel` (products/<pasta>/<arquivo>). true = de fato pediu ao serviço (não estava esquentada). Nunca lança. */
async function warmRel(rel: string): Promise<boolean> {
  if (warmed.has(rel)) return false;
  if (warmed.size >= MAX_KNOWN) warmed.clear();
  warmed.add(rel);
  try { await variantService(uploadRoot()).serve(rel.split("/"), photoVariants.square.token); return true; }
  catch (e) {
    warmed.delete(rel);                                                   // falhou: deixa tentar de novo na próxima visita
    console.error("[fotos] esquentar a foto quadrada falhou:", (e as NodeJS.ErrnoException).code ?? (e as Error).name);   // código ou nome; sem caminho
    return true;
  }
}

/** `originalUrl` = a URL da foto como está no cadastro (`/uploads/products/…`). */
export async function warmSquareImage(originalUrl: string | null | undefined): Promise<void> {
  const rel = squareImageUrl(originalUrl) ? localProductPhotoRel(originalUrl) : null;
  if (rel) await warmRel(rel);
}

/** Do endereço da quadrada (absoluto ou não, como sai no mapa do site) de volta ao caminho do original; null se não for um endereço `sq` válido. */
function relOfSquareUrl(u: string | undefined): string | null {
  if (!u) return null;
  try {
    const prefix = `/fotos/${photoVariants.version}/${photoVariants.square.token}/`;
    const p = new URL(u, "http://local").pathname;
    return p.startsWith(prefix) ? safeOriginalRel(decodeURIComponent(p.slice(prefix.length)).split("/")) : null;
  } catch { return null; }
}

let sweeping = false;
export async function warmSquareSweep(squareUrls: (string | undefined)[], pauseMs: number = SWEEP_PAUSE_MS): Promise<void> {
  if (sweeping || !photoVariants.enabled || !photoVariants.square.enabled) return;
  sweeping = true;
  try {
    const rels = [...new Set(squareUrls.map(relOfSquareUrl).filter((r): r is string => r !== null))].slice(0, SWEEP_MAX);
    for (const rel of rels) if (await warmRel(rel) && pauseMs > 0) await new Promise((r) => setTimeout(r, pauseMs));
  } finally { sweeping = false; }
}
