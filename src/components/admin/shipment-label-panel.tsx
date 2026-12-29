"use client";
import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import type { LabelData } from "@/modules/orders/shipment-label-data";
import { NOT_INFORMED } from "@/modules/orders/shipment-label-data";

/**
 * Quadro "Dados para a etiqueta do Melhor Envio" (R-237 P1 — docs/03-funcionalidades/COPIAR_DADOS_ENVIO.md).
 * Dado pessoal: o texto já vem montado da página do pedido; a cópia é feita AQUI, no navegador (`navigator.clipboard.writeText`, no clique).
 * Nada é enviado ao servidor, nada vai para a URL, nada é guardado ou registrado. Sem JavaScript, os campos aparecem em texto simples (sem botões).
 */
const btn = "inline-flex min-h-11 items-center justify-center rounded-md border border-current px-3 text-sm font-semibold disabled:opacity-40";
const btnMain = "inline-flex min-h-11 items-center justify-center rounded-md bg-slate-900 px-4 text-sm font-semibold text-white dark:bg-slate-100 dark:text-slate-900";

export function ShipmentLabelPanel({ data }: { data: LabelData }) {
  const [ready, setReady] = useState(false);
  const [done, setDone] = useState<string | null>(null);
  const [manual, setManual] = useState<string | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const box = useRef<HTMLTextAreaElement>(null);
  useEffect(() => { setReady(true); return () => { if (timer.current) clearTimeout(timer.current); }; }, []);
  useEffect(() => { if (manual !== null) { box.current?.focus(); box.current?.select(); } }, [manual]);

  async function copy(text: string, what: string) {
    try {
      await navigator.clipboard.writeText(text);
      setManual(null); setDone(what);
      if (timer.current) clearTimeout(timer.current);
      timer.current = setTimeout(() => setDone(null), 6000);
    } catch { setDone(null); setManual(text); }   // navegador negou: mostra o texto selecionado para copiar à mão
  }

  return (
    <section aria-labelledby="etiqueta-titulo" className="mb-4 rounded-lg border border-slate-300 p-3 dark:border-slate-700">
      <h3 id="etiqueta-titulo" className="text-base font-semibold">Dados para a etiqueta do Melhor Envio</h3>
      <p className="mt-1 text-xs opacity-80">Nada é enviado a lugar nenhum: os dados ficam só nesta tela e na área de transferência. Depois de usar, copie outra coisa para limpar a área de transferência.</p>

      {data.warnings.length > 0
        ? <ul className="mt-3 grid gap-2" aria-label="Avisos antes de comprar a etiqueta">{data.warnings.map((w, n) => (
          <li key={`${w.id}-${n}`} className="rounded-md border border-amber-500 bg-amber-50 p-2 text-sm text-amber-950 dark:bg-amber-950/40 dark:text-amber-100">{w.text}
            {w.productId && <> <Link href={`/admin/produtos/${w.productId}?aba=medidas`} className="ui-link">Abrir o produto</Link></>}</li>))}</ul>
        : <p className="mt-3 text-sm text-emerald-800 dark:text-emerald-300">✓ Documento, telefone e peso conferidos.</p>}

      <div className="mt-3 flex flex-wrap items-center gap-2">
        {ready && <button type="button" className={btnMain} onClick={() => copy(data.text, "Tudo")}>Copiar tudo</button>}
        <a href="https://melhorenvio.com.br" target="_blank" rel="noopener noreferrer" className={btn}>Abrir o Melhor Envio ↗</a>
      </div>
      <p role="status" aria-live="polite" className="mt-2 min-h-5 text-sm">
        {done && <>Copiado! {done === "Tudo" ? "Serve para ter tudo à mão: o Melhor Envio tem um campo para cada dado, então cole campo por campo (use a lista abaixo)." : `“${done}” está na área de transferência.`}</>}
      </p>
      {manual !== null && <div className="mt-2">
        <label htmlFor="etiqueta-manual" className="text-sm">O navegador não deixou copiar sozinho. O texto está selecionado: use Ctrl+C (ou “Copiar” do menu).</label>
        <textarea id="etiqueta-manual" ref={box} readOnly value={manual} rows={8} className="mt-1 w-full rounded-md border border-slate-400 bg-transparent p-2 font-mono text-xs" />
      </div>}

      <details open className="mt-3">
        <summary className="cursor-pointer text-sm font-semibold">Copiar campo por campo</summary>
        {data.groups.map((g) => (
          <div key={g.id} className="mt-3">
            <h4 className="text-sm font-semibold">{g.title}</h4>
            {g.id === "package" && <p className="text-xs opacity-80">Peso e medidas do cadastro de hoje: podem ser diferentes do que foi cotado na compra.</p>}
            <dl className="mt-1 divide-y divide-slate-200 dark:divide-slate-800">
              {g.fields.map((f) => (
                <div key={f.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-1.5">
                  <dt className="w-full text-xs opacity-70 sm:w-56">{f.label}{f.note ? ` — ${f.note}` : ""}</dt>
                  <dd className={`min-w-0 flex-1 break-words text-sm ${f.empty ? "italic opacity-70" : ""}`}>{f.empty ? NOT_INFORMED : f.value}</dd>
                  {ready && <button type="button" className={btn} disabled={f.empty} aria-label={`Copiar ${f.label}`} onClick={() => copy(f.value, f.label)}>Copiar</button>}
                </div>))}
            </dl>
          </div>))}
      </details>
      <p className="mt-3 text-xs opacity-80">O Melhor Envio é quem define se pede nota fiscal ou outro documento do conteúdo: confirme com o seu contador.</p>
    </section>
  );
}
