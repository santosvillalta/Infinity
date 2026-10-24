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
 *  - vídeo: capa tirada do 1º segundo (canvas → JPEG). Se o navegador não conseguir (ex.: HEVC no Windows), o item pede uma FOTO de capa
 *    (revisão do PR 1, achado 5); vídeo HEVC é recusado pelo servidor com a explicação de qualquer jeito;
 *  - trabalho PUBLICADO: o arquivo vai à loja na hora, então a mesma confirmação de publicar é pedida antes (D-3; achado 2).
 */
const VIDEO_MAX = 20 * 1024 * 1024;
const ACCEPT = "image/jpeg,image/png,image/webp,video/mp4,video/quicktime,.mp4,.mov,.m4v";
const CONFIRM = "Conferi: não aparece rosto, placa de carro, endereço nem dado do cliente — ou o cliente autorizou — e não aparece a oficina.";
type Item = { key: string; name: string; state: "waiting" | "sending" | "done" | "error" | "poster"; pct: number; error?: string };
const isVideo = (f: File) => f.type.startsWith("video/") || /\.(mp4|mov|m4v)$/i.test(f.name);

/** Capa do 1º segundo. O Safari do iPhone só entrega quadro depois de um play(): toca mudo, pausa e então posiciona. */
function posterFrom(file: File): Promise<Blob | null> {
  return new Promise((resolve) => {
    const url = URL.createObjectURL(file); const v = document.createElement("video");
    let sought = false;
    const done = (b: Blob | null) => { clearTimeout(timer); URL.revokeObjectURL(url); v.removeAttribute("src"); v.load(); resolve(b); };
    const timer = setTimeout(() => done(null), 10_000);
    const seek = () => { if (sought) return; sought = true; v.currentTime = Math.min(1, (v.duration || 2) / 2); };
    v.muted = true; v.playsInline = true; v.preload = "auto"; v.src = url;
    v.onerror = () => done(null);
    v.onloadedmetadata = () => { v.play().then(() => { v.pause(); seek(); }, seek); };
    v.onloadeddata = seek;
    v.onseeked = () => {
      const scale = Math.min(1, 1280 / Math.max(v.videoWidth, v.videoHeight || 1));
      const c = document.createElement("canvas"); c.width = Math.max(1, Math.round(v.videoWidth * scale)); c.height = Math.max(1, Math.round(v.videoHeight * scale));
      const ctx = c.getContext("2d"); if (!ctx || !v.videoWidth) return done(null);
      ctx.drawImage(v, 0, 0, c.width, c.height);
      c.toBlob((b) => done(b), "image/jpeg", 0.85);
    };
  });
}

function send(url: string, fd: FormData, onPct: (n: number) => void): Promise<{ ok: boolean; error?: string; field?: string }> {
  return new Promise((resolve) => {
    const x = new XMLHttpRequest();
    x.open("POST", url);
    x.upload.onprogress = (e) => { if (e.lengthComputable) onPct(Math.round((e.loaded / e.total) * 100)); };
    x.onload = () => {
      let body: { error?: string; field?: string } = {}; try { body = JSON.parse(x.responseText); } catch { /* resposta não-JSON */ }
      if (x.status === 200) resolve({ ok: true });
      else if (x.status === 401) resolve({ ok: false, error: "Sua sessão terminou. Entre de novo e repita o envio." });
      else resolve({ ok: false, error: body.error ?? "Não foi possível enviar agora. Tente de novo.", field: body.field });
    };
    x.onerror = () => resolve({ ok: false, error: "A conexão caiu durante o envio. Tente de novo." });
    x.send(fd);
  });
}

