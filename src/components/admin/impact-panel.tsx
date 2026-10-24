import { ChevronDown, KeyRound, ShieldAlert, Undo2, UserRound, Wrench, Wallet } from "lucide-react";
import { ACTION_CLASS_LABEL, ADMIN_ACTIONS, REVERSIBILITY_LABEL, stepUpAlwaysFresh, type AdminActionKey } from "@config/admin-actions";
import { Badge } from "./ui";

/**
 * Painel de IMPACTO de uma ação administrativa (Etapa 26A.5): classe, reversibilidade, o que muda para cliente,
 * operação e dinheiro, e como desfazer (ou por que não dá). Só explica — quem decide é o servidor.
 * Fonte única: `config/admin-actions.ts`.
 * Lote L7 (docs/03-funcionalidades/UIUX_L7_AVISOS_DE_IMPACTO.md): ação NÃO financeira que se desfaz por completo (ou não tem o que
 * desfazer) vem fechada — uma linha com os selos e "Ver o que muda e como desfazer" (`<details>`: toque e teclado, sem hover). Dinheiro,
 * irreversível, "até um evento" e compensável continuam abertos. Risco e o conteúdo extra da tela ficam sempre à vista.
 */
export function ImpactPanel({ action, compact = false, extra }: { action: AdminActionKey; compact?: boolean; extra?: React.ReactNode }) {
  const a = ADMIN_ACTIONS[action]; const cls = ACTION_CLASS_LABEL[a.cls];
  const irreversible = a.reversibility === "irreversible";
  const recolhe = a.cls !== "financial" && (a.reversibility === "reversible" || a.reversibility === "none");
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
    {/* B1 (R-02): ação crítica — o servidor pede o código do aplicativo de novo (reautenticação; `stepUp` no catálogo). Ação de
        ACESSO pede toda vez, sem a janela de 5 minutos (6ª conferência do #72: o aviso dizia "5 minutos" também nelas) */}
    {"stepUp" in a && a.stepUp && <p className="mt-1 flex gap-2"><KeyRound aria-hidden="true" className="mt-0.5 h-4 w-4 shrink-0 text-ad-muted" /><span><span className="font-medium">Confirmação:</span> {stepUpAlwaysFresh(action)
      ? "pede o código do aplicativo autenticador (verificação em duas etapas) toda vez, mesmo que você tenha confirmado há pouco."
      : "pede o código do aplicativo autenticador (verificação em duas etapas), se você não confirmou nos últimos 5 minutos."}</span></p>}
  </>);
  return (
    // revisão do #59 (B12): grupo com nome — o leitor de tela anuncia de que ação é este painel
    <div role="group" aria-label={`O que acontece: ${a.label}`} className={`rounded-lg border text-sm ${recolhe ? "px-3 py-1.5" : "p-3"} ${irreversible ? "border-ad-danger/30 bg-ad-danger-bg/40" : "border-ad-line bg-ad-subtle"}`} data-testid={`impacto-${action}`}>
      {recolhe ? (<details className="group">
        <summary className="flex min-h-10 cursor-pointer list-none flex-wrap items-center gap-1.5 rounded-md sm:min-h-8 [&::-webkit-details-marker]:hidden">
          {selos}
          <span className="ml-1 inline-flex items-center gap-1 text-xs font-medium text-ad-ink-2 underline decoration-ad-line-strong underline-offset-2">Ver o que muda e como desfazer<ChevronDown aria-hidden="true" className="h-3.5 w-3.5 transition-transform group-open:rotate-180" /></span>
        </summary>
        <div className="pb-1.5">{detalhes}</div>
      </details>) : (<><p className="flex flex-wrap items-center gap-1.5">{selos}</p>{detalhes}</>)}
      {/* revisão do #68 (N-1): o risco fica FORA do que o modo compacto esconde e, no L7, fora do que vem fechado */}
      {"risk" in a && a.risk && <p className="mt-1 flex gap-2 text-ad-warning"><ShieldAlert aria-hidden="true" className="mt-0.5 h-4 w-4 shrink-0" /><span>{a.risk}</span></p>}
      {extra}
    </div>
  );
}

export const isIrreversible = (action: AdminActionKey) => ADMIN_ACTIONS[action].reversibility === "irreversible";
