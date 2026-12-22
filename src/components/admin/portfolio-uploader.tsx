"use client";
import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Upload } from "lucide-react";
import { compressPhoto, PhotoError } from "@/components/store/maintenance/photo-compress";
import { Button } from "./ui";
import { PosterPicker } from "./poster-picker";
import { sendUpload } from "./upload-xhr";
import { autoPoster } from "./video-poster";
import { cn } from "./ui/cn";

/**
 * Envio de fotos e vídeos de UM lado (antes ou depois) da tela Trabalhos. Um arquivo por vez, com progresso e erro por arquivo, em
 * linguagem simples. Conforto só — o servidor revalida tudo (tipo pelo conteúdo, tamanho, duração, tetos). Desenho: §4.1, §5.2 e §12.
 *  - foto: comprimida aqui (≤ 1600 px, JPEG; o canvas já descarta EXIF/GPS);
 *  - vídeo: a CAPA sai sozinha (`autoPoster`: quadro de ~1 s, pulando quadro preto) e vai junto com o vídeo. Se este navegador não
 *    conseguir, o item mostra o PRÓPRIO vídeo para o dono escolher o quadro com um toque (ou uma foto) — o vídeo só é enviado depois,
 *    uma vez (antes era enviado inteiro, recusado por falta de capa e enviado de novo). Nunca precisa de print (pedido do dono, 06/11);
 *  - trabalho PUBLICADO: o arquivo vai à loja na hora, então a mesma confirmação de publicar é pedida antes (D-3; achado 2).
 */
const VIDEO_MAX = 20 * 1024 * 1024;
const ACCEPT = "image/jpeg,image/png,image/webp,video/mp4,video/quicktime,.mp4,.mov,.m4v";
const CONFIRM = "Conferi: não aparece rosto, placa de carro, endereço nem dado do cliente — ou o cliente autorizou — e não aparece a oficina.";
type Item = { key: string; name: string; state: "waiting" | "preparing" | "sending" | "done" | "error" | "poster"; pct: number; error?: string; url?: string };
const isVideo = (f: File) => f.type.startsWith("video/") || /\.(mp4|mov|m4v)$/i.test(f.name);
const STATE: Record<Item["state"], string> = { waiting: "Na fila", preparing: "Preparando a capa do vídeo…", sending: "", done: "Enviado", error: "Não enviado",
  poster: "Escolha a capa do vídeo" };