export function PortfolioUploader({ caseId, phase, label, published = false }: { caseId: string; phase: "before" | "after"; label: string; published?: boolean }) {
  const input = useRef<HTMLInputElement>(null);
  const posterInput = useRef<HTMLInputElement>(null);
  const pending = useRef(new Map<string, File>());                  // vídeos esperando a foto de capa
  const posterFor = useRef<string | null>(null);
  const router = useRouter();
  const [items, setItems] = useState<Item[]>([]);
  const [busy, setBusy] = useState(false);
  const [over, setOver] = useState(false);
  const [confirmed, setConfirmed] = useState(false);
  const blocked = busy || (published && !confirmed);
  const patch = (key: string, p: Partial<Item>) => setItems((list) => list.map((i) => (i.key === key ? { ...i, ...p } : i)));

  async function upload(key: string, file: File, poster: Blob | null): Promise<boolean> {
    const fd = new FormData(); fd.set("phase", phase); fd.set("file", file, file.name);
    if (poster) fd.set("poster", poster, "capa.jpg");
    if (published) fd.set("confirmPrivacy", "on");
    patch(key, { state: "sending", pct: 0, error: undefined });
    const r = await send(`/api/painel/trabalhos/${caseId}/midia`, fd, (pct) => patch(key, { pct }));
    if (r.ok) { patch(key, { state: "done", pct: 100 }); return true; }
    if (!poster && r.field === "file" && /capa/.test(r.error ?? "")) { pending.current.set(key, file); patch(key, { state: "poster", error: undefined }); return false; }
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
      patch(item.key, { state: "sending" });
      try {
        if (isVideo(file)) {
          if (file.size > VIDEO_MAX) { patch(item.key, { state: "error", error: "O vídeo tem mais de 20 MB. Corte ou grave um vídeo mais curto." }); continue; }
          if (await upload(item.key, file, await posterFrom(file))) sent += 1;
        } else if (await upload(item.key, new File([await compressPhoto(file)], "foto.jpg", { type: "image/jpeg" }), null)) sent += 1;
      } catch (e) {
        patch(item.key, { state: "error", error: e instanceof PhotoError ? e.message : "Não conseguimos preparar este arquivo. Tente outro." });
      }
    }
    finish(sent);
  }

  async function withPoster(files: FileList | null) {
    const key = posterFor.current; const file = key ? pending.current.get(key) : undefined;
    const chosen = files?.[0];                                                 // ler ANTES de limpar o campo: a lista de arquivos é "viva"
    if (posterInput.current) posterInput.current.value = "";
    if (!key || !file || !chosen) return;
    setBusy(true);
    try {
      const ok = await upload(key, file, await compressPhoto(chosen));
      if (ok) pending.current.delete(key);
      finish(ok ? 1 : 0);
    } catch (e) { patch(key, { state: "error", error: e instanceof PhotoError ? e.message : "Não conseguimos preparar esta foto. Tente outra." }); setBusy(false); }
  }

  return (<div className="mt-4 grid gap-3">
    <ul className="grid gap-2 empty:hidden" aria-live="polite">{items.map((i) => (
      <li key={i.key} className="rounded-lg border border-ad-line p-3 text-sm">
        <p className="truncate font-medium">{i.state === "sending" ? `Enviando… ${i.pct}%` : i.state === "waiting" ? "Na fila" : i.state === "done" ? "Enviado"
          : i.state === "poster" ? "Falta a capa do vídeo" : "Não enviado"}<span className="font-normal text-ad-muted"> · {i.name}</span></p>
        {i.state === "sending" && <span className="mt-2 block h-1.5 overflow-hidden rounded-full bg-ad-subtle"><span className="block h-full bg-ad-focus" style={{ width: `${i.pct}%` }} /></span>}
        {i.error && <p className="mt-1 text-ad-danger">{i.error}</p>}
        {i.state === "poster" && <div className="mt-2 grid gap-2">
          <p className="text-ad-muted">Este navegador não conseguiu tirar a capa do vídeo. Escolha uma foto para aparecer antes do vídeo tocar.</p>
          <div><Button type="button" variant="secondary" disabled={busy} onClick={() => { posterFor.current = i.key; posterInput.current?.click(); }}>Escolher foto de capa</Button></div>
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
      <p className="hidden md:block">No computador, você também pode arrastar os arquivos para cá.</p>
      <input ref={input} type="file" accept={ACCEPT} multiple className="sr-only" tabIndex={-1} aria-hidden disabled={blocked} onChange={(e) => void run([...(e.target.files ?? [])])} />
      <input ref={posterInput} type="file" accept="image/jpeg,image/png,image/webp" className="sr-only" tabIndex={-1} aria-hidden onChange={(e) => void withPoster(e.target.files)} />
      <Button type="button" variant="secondary" className="mt-1" disabled={blocked} onClick={() => input.current?.click()}>{busy ? "Enviando…" : "Escolher arquivos"}</Button>
      {published && !confirmed && <p className="text-xs">Marque a confirmação acima para enviar.</p>}
    </div>
  </div>);
}
