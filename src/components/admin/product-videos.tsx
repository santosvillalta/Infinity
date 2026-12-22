import { ConfirmButton } from "./confirm-button";
import { Button, EmptyState, Input, Section } from "./ui";
import { ProductVideoUploader } from "./product-video-uploader";
import * as A from "@/app/(admin)/admin/produtos/actions";
import { productVideoLimits as L } from "@config/product-videos";

type Row = { id: string; alt: string; bytes: number; posterBytes: number; width: number; height: number; durationMs: number };
const mb = (n: number) => `${(n / 1024 / 1024).toLocaleString("pt-BR", { maximumFractionDigits: 1 })} MB`;

/**
 * Seção "Vídeos" da aba Fotos do produto (servidor): lista com capa e prévia, ordem, descrição e remoção; o envio é o `ProductVideoUploader`.
 * O vídeo aparece na loja DEPOIS das fotos (a 1ª foto continua sendo a principal). Preço, feed do Google e SEO não leem estes vídeos.
 */
export function ProductVideosSection({ productId, videos, canWrite, H }: { productId: string; videos: Row[]; canWrite: boolean; H: () => React.ReactElement }) {
  return (<Section title="Vídeos" description={`Até ${L.maxPerProduct} vídeos por produto. MP4 vertical de 540 px, de 6 a 15 segundos, sem som, até 20 MB. Na loja, o vídeo entra na galeria depois das fotos e toca ao aparecer (só a capa com internet fraca).`}>
    {videos.length === 0 && <EmptyState title="Nenhum vídeo ainda" description="Vídeo é opcional: o produto vende normalmente só com fotos." />}
    <ul className="mb-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
      {videos.map((v, i) => (
        <li key={v.id} className="rounded-lg border border-slate-200 p-2 text-xs dark:border-slate-800">
          {/* prévia: o próprio vídeo, na rota protegida do painel; a capa aparece antes de tocar */}
          <video controls preload="none" playsInline muted poster={`/admin/produtos/video/${v.id}?v=capa`} src={`/admin/produtos/video/${v.id}`}
            aria-label={`Prévia do vídeo ${i + 1}`} className="aspect-[9/16] max-h-80 w-full rounded bg-black object-contain" />
          <p className="mt-1.5 text-slate-600 dark:text-slate-400">{Math.round(v.durationMs / 1000)} s · {v.width}×{v.height} · {mb(v.bytes + v.posterBytes)}</p>
          {canWrite && <>
            <form action={A.updateVideoAltAction} className="mt-2 flex gap-1"><H /><input type="hidden" name="videoId" value={v.id} />
              <Input name="alt" defaultValue={v.alt} maxLength={L.altMax} aria-label={`Descrição do vídeo ${i + 1}`} />
              <Button size="sm" variant="secondary" type="submit">Salvar</Button></form>
            <div className="mt-1 flex items-center justify-between gap-1">
              <div className="flex gap-1">
                <form action={A.moveVideoAction}><H /><input type="hidden" name="videoId" value={v.id} /><input type="hidden" name="dir" value="up" /><Button size="sm" variant="ghost" type="submit" disabled={i === 0} aria-label={`Mover vídeo ${i + 1} para antes`}>↑</Button></form>
                <form action={A.moveVideoAction}><H /><input type="hidden" name="videoId" value={v.id} /><input type="hidden" name="dir" value="down" /><Button size="sm" variant="ghost" type="submit" disabled={i === videos.length - 1} aria-label={`Mover vídeo ${i + 1} para depois`}>↓</Button></form>
              </div>
              <form action={A.removeVideoAction}><H /><input type="hidden" name="videoId" value={v.id} /><ConfirmButton size="sm" message="Remover este vídeo? Não dá para desfazer.">Remover</ConfirmButton></form>
            </div>
          </>}
        </li>))}
    </ul>
    {canWrite && <ProductVideoUploader productId={productId} full={videos.length >= L.maxPerProduct} />}
  </Section>);
}
