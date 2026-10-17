import Link from "next/link";
import { KeyRound } from "lucide-react";
import type { StepUpView } from "@/modules/auth/step-up";
import { inputClass } from "./ui";

/**
 * Campo de REAUTENTICAÇÃO das ações críticas (B1 — R-02; docs/05-seguranca/R-02_2FA_PAINEL.md §4.6 e §11). Vai DENTRO do
 * formulário da ação; o servidor confere (`requireStepUp`). `stepUp` vem da página (`stepUpView(user)`).
 * Revisão do #69 (P-8): com 2FA ativo o campo aparece SEMPRE — opcional enquanto a confirmação recente vale, obrigatório quando
 * vence (ou em ações de acesso, que pedem toda vez) — e nunca "some" se a janela vencer com o formulário aberto.
 * `data-step-up-required` marca o estado na hora da página (o ajudante do E2E só preenche quando é obrigatório).
 * Sem `required` no navegador: quem confirmou há pouco envia sem digitar (o servidor decide). `compact`: linha de tabela.
 * Sem hooks: serve em componente de servidor e de cliente.
 */
export function StepUpField({ stepUp, id = "stepUpCode", compact = false, always = false, recovery = false }: { stepUp: StepUpView; id?: string; compact?: boolean;
  /** ação de acesso (`access.*`): pede o código toda vez, mesmo com confirmação recente */
  always?: boolean;
  /** 4ª revisão do #69 (M-1): "Trocar de celular" e "Gerar novos códigos" aceitam também um código de recuperação (letras e hífen),
   *  junto com a senha (5ª revisão, A-2: o campo da senha aparece logo abaixo) */
  recovery?: boolean }) {
  if (!stepUp.mfaEnabled) {
    return (
      <p className="flex gap-2 rounded-lg border border-ad-warning/30 bg-ad-warning-bg px-3 py-2 text-sm text-ad-warning">
        <KeyRound aria-hidden="true" className="mt-0.5 h-4 w-4 shrink-0" />
        <span>Esta ação pede a verificação em duas etapas, que ainda não está ativa na sua conta. <Link href="/admin/seguranca" className="font-medium underline underline-offset-2">Ative em Segurança</Link> e volte aqui.</span>
      </p>
    );
  }
  const required = always || stepUp.required;
  const input = (<input id={id} name="stepUpCode" spellCheck={false} data-step-up-required={required ? "true" : "false"} placeholder={compact ? "código" : undefined}
    {...(recovery ? { autoComplete: "off", autoCapitalize: "none", maxLength: 16 } : { inputMode: "numeric" as const, autoComplete: "one-time-code", pattern: "[0-9 ]{6,7}", maxLength: 7 })}
    {...(compact ? { "aria-label": "Código do aplicativo autenticador" } : { "aria-describedby": `${id}-ajuda` })}
    className={`${inputClass} ${compact ? "w-24" : "max-w-[12rem]"} tracking-[0.3em]`} />);
  if (compact) return input;
  const field = (
    <label htmlFor={id} className="grid gap-1 text-sm font-medium">
      <span className="flex items-center gap-1.5"><KeyRound aria-hidden="true" className="h-4 w-4 text-ad-muted" />{recovery ? "Código do aplicativo ou de recuperação" : "Código do aplicativo autenticador"}{!required && <span className="font-normal text-ad-muted"> (opcional agora)</span>}</span>
      {input}
      <span id={`${id}-ajuda`} className="text-xs font-normal text-ad-muted">{recovery
        ? "Ação de acesso: confirme com os 6 dígitos do celular — ou, se perdeu o celular, com um código de recuperação que ainda não usou (ele fica gasto) e a sua senha abaixo. Pede toda vez."
        : always
        ? "Ação de acesso: confirme com os 6 dígitos do celular. Ela pede o código toda vez."
        : required ? `Ação crítica: confirme que é você com os 6 dígitos do celular. Depois disso, por ${stepUp.validMinutes} minutos não pede de novo.`
        : `Você confirmou com o código há pouco (vale por mais ${stepUp.remainingMinutes} min): pode enviar sem digitar. Se a confirmação vencer antes, digite aqui.`}</span>
    </label>
  );
  if (!recovery) return field;
  // 5ª revisão do #69 (A-2): com o código de RECUPERAÇÃO, a senha da conta vai junto (sessão roubada + 1 código não troca o 2FA)
  return (
    <div className="grid gap-3">
      {field}
      <label htmlFor={`${id}-senha`} className="grid gap-1 text-sm font-medium">
        <span>Sua senha <span className="font-normal text-ad-muted">(só se usar um código de recuperação)</span></span>
        <input id={`${id}-senha`} name="stepUpPassword" type="password" autoComplete="current-password" className={`${inputClass} max-w-[16rem]`} />
      </label>
    </div>
  );
}
