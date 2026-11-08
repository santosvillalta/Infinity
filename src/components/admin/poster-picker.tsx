"use client";
import { useId, useRef, useState } from "react";
import { compressPhoto, PhotoError } from "@/components/store/maintenance/photo-compress";
import { Button } from "./ui";
import { frameFromVideo } from "./video-poster";

/**
 * ESCOLHER A CAPA de um vídeo com um toque (Trabalhos — TRABALHOS_E_MANUTENCAO.md §12): o PRÓPRIO vídeo aparece com os controles do
 * aparelho; o dono para no momento que quiser e toca em "Usar este quadro como capa" (o quadro vira JPEG no navegador). Nunca precisa de
 * print. Se o aparelho não conseguir (vídeo que este navegador não abre), "Escolher uma foto" continua como saída.
 * Tudo por botão (nada de arrastar ou passar o mouse); funciona no celular. O servidor valida a capa pelo CONTEÚDO de qualquer jeito.
 */
export function PosterPicker({ src, busy, onPick, onCancel, intro }: {
  /** endereço do vídeo: o arquivo escolhido (`blob:`) ou a rota protegida do painel */ src: string; busy: boolean;
  onPick: (poster: Blob) => void | Promise<void>; onCancel?: () => void; intro?: string;
}) {
  const video = useRef<HTMLVideoElement>(null);
  const photo = useRef<HTMLInputElement>(null);
  const [error, setError] = useState<string | null>(null);
  const hint = useId();

  async function takeFrame() {
    setError(null);
    const v = video.current;
    if (!v || v.readyState < 2) { setError("O vídeo ainda está carregando. Toque nele para tocar, pare no momento que quiser e tente de novo."); return; }
    v.pause();
    const blob = await frameFromVideo(v);
    if (!blob) { setError("Este aparelho não conseguiu usar o quadro do vídeo. Escolha uma foto para capa."); return; }
    await onPick(blob);
  }

  async function takePhoto(files: FileList | null) {
    const chosen = files?.[0];                                                   // ler ANTES de limpar o campo: a lista é "viva"
    if (photo.current) photo.current.value = "";
    if (!chosen) return;
    setError(null);
    try { await onPick(await compressPhoto(chosen)); }
    catch (e) { setError(e instanceof PhotoError ? e.message : "Não conseguimos preparar esta foto. Tente outra."); }
  }

  return (<div className="grid gap-2.5">
    <p id={hint} className="text-sm text-ad-muted">{intro ?? "Toque no vídeo, pare no momento que quiser e toque em “Usar este quadro como capa”."}</p>
    <video ref={video} src={`${src}#t=0.5`} controls muted playsInline preload="metadata" aria-describedby={hint}
      aria-label="Vídeo para escolher o quadro da capa" className="aspect-video w-full max-w-md rounded-lg bg-[#0c0d10] object-contain" />
    {error && <p className="text-sm text-ad-danger" role="alert">{error}</p>}
    <div className="flex flex-wrap gap-2">
      <Button type="button" disabled={busy} onClick={() => void takeFrame()} className="min-h-11 flex-1 sm:flex-none">Usar este quadro como capa</Button>
      <Button type="button" variant="secondary" disabled={busy} onClick={() => photo.current?.click()} className="min-h-11 flex-1 sm:flex-none">Escolher uma foto</Button>
      {onCancel && <Button type="button" variant="secondary" disabled={busy} onClick={onCancel} className="min-h-11">Cancelar</Button>}
    </div>
    <input ref={photo} type="file" accept="image/jpeg,image/png,image/webp" className="sr-only" tabIndex={-1} aria-hidden onChange={(e) => void takePhoto(e.target.files)} />
  </div>);
}
