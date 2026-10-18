"use client";
import Link from "next/link";
import { useState } from "react";
import { setStatsChoiceAction } from "@/app/(storefront)/estatistica/actions";
import { useStatsChoiceForm } from "./use-stats-choice";

/**
 * Aviso DISCRETO de estatística (LGPD parte 1 — docs/05-seguranca/R-08_LGPD_DIREITOS_DO_TITULAR.md §12, D-7). Faixa pequena na 1ª visita,
 * SEM bloquear nada: não é diálogo, não prende o foco e nada depende de hover. Os dois botões são formulários comuns (funcionam sem
 * JavaScript) e a escolha vira o cookie `infinity_stats`; com JavaScript a faixa some na hora. No celular fica acima do botão de
 * WhatsApp e, nas páginas com a barra fixa de compra (produto e carrinho), acima dela também (globals.css, classe st-stats).
 * Quem manda Sec-GPC/DNT já recusa pelo navegador e não vê a faixa (o layout decide). Texto simples, para leigo.
 */
export function StatsNotice() {
  const [hidden, setHidden] = useState(false);
  const { onSubmit } = useStatsChoiceForm(() => setHidden(true));
  if (hidden) return null;
  return (
    <section role="region" aria-label="Aviso de estatística da loja"
      className="st-stats fixed inset-x-3 bottom-20 sm:bottom-4 z-40 rounded-xl border border-st-line bg-st-surface p-3 text-sm shadow-lg sm:inset-x-auto sm:left-4 sm:max-w-md">
      <p className="text-st-ink">
        Usamos estatísticas simples da navegação, <strong className="font-semibold">sem o seu nome</strong>, para melhorar a loja. Você pode recusar.{" "}
        <Link href="/institucional/privacidade" className="ui-link">Política de privacidade</Link>
      </p>
      <form action={setStatsChoiceAction} onSubmit={onSubmit} className="mt-1 flex flex-wrap gap-2">
        <button type="submit" name="choice" value="off" className="st-btn st-btn-secondary min-h-11 px-4">Recusar estatística</button>
        <button type="submit" name="choice" value="seen" className="st-btn st-btn-primary min-h-11 px-4">Entendi</button>
      </form>
    </section>
  );
}
