"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { Button, Feedback } from "./ui";
import { PosterPicker } from "./poster-picker";
import { sendUpload } from "./upload-xhr";

/**
 * "Trocar capa" de um vídeo JÁ enviado (Trabalhos — TRABALHOS_E_MANUTENCAO.md §12): abre o próprio vídeo para escolher o quadro com um
 * toque, ou uma foto. Rota `POST /api/painel/trabalhos/[id]/midia/[mediaId]/capa` (validação pelo conteúdo no servidor). Trabalho
 * PUBLICADO: a capa vai à loja na hora, então pede a mesma confirmação do envio (D-3).
 */
export function PosterChanger({ caseId, mediaId, videoSrc, published }: { caseId: string; mediaId: string; videoSrc: string; published: boolean }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [confirmed, setConfirmed] = useState(false);
  const [msg, setMsg] = useState<{ kind: "error" | "success"; text: string } | null>(null);

  async function send(poster: Blob) {
    if (published && !confirmed) { setMsg({ kind: "error", text: "Marque a confirmação antes de trocar a capa." }); return; }
    setBusy(true); setMsg(null);
    const fd = new FormData(); fd.set("poster", poster, "capa.jpg");
    if (published) fd.set("confirmPrivacy", "on");
    const r = await sendUpload(`/api/painel/trabalhos/${caseId}/midia/${mediaId}/capa`, fd, () => undefined);
    setBusy(false);
    if (!r.ok) { setMsg({ kind: "error", text: r.error ?? "Não foi possível trocar a capa agora." }); return; }
    setOpen(false); setConfirmed(false); setMsg({ kind: "success", text: "Capa trocada." });
    router.refresh();
  }

  if (!open) return (<div className="grid gap-2">
    {msg && <Feedback kind={msg.kind}>{msg.text}</Feedback>}
    <div><Button type="button" variant="secondary" onClick={() => { setOpen(true); setMsg(null); }} aria-expanded={false}>Trocar capa</Button></div>
  </div>);

  return (<div className="grid gap-2.5 rounded-xl border border-ad-line p-3">
    <p className="text-sm font-semibold">Trocar a capa do vídeo</p>
    {published && <label className="flex items-start gap-3 text-sm leading-relaxed">
      <input type="checkbox" checked={confirmed} onChange={(e) => setConfirmed(e.target.checked)} className="mt-1 h-5 w-5 shrink-0 accent-[var(--ad-accent)]" />
      <span><strong>Este trabalho está publicado:</strong> a capa nova vai para a loja na hora. Conferi: não aparece rosto, placa de carro, endereço nem dado do cliente — ou o cliente autorizou — e não aparece a oficina.</span>
    </label>}
    <PosterPicker src={videoSrc} busy={busy || (published && !confirmed)} onPick={send} onCancel={() => { setOpen(false); setMsg(null); }} />
    {msg && <Feedback kind={msg.kind}>{msg.text}</Feedback>}
  </div>);
}
