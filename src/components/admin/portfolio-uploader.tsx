"use client";
import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Upload } from "lucide-react";
import { compressPhoto, PhotoError } from "@/components/store/maintenance/photo-compress";
import { Button } from "./ui";
import { cn } from "./ui/cn";

/**
 * Envio de fotos e vídeos de UM lado (antes ou depois) da tela Trabalhos. Um arquivo por vez, com progresso e erro por arquivo, em
 * linguagem simples. Conforto só — o servidor revalida tudo (tipo pelo conteúdo, tamanho, duração, tetos). Desenho: §4.1 e §5.2.
 *  - foto: comprimida aqui (≤ 1600 px, JPEG; o canvas já descarta EXIF/GPS);
 *  - vídeo: capa tirada do 1º segundo (canvas → JPEG). Se o navegador não conseguir abrir o vídeo (ex.: HEVC no Windows), envia sem capa
 *    e o servidor explica o motivo.
 */
const VIDEO_MAX = 20 * 1024 * 1024;
const ACCEPT = "image/jpeg,image/png,image/webp,video/mp4,video/quicktime,.mp4,.mov,.m4v";
type Item = { key: string; name: string; state: "waiting" | "sending" | "done" | "error"; pct: number; error?: string };
const isVideo = (f: File) => f.type.startsWith("video/") || /\.(mp4|mov|m4v)$/i.test(f.name);

function posterFrom(file: File): Promise<Blob | null> {
  return new Promise((resolve) => {
    const url = URL.createObjectURL(file); const v = document.createElement("video");
    const done = (b: Blob | null) => { clearTimeout(timer); URL.revokeObjectURL(url); v.removeAttribute("src"); v.load(); resolve(b); };
    const timer = setTimeout(() => done(null), 10_000);
    v.muted = true; v.playsInline = true; v.preload = "auto"; v.src = url;
    v.onerror = () => done(null);
    v.onloadeddata = () => { v.currentTime = Math.min(1, (v.duration || 2) / 2); };
    v.onseeked = () => {
      const scale = Math.min(1, 1280 / Math.max(v.videoWidth, v.videoHeight || 1));
      const c = document.createElement("canvas"); c.width = Math.max(1, Math.round(v.videoWidth * scale)); c.height = Math.max(1, Math.round(v.videoHeight * scale));
      const ctx = c.getContext("2d"); if (!ctx || !v.videoWidth) return done(null);
      ctx.drawImage(v, 0, 0, c.width, c.height);
      c.toBlob((b) => done(b), "image/jpeg", 0.85);
    };
  });
}

function send(url: string, fd: FormData, onPct: (n: number) => void): Promise<{ ok: boolean; error?: string }> {
  return new Promise((resolve) => {
    const x = new XMLHttpRequest();
    x.open("POST", url);
    x.upload.onprogress = (e) => { if (e.lengthComputable) onPct(Math.round((e.loaded / e.total) * 100)); };
    x.onload = () => {
      let body: { error?: string } = {}; try { body = JSON.parse(x.responseText); } catch { /* resposta não-JSON (ex.: sessão vencida) */ }
      if (x.status === 200) resolve({ ok: true });
      else if (x.status === 401 || x.responseURL.includes("/admin/login")) resolve({ ok: false, error: "Sua sessão terminou. Entre de novo e repita o envio." });
      else resolve({ ok: false, error: body.error ?? "Não foi possível enviar agora. Tente de novo." });
    };
    x.onerror = () => resolve({ ok: false, error: "A conexão caiu durante o envio. Tente de novo." });
    x.send(fd);
  });
}

export function PortfolioUploader({ caseId, phase, label }: { caseId: string; phase: "before" | "after"; label: string }) {
  const input = useRef<HTMLInputElement>(null);
  const router = useRouter();
  const [items, setItems] = useState<Item[]>([]);
  const [busy, setBusy] = useState(false);
  const [over, setOver] = useState(false);
  const patch = (key: string, p: Partial<Item>) => setItems((list) => list.map((i) => (i.key === key ? { ...i, ...p } : i)));

  async function run(files: File[]) {
    if (!files.length || busy) return;
    setBusy(true);
    const batch = files.map((f, n) => ({ file: f, item: { key: `${Date.now()}-${n}-${f.name}`, name: f.name, state: "waiting" as const, pct: 0 } }));
    setItems((list) => [...list.filter((i) => i.state === "error"), ...batch.map((b) => b.item)]);
    let sent = 0;
    for (const { file, item } of batch) {
      patch(item.key, { state: "sending" });
      const fd = new FormData(); fd.set("phase", phase);
      try {
        if (isVideo(file)) {
          if (file.size > VIDEO_MAX) { patch(item.key, { state: "error", error: "O vídeo tem mais de 20 MB. Corte ou grave um vídeo mais curto." }); continue; }
          fd.set("file", file, file.name);
          const poster = await posterFrom(file);
          if (poster) fd.set("poster", poster, "capa.jpg");
        } else {
          fd.set("file", await compressPhoto(file), "foto.jpg");
        }
      } catch (e) {
        patch(item.key, { state: "error", error: e instanceof PhotoError ? e.message : "Não conseguimos preparar este arquivo. Tente outro." }); continue;
      }
      const r = await send(`/admin/trabalhos/${caseId}/midia`, fd, (pct) => patch(item.key, { pct }));
      if (r.ok) { sent += 1; patch(item.key, { state: "done", pct: 100 }); } else patch(item.key, { state: "error", error: r.error });
    }
    setBusy(false);
    if (input.current) input.current.value = "";
    if (sent) { setItems((list) => list.filter((i) => i.state !== "done")); router.refresh(); }
  }

  return (<div className="mt-4 grid gap-3">
    {items.length > 0 && <ul className="grid gap-2" aria-live="polite">{items.map((i) => (
      <li key={i.key} className="rounded-lg border border-ad-line p-3 text-sm">
        <p className="truncate font-medium">{i.state === "sending" ? `Enviando… ${i.pct}%` : i.state === "waiting" ? "Na fila" : i.state === "done" ? "Enviado" : "Não enviado"}
          <span className="font-normal text-ad-muted"> · {i.name}</span></p>
        {i.state === "sending" && <span className="mt-2 block h-1.5 overflow-hidden rounded-full bg-ad-subtle"><span className="block h-full bg-ad-focus" style={{ width: `${i.pct}%` }} /></span>}
        {i.error && <p className="mt-1 text-ad-danger">{i.error}</p>}
      </li>))}</ul>}
    <div onDragOver={(e) => { e.preventDefault(); setOver(true); }} onDragLeave={() => setOver(false)}
      onDrop={(e) => { e.preventDefault(); setOver(false); void run([...e.dataTransfer.files]); }}
      className={cn("grid justify-items-center gap-1.5 rounded-xl border-2 border-dashed p-5 text-center text-sm text-ad-muted", over ? "border-ad-focus bg-ad-info-bg/40" : "border-ad-line-strong")}>
      <Upload className="h-5 w-5" aria-hidden />
      <p className="font-medium text-ad-ink">Escolher fotos ou vídeos de “{label}”</p>
      <p className="hidden md:block">No computador, você também pode arrastar os arquivos para cá.</p>
      <input ref={input} type="file" accept={ACCEPT} multiple className="sr-only" tabIndex={-1} aria-hidden disabled={busy} onChange={(e) => void run([...(e.target.files ?? [])])} />
      <Button type="button" variant="secondary" className="mt-1" disabled={busy} onClick={() => input.current?.click()}>{busy ? "Enviando…" : "Escolher arquivos"}</Button>
    </div>
  </div>);
}
