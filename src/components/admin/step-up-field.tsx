import Link from "next/link";
import { KeyRound } from "lucide-react";
import type { StepUpView } from "@/modules/auth/step-up";
import { inputClass } from "./ui";

/**
 * Campo de REAUTENTICAÇÃO das ações críticas (B1 — R-02; docs/05-seguranca/R-02_2FA_PAINEL.md §4.6). Vai DENTRO do formulário
 * da ação; o servidor confere (`requireStepUp`). `stepUp` vem da página (`stepUpView(user)`): o campo aparece quando a última
 * confirmação venceu ou vence em menos de 90 s; senão, só informa. Sem `required` no navegador: quem confirmou há pouco em
 * outro formulário da mesma página envia sem digitar (o servidor decide). Sem hooks: serve em componente de servidor e de cliente.
 */
export function StepUpField({ stepUp, id = "stepUpCode" }: { stepUp: StepUpView; id?: string }) {
  if (!stepUp.mfaEnabled) {
    return (
      <p className="flex gap-2 rounded-lg border border-ad-warning/30 bg-ad-warning-bg px-3 py-2 text-sm text-ad-warning">
        <KeyRound aria-hidden="true" className="mt-0.5 h-4 w-4 shrink-0" />
        <span>Esta ação pede a verificação em duas etapas, que ainda não está ativa na sua conta. <Link href="/admin/seguranca" className="font-medium underline underline-offset-2">Ative em Segurança</Link> e volte aqui.</span>
      </p>
    );
  }
  if (!stepUp.required) {
    return (
      <p className="flex gap-2 text-xs text-ad-muted">
        <KeyRound aria-hidden="true" className="mt-0.5 h-3.5 w-3.5 shrink-0" />
        <span>Você confirmou com o código há pouco: esta ação não pede o código agora (vale por mais {stepUp.remainingMinutes} min).</span>
      </p>
    );
  }
  return (
    <label htmlFor={id} className="grid gap-1 text-sm font-medium">
      <span className="flex items-center gap-1.5"><KeyRound aria-hidden="true" className="h-4 w-4 text-ad-muted" />Código do aplicativo autenticador</span>
      <input id={id} name="stepUpCode" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9 ]{6,7}" maxLength={7} spellCheck={false}
        aria-describedby={`${id}-ajuda`} className={`${inputClass} max-w-[12rem] tracking-[0.3em]`} />
      <span id={`${id}-ajuda`} className="text-xs font-normal text-ad-muted">Ação crítica: confirme que é você com os 6 dígitos do celular. Depois disso, por {stepUp.validMinutes} minutos não pede de novo.</span>
    </label>
  );
}
