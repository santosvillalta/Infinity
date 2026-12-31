"use client";
import { useRef, useState, useTransition } from "react";
import { input } from "@/components/admin/ui";
import { cn } from "@/components/admin/ui/cn";
import { formatBRL } from "@/lib/money";
import { EMPTY_BOX, MAX_BOXES, type BoxFields } from "@/modules/shipping/label-price";
import type { LabelPriceResult } from "@/modules/shipping/label-price.service";

/**
 * Quadro "Preço do envio no Melhor Envio" (R-237 P3 — docs/03-funcionalidades/PRECO_DO_ENVIO_NO_PEDIDO.md). Só consulta, só no clique:
 * o servidor confere o pedido e a permissão de novo; o que se digita aqui não é gravado.
 */
const btn = "inline-flex min-h-11 items-center justify-center rounded-md border border-current px-3 text-sm font-semibold aria-disabled:opacity-40";
const btnMain = "inline-flex min-h-11 items-center justify-center rounded-md bg-slate-900 px-4 text-sm font-semibold text-white aria-disabled:opacity-60 dark:bg-slate-100 dark:text-slate-900";
const FIELDS = [["weight", "Peso (g)", "numeric"], ["height", "Altura (cm)", "decimal"], ["width", "Largura (cm)", "decimal"], ["length", "Comprimento (cm)", "decimal"]] as const;
const TONE = { worse: "text-red-800 dark:text-red-300", better: "text-emerald-800 dark:text-emerald-300", even: "" } as const;
const warn = "rounded-md border border-amber-500 bg-amber-50 p-2 text-sm text-amber-950 dark:bg-amber-950/40 dark:text-amber-100";
const when = (iso: string) => new Date(iso).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }).replace(",", " às");

export function LabelPricePanel({ orderId, suggestion, missing, quote }: {
  orderId: string; suggestion: BoxFields; missing: string[]; quote: (orderId: string, boxes: BoxFields[]) => Promise<LabelPriceResult>;
}) {
  const [boxes, setBoxes] = useState<BoxFields[]>([suggestion]);
  const [result, setResult] = useState<LabelPriceResult | null>(null);
  const [pending, start] = useTransition();
  const change = (next: BoxFields[]) => { setBoxes(next); setResult(null); };   // preço velho não fica ao lado de caixa nova
  // nada é desligado durante a consulta (o teclado perderia o lugar): quem segura o segundo clique é esta trava
  const busy = useRef(false);
  const ask = () => {
    if (busy.current) return;
    busy.current = true;
    start(async () => {
      try { setResult(await quote(orderId, boxes)); }
      catch { setResult({ ok: false, message: "A consulta não voltou. Nada foi comprado. Tente de novo." }); }
      finally { busy.current = false; }
    });
  };

  return (
    <section aria-labelledby="preco-envio-titulo" className="mb-4 rounded-lg border border-slate-300 p-3 dark:border-slate-700">
      <h3 id="preco-envio-titulo" className="text-base font-semibold">Preço do envio no Melhor Envio</h3>
      <p className="mt-1 text-xs opacity-80">Só consulta: nada é comprado e nada vai para o carrinho do Melhor Envio.</p>
      <p className="mt-3 text-sm font-semibold">Caixa fechada</p>
      <p className="text-xs opacity-80">{suggestion.weight ? "Preenchido com a soma dos itens (caixas empilhadas). " : ""}Meça e pese a caixa já fechada e arredonde um pouco para cima.</p>
      {missing.map((name) => <p key={name} className={cn(warn, "mt-2")}>Faltam peso e medidas de “{name}”. Meça a caixa fechada e digite abaixo.</p>)}

      <form onSubmit={(e) => { e.preventDefault(); ask(); }}>
        {boxes.map((b, n) => (
          <fieldset key={n} className="mt-2 grid grid-cols-2 gap-2 md:grid-cols-4">
            <legend className={boxes.length > 1 ? "mb-1 text-sm font-semibold" : "sr-only"}>Caixa {n + 1}</legend>
            {FIELDS.map(([key, label, mode]) => (
              <label key={key} className="text-xs">{label}
                <input inputMode={mode} autoComplete="off" value={b[key]} readOnly={pending} className={input}
                  onChange={(e) => change(boxes.map((x, i) => (i === n ? { ...x, [key]: e.target.value } : x)))} /></label>
            ))}
            {boxes.length > 1 && <button type="button" className={cn(btn, "col-span-2 justify-self-start md:col-span-4")} aria-disabled={pending || undefined}
              onClick={() => { if (!busy.current) change(boxes.filter((_, i) => i !== n)); }}>Remover caixa {n + 1}</button>}
          </fieldset>
        ))}
        <div className="mt-3 grid gap-2 sm:flex">
          <button type="submit" className={btnMain} aria-disabled={pending || undefined}>{pending ? "Consultando…" : "Ver preços"}</button>
          {boxes.length < MAX_BOXES && <button type="button" className={btn} aria-disabled={pending || undefined} onClick={() => { if (!busy.current) change([...boxes, { ...EMPTY_BOX }]); }}>+ Outra caixa</button>}
        </div>
      </form>

      <div role="status" aria-live="polite" className="mt-3">
        {result && !result.ok && <p className={warn}>{result.message}</p>}
        {result?.ok && <>
          <p className="text-sm font-semibold">{result.paidSentence}</p>
          {result.chosenMissing && <p className={cn(warn, "mt-2")}>O serviço que o cliente escolheu não apareceu para esta caixa.</p>}
          <div aria-hidden="true" className="mt-2 hidden grid-cols-[2fr_1fr_1fr_2fr] gap-3 border-b border-slate-300 px-2 py-1 text-xs font-semibold uppercase opacity-70 md:grid dark:border-slate-700">
            <span>Serviço</span><span>Prazo da transportadora</span><span className="text-right">Preço</span><span className="text-right">Para a loja</span>
          </div>
          <ul aria-label="Preços por serviço" className="mt-2 grid gap-2 md:mt-0 md:gap-0">
            {result.options.map((o) => (
              <li key={o.serviceCode} className={cn("grid grid-cols-[1fr_auto] gap-x-3 rounded-md border border-slate-300 p-2 text-sm md:grid-cols-[2fr_1fr_1fr_2fr] md:items-center md:rounded-none md:border-0 md:border-b dark:border-slate-700",
                o.chosen && "bg-blue-50 dark:bg-blue-950/40")}>
                <span className="font-medium md:font-normal">{o.name}
                  {o.chosen && <span className="mt-1 block w-fit rounded-full border border-blue-600 px-2 text-xs font-semibold text-blue-800 dark:text-blue-300">escolhido pelo cliente</span>}</span>
                <span className="order-3 col-span-2 text-xs md:order-none md:col-span-1 md:text-sm">{o.etaDays == null ? "prazo não informado" : `${o.etaDays} ${o.etaDays === 1 ? "dia útil" : "dias úteis"}`}</span>
                <span className="text-right font-semibold tabular-nums md:font-normal">{formatBRL(o.priceCents)}</span>
                <span className={cn("order-4 col-span-2 text-xs font-semibold md:order-none md:col-span-1 md:text-right md:text-sm", o.compared && TONE[o.compared.tone])}>{o.compared?.text ?? "—"}</span>
              </li>
            ))}
          </ul>
          <p className="mt-2 text-xs opacity-80">Consultado em {when(result.at)}, com valor declarado de {formatBRL(result.declaredCents)} (os itens). O valor final é o que o Melhor Envio mostrar na hora da compra.</p>
        </>}
      </div>
    </section>
  );
}
