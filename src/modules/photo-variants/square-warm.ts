import { uploadRoot } from "@/integrations/storage/local/local-storage";
import { variantService } from "./service";
import { squareImageUrl } from "./square-image";
import { localProductPhotoRel } from "./photo-url";

/**
 * Esquenta a foto quadrada de um produto (Arq 43; docs/03-funcionalidades/FOTO_QUADRADA_NO_GOOGLE.md §5): chamada ao montar a página do produto, SEM esperar, para que quando o robô
 * do Google vier buscar a imagem (depois de ler a página) ela já esteja pronta em disco e a primeira visita dele não seja lenta. Passa pelo mesmo serviço (mesma fila de 1 conversão,
 * mesmo teto de 8 s, mesmas travas de caminho): o que esta função acrescenta é só "pedir antes". Nunca lança e nunca atrasa a página; cada foto é esquentada uma vez por processo.
 * Devolve a promessa só para os testes esperarem.
 */
const warmed = new Set<string>();
const MAX = 2000;

export function warmSquareImage(originalUrl: string | null | undefined): Promise<void> {
  const rel = squareImageUrl(originalUrl) ? localProductPhotoRel(originalUrl) : null;
  if (!rel || warmed.has(rel)) return Promise.resolve();
  if (warmed.size >= MAX) warmed.clear();
  warmed.add(rel);
  return variantService(uploadRoot()).serve(rel.split("/"), "sq").then(() => undefined, (e: unknown) => {
    warmed.delete(rel);                                                   // falhou: deixa tentar de novo na próxima visita
    console.error("[fotos] esquentar a foto quadrada falhou:", (e as NodeJS.ErrnoException).code ?? (e as Error).name);   // código ou nome; sem caminho
  });
}
