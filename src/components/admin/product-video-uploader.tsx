"use client";
import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Upload } from "lucide-react";
import { Button } from "./ui";
import { PosterPicker } from "./poster-picker";
import { sendUpload } from "./upload-xhr";
import { autoPoster } from "./video-poster";
import { cn } from "./ui/cn";

/**
 * Envio de VÍDEOS do produto (aba Fotos). Um arquivo por vez, com progresso e erro por arquivo, em linguagem simples. Conforto só: o servidor
 * revalida tudo (tipo pelo conteúdo, tamanho, duração, tetos). Mesmo molde do envio da tela Projetos (`PortfolioUploader`): a CAPA sai sozinha
 * (`autoPoster`) e vai junto; se este navegador não conseguir, o dono escolhe o quadro com um toque (ou uma foto) e só então o vídeo é enviado.
 * Docs: docs/03-funcionalidades/VIDEO_NO_PRODUTO.md.
 */
const VIDEO_MAX = 20 * 1024 * 1024;
const ACCEPT = "video/mp4,video/quicktime,.mp4,.mov,.m4v";
type Item = { key: string; name: string; state: "waiting" | "preparing" | "sending" | "done" | "error" | "poster"; pct: number; error?: string; url?: string };
const STATE: Record<Item["state"], string> = { waiting: "Na fila", preparing: "Preparando a capa do vídeo…", sending: "", done: "Enviado", error: "Não enviado", poster: "Escolha a capa do vídeo" };

export function ProductVideoUploader({ productId, full = false }: { productId: string; /** já tem o máximo de vídeos: o envio fica desligado e o texto explica */ full?: boolean }) {
  const input = useRef<HTMLInputElement>(null);
  const alt = useRef<HTMLInputElement>(null);
  const pending = useRef(new Map<string, File>());                  // vídeos esperando o dono escolher a capa
  const urls = useRef(new Set<string>());
  const router = useRouter();
  const [items, setItems] = useState<Item[]>([]);
  const [busy, setBusy] = useState(false);
  const [over, setOver] = useState(false);
  const blocked = busy || full;
  const patch = (key: string, p: Partial<Item>) => setItems((list) => list.map((i) => (i.key === key ? { ...i, ...p } : i)));
  useEffect(() => { const all = urls.current; return () => { for (const u of all) URL.revokeObjectURL(u); }; }, []);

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
    const fd = new FormData(); fd.set("file", file, file.name); fd.set("alt", alt.current?.value ?? "");
    if (poster) fd.set("poster", poster, "capa.jpg");
    patch(key, { state: "sending", pct: 0, error: undefined });
    const r = await sendUpload(`/api/painel/produtos/${productId}/videos`, fd, (pct) => patch(key, { pct }));
    if (r.ok) { patch(key, { state: "done", pct: 100 }); return true; }
    // capa recusada (ex.: corrompida): o dono escolhe outra sem perder o vídeo
    if (r.field === "file" && /capa/i.test(r.error ?? "")) { askPoster(key, file, r.error); return false; }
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
        if (file.size > VIDEO_MAX) { patch(item.key, { state: "error", error: "O vídeo tem mais de 20 MB. Corte ou grave um vídeo mais curto." }); continue; }
        patch(item.key, { state: "preparing" });
        const poster = await autoPoster(file);
        if (!poster) { askPoster(item.key, file); continue; }
        if (await upload(item.key, file, poster)) sent += 1;
      } catch { patch(item.key, { state: "error", error: "Não conseguimos preparar este arquivo. Tente outro." }); }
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

  return (<div className="grid gap-3">
    <ul className="grid gap-2 empty:hidden" aria-live="polite">{items.map((i) => (
      <li key={i.key} className="rounded-lg border border-ad-line p-3 text-sm" data-state={i.state}>
        <p className="truncate font-medium">{i.state === "sending" ? `Enviando… ${i.pct}%` : STATE[i.state]}<span className="font-normal text-ad-muted"> · {i.name}</span></p>
        {i.state === "sending" && <span className="mt-2 block h-1.5 overflow-hidden rounded-full bg-ad-subtle"><span className="block h-full bg-ad-focus" style={{ width: `${i.pct}%` }} /></span>}
        {i.error && <p className="mt-1 text-ad-danger">{i.error}</p>}
        {i.state === "poster" && i.url && <div className="mt-2">
          <PosterPicker src={i.url} busy={blocked} onPick={(b) => withPoster(i, b)}
            onCancel={() => { release(i.key, i.url); setItems((list) => list.filter((x) => x.key !== i.key)); }}
            intro="Este navegador não tirou a capa sozinho. Toque no vídeo, pare no momento que quiser e toque em “Usar este quadro como capa”. O vídeo é enviado em seguida." />
        </div>}
      </li>))}</ul>
    <div onDragOver={(e) => { e.preventDefault(); setOver(true); }} onDragLeave={() => setOver(false)}
      onDrop={(e) => { e.preventDefault(); setOver(false); void run([...e.dataTransfer.files]); }}
      className={cn("grid justify-items-center gap-1.5 rounded-xl border-2 border-dashed p-5 text-center text-sm text-ad-muted", over ? "border-ad-focus bg-ad-info-bg/40" : "border-ad-line-strong")}>
      <Upload className="h-5 w-5" aria-hidden />
      <p className="font-medium text-ad-ink">{full ? "Este produto já tem o máximo de vídeos" : "Escolher um vídeo do produto"}</p>
      <p>{full ? "Remova um vídeo para enviar outro." : "A capa do vídeo sai sozinha. A primeira foto continua sendo a principal: o vídeo aparece depois das fotos."}</p>
      <p className="text-xs">Vídeo ideal: vertical, 540 px de largura, de 6 a 15 segundos e sem som (MP4).</p>
      <input ref={input} type="file" accept={ACCEPT} className="sr-only" tabIndex={-1} aria-hidden disabled={blocked} onChange={(e) => void run([...(e.target.files ?? [])])} />
      <Button type="button" variant="secondary" className="mt-1" disabled={blocked} onClick={() => input.current?.click()}>{busy ? "Enviando…" : "Escolher vídeo"}</Button>
    </div>
    <label className="block text-sm"><span className="font-medium">Descrição do vídeo (opcional)</span>
      <input ref={alt} type="text" maxLength={160} disabled={blocked} className="mt-1 block w-full rounded-lg border border-ad-line-strong bg-transparent px-3 py-2" placeholder="Ex.: Instalação do módulo em 30 segundos" />
      <span className="mt-1 block text-xs text-ad-muted">Lida por quem usa leitor de tela. Sem texto, usamos o nome do produto.</span></label>
  </div>);
}
