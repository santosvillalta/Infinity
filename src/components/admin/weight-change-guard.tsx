"use client";
import { useEffect, useRef, useState } from "react";
import { formatGrams, unitWeightGramsFromGrams, weightChangeNeedsConfirm } from "@/modules/products/weight-input";

/**
 * Aviso antes de salvar um peso que mudou 10 vezes ou mais (R-235 — PESO_UM_LUGAR.md): "2" digitado por quem pensa em kg virava 2 g sem erro.
 * Vai DENTRO do <form>. No envio, se o campo `fieldName` mudou 10× ou mais em relação ao gravado (`currentGrams`), o envio é segurado e a tela mostra
 * "de X para Y" com "Sim, salvar" e "Voltar e corrigir". Sem confirmar, nada vai ao servidor. É proteção de digitação (sem JavaScript o formulário
 * salva como sempre; a recusa de decimal e de zero continua no servidor). Primeiro cadastro (nada gravado antes) não pede confirmação.
 * `effects` (opcional): opções cujo frete usa o peso da peça × unidades — mostra o efeito ("100 unidades: de 200 g para 200 kg").
 */
export function WeightChangeGuard({ fieldName, currentGrams, subject, effects }: {
  fieldName: string; currentGrams: number | null; subject: string; effects?: { label: string; packQty: number }[];
}) {
  const anchor = useRef<HTMLDivElement>(null);
  /** Peso (g) que a pessoa confirmou no aviso. Só vale para ESSE número: se o campo mudou depois do aviso, pergunta de novo. */
  const confirmed = useRef<number | null>(null);
  const [pending, setPending] = useState<{ from: number; to: number } | null>(null);

  useEffect(() => {
    const form = anchor.current?.closest("form");
    if (!form) return;
    const onSubmit = (e: SubmitEvent) => {
      const field = form.elements.namedItem(fieldName) as HTMLInputElement | null;
      const r = unitWeightGramsFromGrams(field?.value);
      // confirmação presa ao valor mostrado no aviso (revisão r273, MÉDIA 1): o campo mudou depois do aviso → vale o aviso novo
      if ("grams" in r && r.grams !== null && confirmed.current === r.grams) { confirmed.current = null; return; }
      confirmed.current = null;
      if ("grams" in r && r.grams !== null && weightChangeNeedsConfirm(currentGrams, r.grams)) {
        e.preventDefault(); e.stopImmediatePropagation();
        setPending({ from: currentGrams as number, to: r.grams });
      } else setPending(null);
    };
    // mexeu no campo com o aviso aberto: o aviso (e qualquer confirmação) não vale mais
    const onInput = (e: Event) => { if ((e.target as HTMLElement | null)?.getAttribute?.("name") === fieldName) { confirmed.current = null; setPending(null); } };
    form.addEventListener("submit", onSubmit, true);
    form.addEventListener("input", onInput, true);
    return () => { form.removeEventListener("submit", onSubmit, true); form.removeEventListener("input", onInput, true); };
  }, [fieldName, currentGrams]);

  if (!pending) return <div ref={anchor} hidden />;
  const { from, to } = pending;
  const times = to > from ? to / from : from / to;
  const timesText = `${Math.round(times).toLocaleString("pt-BR")} ${Math.round(times) === 1 ? "vez" : "vezes"} ${to > from ? "maior" : "menor"}`;
  const field = () => anchor.current?.closest("form")?.elements.namedItem(fieldName) as HTMLInputElement | null;
  return (
    <div ref={anchor} role="alert" data-testid="aviso-peso" className="col-span-full rounded-md border border-amber-500 bg-amber-50 p-3 text-sm text-amber-950 dark:bg-amber-950/40 dark:text-amber-100">
      <p><b>Confira o peso:</b> {subject}, de <b>{formatGrams(from)}</b> para <b>{formatGrams(to)}</b> — {timesText}.</p>
      {effects && effects.length > 0 && <ul className="mt-1 list-disc pl-5 text-xs">{effects.map((x) => <li key={x.label}>{x.label}: o frete passaria de {formatGrams(from * x.packQty)} para {formatGrams(to * x.packQty)}.</li>)}</ul>}
      <div className="mt-2 flex flex-wrap gap-2">
        <button type="button" className="min-h-11 rounded-md bg-slate-900 px-3 text-sm font-semibold text-white dark:bg-slate-100 dark:text-slate-900"
          onClick={(ev) => {
            const btn = ev.currentTarget; btn.disabled = true; confirmed.current = to; setPending(null);
            anchor.current?.closest("form")?.requestSubmit();
            confirmed.current = null;   // o envio acontece DENTRO do requestSubmit; se o navegador barrou (campo inválido), a confirmação não fica guardada
          }}>
          Sim, salvar {formatGrams(to)}</button>
        <button type="button" className="min-h-11 rounded-md border border-current px-3 text-sm font-semibold" onClick={() => { setPending(null); field()?.focus(); }}>Voltar e corrigir</button>
      </div>
    </div>
  );
}
