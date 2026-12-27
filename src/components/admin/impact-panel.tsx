import { ChevronDown, KeyRound, ShieldAlert, Undo2, UserRound, Wrench, Wallet } from "lucide-react";
import { ACTION_CLASS_LABEL, ADMIN_ACTIONS, REVERSIBILITY_LABEL, stepUpAlwaysFresh, type AdminActionKey } from "@config/admin-actions";
import { Badge } from "./ui";

/**
 * Lote L7, refeito na revisão do #124 (docs/03-funcionalidades/UIUX_L7_AVISOS_DE_IMPACTO.md): LISTA DE PERMITIDOS a vir fechados, por
 * nome — ações sem dinheiro, e-mail, estoque, prazo legal, acesso nem código do autenticador, que se desfazem por completo. Fora da
 * lista, o painel vem ABERTO. O teste `impact-panel-recolhe.test.ts` guarda esta lista por nome.
 */
export const IMPACT_COLLAPSIBLE: ReadonlySet<AdminActionKey> = new Set<AdminActionKey>([
  // re-revisão do #124: sem support.status (efeito externo) nem calendar.event/promotion.unschedule (tela com OpsAction)
  "promotion.draft", "product.unpublish", "product.archive", "offer.add", "offer.toggle", "offer.order",
  "brand.change", "quote.edit_accepted", "quote.start", "support.escalate", "support.deescalate", "search.alias", "guide.draft",
]);
/** Falha FECHADO: mesmo na lista, só recolhe se o catálogo AINDA disser reversível por completo, não financeira, sem risco, sem código
 *  do autenticador e "Nenhum" no financeiro. Se alguém mudar a ação no catálogo, o painel volta a abrir sozinho. */
function podeRecolher(action: AdminActionKey): boolean {
  const a = ADMIN_ACTIONS[action] as { cls: string; reversibility: string; money: string; risk?: string; stepUp?: boolean };
  return IMPACT_COLLAPSIBLE.has(action) && a.reversibility === "reversible" && a.cls !== "financial" && !a.risk && !a.stepUp && /^Nenhum/.test(a.money);
}

/**
 * Painel de IMPACTO de uma ação administrativa (Etapa 26A.5): classe, reversibilidade, o que muda para cliente,
 * operação e dinheiro, e como desfazer (ou por que não dá). Só explica — quem decide é o servidor.
 * Fonte única: `config/admin-actions.ts`.
 * Lote L7: só as ações de `IMPACT_COLLAPSIBLE` vêm fechadas — uma linha com os selos e "Ver o que muda e como desfazer" (`<details>`:
 * toque e teclado, sem hover). `sempreAberto` (OpsAction, onde "Entendi" vem logo depois) nunca recolhe. A "Confirmação" (código do
 * autenticador), o risco e o conteúdo extra da tela ficam sempre FORA do que recolhe.
 */
export function ImpactPanel({ action, compact = false, extra, sempreAberto = false }: { action: AdminActionKey; compact?: boolean; extra?: React.ReactNode; sempreAberto?: boolean }) {
  const a = ADMIN_ACTIONS[action]; const cls = ACTION_CLASS_LABEL[a.cls];
  const irreversible = a.reversibility === "irreversible";
  const recolhe = !sempreAberto && podeRecolher(action);
  const Line = ({ icon: I, label, children }: { icon: typeof Wallet; label: string; children: React.ReactNode }) => (
    <li className="flex min-w-0 gap-2"><I aria-hidden="true" className="mt-0.5 h-4 w-4 shrink-0 text-ad-muted" /><span className="min-w-0"><span className="font-medium">{label}:</span> {children}</span></li>);
  const selos = (<>
    <Badge tone={cls.tone}>{cls.label}</Badge>
    <Badge tone={irreversible ? "danger" : a.reversibility === "reversible" ? "success" : a.reversibility === "none" ? "neutral" : "warning"}>{REVERSIBILITY_LABEL[a.reversibility]}</Badge>
  </>);
  const detalhes = (<>
    {!compact && <ul className="mt-2 grid gap-1.5">
      <Line icon={UserRound} label="Para o cliente">{a.customer}</Line>
      <Line icon={Wrench} label="Na operação">{a.operation}</Line>
      <Line icon={Wallet} label="No financeiro">{a.money}</Line>
    </ul>}
    <p className="mt-2 flex gap-2"><Undo2 aria-hidden="true" className="mt-0.5 h-4 w-4 shrink-0 text-ad-muted" /><span><span className="font-medium">{irreversible ? "Não dá para desfazer" : a.reversibility === "none" ? "Nada a desfazer" : "Como desfazer"}:</span> {a.undo}</span></p>
  </>);
  return (
    // revisão do #59 (B12): grupo com nome — o leitor de tela anuncia de que ação é este painel
    <div role="group" aria-label={`O que acontece: ${a.label}`} className={`rounded-lg border text-sm ${recolhe ? "px-3 py-1" : "p-3"} ${irreversible ? "border-ad-danger/30 bg-ad-danger-bg/40" : "border-ad-line bg-ad-subtle"}`} data-testid={`impacto-${action}`}>
      {recolhe ? (<details className="group">
        <summary className="flex min-h-11 cursor-pointer list-none flex-wrap items-center gap-1.5 rounded-md [&::-webkit-details-marker]:hidden">
          {selos}
          <span className="ml-1 inline-flex items-center gap-1 text-xs font-medium text-ad-ink-2 underline decoration-ad-line-strong underline-offset-2">Ver o que muda e como desfazer<ChevronDown aria-hidden="true" className="h-3.5 w-3.5 transition-transform group-open:rotate-180" /></span>
        </summary>
        <div className="pb-1.5">{detalhes}</div>
      </details>) : (<><p className="flex flex-wrap items-center gap-1.5">{selos}</p>{detalhes}</>)}
      {/* revisão do #68 (N-1): o risco fica FORA do que o modo compacto esconde e, no L7, fora do que vem fechado */}
      {"risk" in a && a.risk && <p className="mt-1 flex gap-2 text-ad-warning"><ShieldAlert aria-hidden="true" className="mt-0.5 h-4 w-4 shrink-0" /><span>{a.risk}</span></p>}
      {/* B1 (R-02): ação crítica — o servidor pede o código do aplicativo de novo (reautenticação; `stepUp` no catálogo). Ação de
          ACESSO pede toda vez, sem a janela de 5 minutos (6ª conferência do #72: o aviso dizia "5 minutos" também nelas).
          Revisão do #124: sempre FORA do que recolhe. */}
      {"stepUp" in a && a.stepUp && <p className="mt-1 flex gap-2"><KeyRound aria-hidden="true" className="mt-0.5 h-4 w-4 shrink-0 text-ad-muted" /><span><span className="font-medium">Confirmação:</span> {stepUpAlwaysFresh(action)
        ? "pede o código do aplicativo autenticador (verificação em duas etapas) toda vez, mesmo que você tenha confirmado há pouco."
        : "pede o código do aplicativo autenticador (verificação em duas etapas), se você não confirmou nos últimos 5 minutos."}</span></p>}
      {extra}
    </div>
  );
}

export const isIrreversible = (action: AdminActionKey) => ADMIN_ACTIONS[action].reversibility === "irreversible";