export function PortfolioUploader({ caseId, phase, label, published = false }: { caseId: string; phase: "before" | "after"; label: string; published?: boolean }) {
  const input = useRef<HTMLInputElement>(null);
  const pending = useRef(new Map<string, File>());                  // vídeos esperando o dono escolher a capa
  const urls = useRef(new Set<string>());
  const router = useRouter();
  const [items, setItems] = useState<Item[]>([]);
  const [busy, setBusy] = useState(false);
  const [over, setOver] = useState(false);
  const [confirmed, setConfirmed] = useState(false);
  const blocked = busy || (published && !confirmed);
  const patch = (key: string, p: Partial<Item>) => setItems((list) => list.map((i) => (i.key === key ? { ...i, ...p } : i)));
  useEffect(() => { const all = urls.current; return () => { for (const u of all) URL.revokeObjectURL(u); }; }, []);

  /** o vídeo fica à espera do quadro escolhido pelo dono (sem enviar nada ainda) */
  function askPoster(key: string, file: File, error?: string) {
    pending.current.set(key, file);
    const url = URL.createObjectURL(file); urls.current.add(url);
    patch(key, { state: "poster", url, error });
  }
  function release(key: string, url?: string) {
    pending.current.delete(key);
    if (url) { URL.revokeObjectURL(url); urls.current.delete(url); }
  }

  async function upload(key: string, file: File, poster: Blob | null): Promise<boolean> {
    const fd = new FormData(); fd.set("phase", phase); fd.set("file", file, file.name);
    if (poster) fd.set("poster", poster, "capa.jpg");
    if (published) fd.set("confirmPrivacy", "on");
    patch(key, { state: "sending", pct: 0, error: undefined });
    const r = await sendUpload(`/api/painel/trabalhos/${caseId}/midia`, fd, (pct) => patch(key, { pct }));
    if (r.ok) { patch(key, { state: "done", pct: 100 }); return true; }
    // capa recusada (ex.: corrompida): o dono escolhe outra sem perder o vídeo
    if (isVideo(file) && r.field === "file" && /capa/i.test(r.error ?? "")) { askPoster(key, file, r.error); return false; }
    patch(key, { state: "error", error: r.error }); return false;
  }

  function finish(sent: number) {
    setBusy(false);
    if (input.current) input.current.value = "";
    if (sent) { setItems((list) => list.filter((i) => i.state !== "done")); router.refresh(); }
  }

  async function run(files: File[]) {
    if (!files.length || blocked) return;
    setBusy(true);
    const batch = files.map((f, n) => ({ file: f, item: { key: `${Date.now()}-${n}-${f.name}`, name: f.name, state: "waiting" as const, pct: 0 } }));
    setItems((list) => [...list.filter((i) => i.state === "error" || i.state === "poster"), ...batch.map((b) => b.item)]);
    let sent = 0;
    for (const { file, item } of batch) {
      try {
        if (isVideo(file)) {
          if (file.size > VIDEO_MAX) { patch(item.key, { state: "error", error: "O vídeo tem mais de 20 MB. Corte ou grave um vídeo mais curto." }); continue; }
          patch(item.key, { state: "preparing" });
          const poster = await autoPoster(file);
          if (!poster) { askPoster(item.key, file); continue; }
          if (await upload(item.key, file, poster)) sent += 1;
        } else {
          patch(item.key, { state: "sending" });
          if (await upload(item.key, new File([await compressPhoto(file)], "foto.jpg", { type: "image/jpeg" }), null)) sent += 1;
        }
      } catch (e) {
        patch(item.key, { state: "error", error: e instanceof PhotoError ? e.message : "Não conseguimos preparar este arquivo. Tente outro." });
      }
    }
    finish(sent);
  }

  async function withPoster(item: Item, poster: Blob) {
    const file = pending.current.get(item.key);
    if (!file || blocked) return;
    setBusy(true);
    const ok = await upload(item.key, file, poster);
    if (ok) release(item.key, item.url);
    finish(ok ? 1 : 0);
  }

  return (<div className="mt-4 grid gap-3">
    <ul className="grid gap-2 empty:hidden" aria-live="polite">{items.map((i) => (
      <li key={i.key} className="rounded-lg border border-ad-line p-3 text-sm" data-state={i.state}>
        <p className="truncate font-medium">{i.state === "sending" ? `Enviando… ${i.pct}%` : STATE[i.state]}<span className="font-normal text-ad-muted"> · {i.name}</span></p>
        {i.state === "sending" && <span className="mt-2 block h-1.5 overflow-hidden rounded-full bg-ad-subtle"><span className="block h-full bg-ad-focus" style={{ width: `${i.pct}%` }} /></span>}
        {i.error && <p className="mt-1 text-ad-danger">{i.error}</p>}
        {i.state === "poster" && i.url && <div className="mt-2">
          <PosterPicker src={i.url} busy={blocked} onPick={(b) => withPoster(i, b)}
            onCancel={() => { release(i.key, i.url); setItems((list) => list.filter((x) => x.key !== i.key)); }}
            intro="Este navegador não tirou a capa sozinho. Toque no vídeo, pare no momento que quiser e toque em “Usar este quadro como capa”. O vídeo é enviado em seguida." />
          {published && !confirmed && <p className="mt-2 text-xs text-ad-muted">Marque a confirmação abaixo para enviar.</p>}
        </div>}
      </li>))}</ul>
    {published && <label className="flex items-start gap-3 rounded-xl border border-ad-line-strong p-3 text-sm leading-relaxed">
      <input type="checkbox" checked={confirmed} onChange={(e) => setConfirmed(e.target.checked)} className="mt-1 h-5 w-5 shrink-0 accent-[var(--ad-accent)]" />
      <span><strong>Este trabalho está publicado:</strong> o arquivo vai para a loja na hora. {CONFIRM}</span>
    </label>}
    <div onDragOver={(e) => { e.preventDefault(); setOver(true); }} onDragLeave={() => setOver(false)}
      onDrop={(e) => { e.preventDefault(); setOver(false); void run([...e.dataTransfer.files]); }}
      className={cn("grid justify-items-center gap-1.5 rounded-xl border-2 border-dashed p-5 text-center text-sm text-ad-muted", over ? "border-ad-focus bg-ad-info-bg/40" : "border-ad-line-strong")}>
      <Upload className="h-5 w-5" aria-hidden />
      <p className="font-medium text-ad-ink">Escolher fotos ou vídeos de “{label}”</p>
      <p>A capa do vídeo sai sozinha; depois você pode trocar.</p>
      <p className="text-xs">Vídeo ideal: vertical, 540 px de largura, de 6 a 15 segundos e sem som.</p>
      <p className="hidden md:block">No computador, você também pode arrastar os arquivos para cá.</p>
      <input ref={input} type="file" accept={ACCEPT} multiple className="sr-only" tabIndex={-1} aria-hidden disabled={blocked} onChange={(e) => void run([...(e.target.files ?? [])])} />
      <Button type="button" variant="secondary" className="mt-1" disabled={blocked} onClick={() => input.current?.click()}>{busy ? "Enviando…" : "Escolher arquivos"}</Button>
      {published && !confirmed && <p className="text-xs">Marque a confirmação acima para enviar.</p>}
    </div>
  </div>);
}
