"use client";
import { setStatsChoiceAction } from "@/app/(storefront)/estatistica/actions";
import type { StatsChoice } from "@/modules/analytics/stats-choice";
import { useStatsChoiceForm } from "./use-stats-choice";

/**
 * Escolha de estatística na página de privacidade (LGPD parte 1 — R-08 §12): mostra como está e deixa mudar a qualquer hora.
 * `browserOptOut` = o navegador já manda Sec-GPC/DNT (a recusa vale mesmo sem o botão).
 */
export function StatsChoicePanel({ choice, browserOptOut }: { choice: StatsChoice; browserOptOut: boolean }) {
  const { onSubmit } = useStatsChoiceForm();
  const refused = choice === "off" || browserOptOut;
  return (
    <div className="rounded-xl border border-st-line p-4 text-sm" data-testid="estatistica-escolha">
      <p className="font-medium">Estatística da navegação</p>
      <p className="mt-1 text-st-muted">
        Hoje a estatística está <strong className="font-semibold text-st-ink">{refused ? "recusada" : "permitida"}</strong>
        {browserOptOut && choice !== "off" ? " (o seu navegador pede privacidade e a loja respeita)" : refused ? " neste navegador" : ""}.
      </p>
      <form action={setStatsChoiceAction} onSubmit={onSubmit} className="mt-2">
        {refused
          ? (choice === "off" && !browserOptOut
            ? <button type="submit" name="choice" value="on" className="st-btn st-btn-secondary min-h-11 px-4">Permitir estatística de novo</button>
            : null)
          : <button type="submit" name="choice" value="off" className="st-btn st-btn-secondary min-h-11 px-4">Recusar estatística</button>}
      </form>
    </div>
  );
}
