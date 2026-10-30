"use client";
import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { plural } from "@/lib/pt-format";
import { Button } from "./ui";
import { sendUpload } from "./upload-xhr";

const TIPOS = ["image/jpeg", "image/png", "image/webp"];
const MAX = 5 * 1024 * 1024;
type Item = { key: string; file: File; state: "ready" | "sending" | "done" | "error"; pct: number; error?: string };

/**
 * Envio de fotos por arrastar-e-soltar ou seleção. A validação aqui é só conforto:
 * o servidor revalida tipo e tamanho (Etapa 7) — o navegador nunca é a barreira.
 * Uma foto por vez para `/api/painel/produtos/[id]/fotos` (Arquiteto 13: pela Server Action, a foto acima de 1 MB derrubava a
 * página). Cada foto mostra o andamento e, se falhar, o motivo em português simples; as já enviadas ficam.
 */
export function ImageDropzone({ productId }: { productId: string }) {
  const input = useRef<HTMLInputElement>(null);
  const alt = useRef<HTMLInputElement>(null);
  const router = useRouter();
  const [items, setItems] = useState<Item[]>([]);
  const [erro, setErro] = useState<string | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [over, setOver] = useState(false);
  const prontas = items.filter((i) => i.state === "ready" || i.state === "error");
  const patch = (key: string, p: Partial<Item>) => setItems((list) => list.map((i) => (i.key === key ? { ...i, ...p } : i)));

  function aceitar(files: FileList | null) {
    if (!files || busy) return;
    const lista = [...files];
    const ruins = lista.filter((f) => !TIPOS.includes(f.type) || f.size > MAX);
    setErro(ruins.length ? `Não aceitas: ${ruins.map((f) => `${f.name}${f.size > MAX ? " (mais de 5 MB)" : ""}`).join(", ")}. Use JPG, PNG ou WEBP de até 5 MB.` : null);
    setAviso(null);
    setItems(lista.filter((f) => !ruins.includes(f)).map((f, n) => ({ key: `${Date.now()}-${n}-${f.name}`, file: f, state: "ready", pct: 0 })));
    if (input.current) input.current.value = "";
  }

  async function enviar() {
    if (busy || prontas.length === 0) return;
    setBusy(true); setAviso(null);
    let sent = 0;
    for (const item of prontas) {
      const fd = new FormData(); fd.set("file", item.file, item.file.name); fd.set("alt", alt.current?.value ?? "");
      patch(item.key, { state: "sending", pct: 0, error: undefined });
      const r = await sendUpload(`/api/painel/produtos/${productId}/fotos`, fd, (pct) => patch(item.key, { pct }));
      if (r.ok) { sent += 1; patch(item.key, { state: "done", pct: 100 }); } else patch(item.key, { state: "error", error: r.error });
    }
    setBusy(false);
    if (sent) {
      setItems((list) => list.filter((i) => i.state !== "done"));
      setAviso(`${plural(sent, "foto enviada", "fotos enviadas")}.`);
      router.refresh();
    }
  }

  return (
    <div className="space-y-2">
      <div
        onDragOver={(e) => { e.preventDefault(); setOver(true); }} onDragLeave={() => setOver(false)}
        onDrop={(e) => { e.preventDefault(); setOver(false); aceitar(e.dataTransfer.files); }}
        className={`rounded-lg border-2 border-dashed p-6 text-center text-sm ${over ? "border-sky-500 bg-sky-50 dark:bg-sky-950" : "border-slate-300 dark:border-slate-700"}`}>
        <p>Arraste as fotos para cá ou</p>
        <label className="mt-2 inline-block cursor-pointer text-sky-800 underline underline-offset-2 dark:text-sky-300">
          escolha no computador
          <input ref={input} type="file" name="file" accept={TIPOS.join(",")} multiple disabled={busy} className="sr-only" onChange={(e) => aceitar(e.target.files)} />
        </label>
        <p className="mt-1 text-xs text-slate-600 dark:text-slate-400">JPG, PNG ou WEBP, até 5 MB cada.</p>
      </div>
      {items.length > 0 && <ul className="grid gap-1.5" aria-live="polite">{items.map((i) => (
        <li key={i.key} className="rounded-md border border-slate-200 px-3 py-2 text-sm dark:border-slate-800">
          <p className="truncate"><span className="font-medium">{i.state === "sending" ? `Enviando… ${i.pct}%` : i.state === "done" ? "Enviada" : i.state === "error" ? "Não enviada" : "Pronta"}</span>
            <span className="text-slate-600 dark:text-slate-400"> · {i.file.name}</span></p>
          {i.state === "sending" && <span className="mt-1.5 block h-1.5 overflow-hidden rounded-full bg-slate-200 dark:bg-slate-800"><span className="block h-full bg-sky-600" style={{ width: `${i.pct}%` }} /></span>}
          {i.error && <p className="mt-1 text-red-700 dark:text-red-300">{i.error}</p>}
        </li>))}</ul>}
      {erro && <p role="alert" className="text-sm text-red-700 dark:text-red-300">{erro}</p>}
      {aviso && <p role="status" className="text-sm text-emerald-700 dark:text-emerald-300">{aviso}</p>}
      <label className="block text-sm"><span className="font-medium">Descrição da foto (opcional)</span>
        <input ref={alt} name="alt" maxLength={300} className="mt-1 h-9 w-full rounded-md border border-slate-300 px-3 dark:border-slate-700 dark:bg-slate-950" placeholder="Ex.: pixel P3.9 visto de frente" /></label>
      <Button type="button" disabled={busy || prontas.length === 0} onClick={() => void enviar()}>
        {busy ? "Enviando…" : prontas.length === 1 ? "Enviar foto" : prontas.length > 1 ? `Enviar ${plural(prontas.length, "foto", "fotos")}` : "Enviar fotos"}
      </Button>
    </div>
  );
}
