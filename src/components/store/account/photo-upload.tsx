"use client";
import { useId, useRef, useState } from "react";
import { plural } from "@/lib/pt-format";
import { useRouter } from "next/navigation";
import { Camera, Loader2 } from "lucide-react";
import { compressPhoto } from "@/components/store/maintenance/photo-compress";

/**
 * Fotos do cliente para a PRÓPRIA solicitação (Etapa 25). Comprime no navegador (≤1600 px JPEG, sem EXIF) e envia para
 * `/api/pos-venda/fotos` (mesma origem). O servidor valida de novo tudo (dono, conteúdo, tamanho, quantidade).
 * Botões ≥ 44 px, resultado anunciado por aria-live, nada depende de hover.
 */
export function PhotoUpload({ requestId, remaining }: { requestId: string; remaining: number }) {
  const [busy, setBusy] = useState(false); const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const input = useRef<HTMLInputElement>(null); const id = useId(); const router = useRouter();
  if (remaining <= 0) return <p className="text-xs text-st-muted">Limite de fotos desta solicitação atingido.</p>;
  const send = async (files: FileList | null) => {
    if (!files?.length) return;
    const list = [...files].slice(0, remaining);
    setBusy(true); setMsg(null);
    try {
      const fd = new FormData(); fd.set("requestId", requestId);
      for (const f of list) fd.append("photos", await compressPhoto(f), "foto.jpg");
      const res = await fetch("/api/pos-venda/fotos", { method: "POST", body: fd });
      const body = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string; added?: number };
      if (res.ok && body.ok) { setMsg({ ok: true, text: `${body.added == null ? "Fotos enviadas" : plural(body.added, "foto enviada", "fotos enviadas")}. A equipe vai ver junto da solicitação.` }); router.refresh(); }
      else setMsg({ ok: false, text: body.error ?? "Não foi possível enviar agora." });
    } catch (e) { setMsg({ ok: false, text: (e as Error)?.message || "Não foi possível preparar a foto." }); }
    finally { setBusy(false); if (input.current) input.current.value = ""; }
  };
  return (<div className="mt-3">
    <label htmlFor={id} className={`st-btn st-btn-secondary min-h-11 cursor-pointer text-sm ${busy ? "pointer-events-none opacity-60" : ""}`}>
      {busy ? <Loader2 className="h-4 w-4 animate-spin motion-reduce:animate-none" aria-hidden /> : <Camera className="h-4 w-4" aria-hidden />}{busy ? "Enviando…" : "Adicionar fotos"}</label>
    <input ref={input} id={id} type="file" accept="image/jpeg,image/png,image/webp" multiple className="sr-only" disabled={busy} onChange={(e) => send(e.target.files)} />
    <p className="mt-1 text-xs text-st-muted">JPG, PNG ou WebP · até {plural(remaining, "foto", "fotos")}. Ajudam na análise (ex.: embalagem, defeito). Não envie documentos.</p>
    <div aria-live="polite" className="empty:hidden">{msg && <p role={msg.ok ? "status" : "alert"} className={`mt-2 rounded-lg px-3 py-2 text-sm ${msg.ok ? "bg-st-soft" : "bg-amber-50 text-amber-950 dark:bg-amber-950 dark:text-amber-100"}`}>{msg.text}</p>}</div>
  </div>);
}
