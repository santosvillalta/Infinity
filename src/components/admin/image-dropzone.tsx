"use client";
import { useRef, useState } from "react";
import { plural } from "@/lib/pt-format";
import { Button } from "./ui";

const TIPOS = ["image/jpeg", "image/png", "image/webp"];
const MAX = 5 * 1024 * 1024;

/**
 * Envio de fotos por arrastar-e-soltar ou seleção. A validação aqui é só conforto:
 * o servidor revalida tipo e tamanho (Etapa 7) — o navegador nunca é a barreira.
 */
export function ImageDropzone({ action, productId }: { action: (fd: FormData) => void; productId: string }) {
  const input = useRef<HTMLInputElement>(null);
  const [nomes, setNomes] = useState<string[]>([]);
  const [erro, setErro] = useState<string | null>(null);
  const [over, setOver] = useState(false);

  function aceitar(files: FileList | null) {
    if (!files || !input.current) return;
    const ruins = [...files].filter((f) => !TIPOS.includes(f.type) || f.size > MAX);
    setErro(ruins.length ? `Não aceitas: ${ruins.map((f) => f.name).join(", ")} (JPG, PNG ou WEBP até 5 MB).` : null);
    const dt = new DataTransfer();
    [...files].filter((f) => !ruins.includes(f)).forEach((f) => dt.items.add(f));
    input.current.files = dt.files;
    setNomes([...dt.files].map((f) => f.name));
  }

  return (
    <form action={action} className="space-y-2">
      <input type="hidden" name="$id" value={productId} />
      <div
        onDragOver={(e) => { e.preventDefault(); setOver(true); }} onDragLeave={() => setOver(false)}
        onDrop={(e) => { e.preventDefault(); setOver(false); aceitar(e.dataTransfer.files); }}
        className={`rounded-lg border-2 border-dashed p-6 text-center text-sm ${over ? "border-sky-500 bg-sky-50 dark:bg-sky-950" : "border-slate-300 dark:border-slate-700"}`}>
        <p>Arraste as fotos para cá ou</p>
        <label className="mt-2 inline-block cursor-pointer text-sky-800 underline underline-offset-2 dark:text-sky-300">
          escolha no computador
          <input ref={input} type="file" name="file" accept={TIPOS.join(",")} multiple className="sr-only" onChange={(e) => aceitar(e.target.files)} />
        </label>
        {nomes.length > 0 && <p className="mt-2 text-xs text-slate-600 dark:text-slate-400">{plural(nomes.length, "foto pronta", "fotos prontas")}: {nomes.join(", ")}</p>}
      </div>
      {erro && <p role="alert" className="text-sm text-red-700 dark:text-red-300">{erro}</p>}
      <label className="block text-sm"><span className="font-medium">Descrição da foto (opcional)</span>
        <input name="alt" className="mt-1 h-9 w-full rounded-md border border-slate-300 px-3 dark:border-slate-700 dark:bg-slate-950" placeholder="Ex.: pixel P3.9 visto de frente" /></label>
      <Button type="submit" disabled={nomes.length === 0}>{nomes.length === 1 ? "Enviar foto" : "Enviar fotos"}</Button>
    </form>
  );
}
