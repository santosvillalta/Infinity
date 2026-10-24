"use client";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { setStatsChoiceAction } from "@/app/(storefront)/estatistica/actions";
import { useStatsChoiceForm } from "./use-stats-choice";

/**
 * Aviso DISCRETO de estatística (LGPD parte 1 — docs/05-seguranca/R-08_LGPD_DIREITOS_DO_TITULAR.md §12, D-7). Faixa pequena na 1ª visita,
 * SEM bloquear nada: não é diálogo, não prende o foco e nada depende de hover. Os dois botões são formulários comuns (funcionam sem
 * JavaScript) e a escolha vira o cookie `infinity_stats`; com JavaScript a faixa some na hora. Lote L1
 * (docs/03-funcionalidades/UIUX_L1_BOTOES_FLUTUANTES.md): no celular é uma faixa colada no rodapé; o WhatsApp sobe acima dela e, nas
 * páginas com a barra fixa de compra, ela fica logo acima da barra (globals.css, classe st-stats). Some com o menu do celular aberto.
 * Quem manda Sec-GPC/DNT já recusa pelo navegador e não vê a faixa (o layout decide). Texto simples, para leigo.
 */
export function StatsNotice() {
  const [hidden, setHidden] = useState(false);
  const { onSubmit } = useStatsChoiceForm(() => setHidden(true));
  const box = useRef<HTMLElement>(null);
  // a altura da faixa vira `--st-stats-h`: o WhatsApp e o fim do rodapé ficam acima dela (sem JavaScript vale a reserva do CSS)
  useEffect(() => {
    const el = box.current; if (!el) return;
    const root = document.documentElement;
    const informa = () => root.style.setProperty("--st-stats-h", `${el.offsetHeight}px`);
    informa();
    const ro = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(informa); ro?.observe(el);
    return () => { ro?.disconnect(); root.style.removeProperty("--st-stats-h"); };
  }, [hidden]);
  if (hidden) return null;
  return (
    <section ref={box} role="region" aria-label="Aviso de estatística da loja"
      className="st-stats fixed inset-x-0 bottom-0 z-40 rounded-t-2xl border-t border-st-line bg-st-surface px-4 pb-[calc(0.75rem+env(safe-area-inset-bottom))] pt-3 text-[0.8125rem] leading-snug shadow-[0_-10px_28px_-14px_rgb(0_0_0/0.35)] sm:inset-x-auto sm:bottom-4 sm:left-4 sm:max-w-md sm:rounded-xl sm:border sm:p-3 sm:text-sm sm:leading-normal sm:shadow-lg">
      <p className="text-st-ink">
        Usamos estatísticas simples da navegação, <strong className="font-semibold">sem o seu nome</strong>, para melhorar a loja. Você pode recusar.{" "}
        <Link href="/institucional/privacidade" className="ui-link">Política de privacidade</Link>
      </p>
      <form action={setStatsChoiceAction} onSubmit={onSubmit} className="mt-2 flex flex-wrap gap-2 sm:mt-1">
        <button type="submit" name="choice" value="off" className="st-btn st-btn-secondary min-h-11 flex-[1_1_9.5rem] px-3 text-sm sm:flex-none sm:px-4 sm:text-[0.95rem]">Recusar estatística</button>
        <button type="submit" name="choice" value="seen" className="st-btn st-btn-primary min-h-11 flex-[1_1_9.5rem] px-3 text-sm sm:flex-none sm:px-4 sm:text-[0.95rem]">Entendi</button>
      </form>
    </section>
  );
}
