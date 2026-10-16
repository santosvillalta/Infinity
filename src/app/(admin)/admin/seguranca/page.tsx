import { requireCurrentUser } from "@/lib/auth";
import { Badge, Button, ButtonLink, Card, PageHeader, Section } from "@/components/admin/ui";
import { PageFeedback } from "@/components/admin/page-feedback";
import { ImpactPanel } from "@/components/admin/impact-panel";
import { ConfirmButton } from "@/components/admin/confirm-button";
import { StepUpField } from "@/components/admin/step-up-field";
import { RegenerateCodesForm } from "@/components/admin/mfa-forms";
import { mfaStatus } from "@/modules/auth/admin-mfa.service";
import { listOwnSessions } from "@/modules/auth/admin-sessions.service";
import { stepUpView } from "@/modules/auth/step-up";
import { adminSecurity } from "@config/admin-security";
import { regenerateRecoveryCodesAction, revokeOtherSessionsAction, revokeSessionAction, startMfaChangeAction } from "./actions";

export const dynamic = "force-dynamic";
export const metadata = { title: "Segurança da conta" };

const fmt = (d: Date) => d.toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo", dateStyle: "short", timeStyle: "short" });

/** Segurança da PRÓPRIA conta (B1 — R-02): verificação em duas etapas, códigos de recuperação e sessões abertas. Qualquer papel. */
export default async function SecurityPage({ searchParams }: { searchParams: Promise<{ msg?: string; erro?: string; aviso?: string }> }) {
  const user = await requireCurrentUser();
  const sp = await searchParams;
  const [status, sessions] = await Promise.all([mfaStatus(user.id), listOwnSessions(user)]);
  const su = stepUpView(user);
  const others = sessions.filter((s) => !s.current).length;
  return (<div>
    <PageHeader title="Segurança da sua conta" description="Verificação em duas etapas, códigos de recuperação e os aparelhos com o painel aberto." />
    <PageFeedback sp={sp} />

    <Section title="Verificação em duas etapas" description="Além da senha, o painel pede um código do aplicativo autenticador do seu celular.">
      {status.enabledAt ? (
        <div className="grid gap-4">
          <p className="flex flex-wrap items-center gap-2 text-sm"><Badge tone="success">Ativa</Badge> desde {fmt(status.enabledAt)} · {status.recoveryCodesLeft} de {adminSecurity.recovery.count} códigos de recuperação ainda não usados</p>
          {status.recoveryCodesLeft <= 3 && <p className="text-sm text-ad-warning">Restam poucos códigos de recuperação. Gere novos abaixo e guarde-os.</p>}
          <div className="grid gap-4 md:grid-cols-2">
            <Card className="p-4">
              <h3 className="font-medium">Trocar de celular</h3>
              <p className="mt-1 text-sm text-ad-muted">Gera um QR code novo para o celular novo. O antigo vale até você confirmar.</p>
              <form action={startMfaChangeAction} className="mt-3 grid gap-2">
                <ImpactPanel action="access.mfa_change" compact />
                <StepUpField stepUp={su} id="su-trocar" />
                <Button type="submit" variant="secondary" size="sm" className="justify-self-start">Trocar de celular</Button>
              </form>
            </Card>
            <Card className="p-4">
              <h3 className="font-medium">Códigos de recuperação</h3>
              <p className="mt-1 text-sm text-ad-muted">Servem para entrar se o celular sumir (cada um vale uma vez). Gerar novos invalida os antigos.</p>
              <div className="mt-3 grid gap-2">
                <ImpactPanel action="access.recovery_regenerate" compact />
                <RegenerateCodesForm action={regenerateRecoveryCodesAction} account={user.email} stepUp={su} />
              </div>
            </Card>
          </div>
        </div>
      ) : (
        <div className="grid gap-3">
          <p className="flex flex-wrap items-center gap-2 text-sm"><Badge tone={user.roles.includes("admin") ? "warning" : "neutral"}>Desativada</Badge>
            {user.roles.includes("admin") ? "Obrigatória para administradores." : "Recomendada — e necessária para estorno, promoção, dados da empresa, liberar códigos e usuários."}</p>
          <ButtonLink href="/admin/seguranca/ativar" className="justify-self-start">Ativar agora</ButtonLink>
        </div>
      )}
    </Section>

    <Section title="Sessões abertas" description={`O painel fecha sozinho depois de ${adminSecurity.session.idleMinutes} minutos sem uso ou ${adminSecurity.session.absoluteHours} horas desde a entrada. Não reconhece um aparelho? Encerre e troque a senha.`}>
      <div className="mb-3"><ImpactPanel action="access.session_revoke" compact /></div>
      <ul className="grid gap-2" aria-label="Sessões abertas">
        {sessions.map((s) => (
          <li key={s.id} className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-ad-line p-3 text-sm">
            <div>
              <p className="font-medium">{s.device} {s.current && <Badge tone="info">Esta sessão</Badge>}</p>
              <p className="text-xs text-ad-muted">Entrou em {fmt(s.createdAt)} · último uso {fmt(s.lastSeenAt)}{s.mfa ? " · com código do celular" : " · só com senha"}{s.ip ? ` · IP ${s.ip}` : ""}</p>
            </div>
            {!s.current && <form action={revokeSessionAction}><input type="hidden" name="sessionId" value={s.id} />
              <ConfirmButton message={`Encerrar a sessão de ${s.device}?`}>Encerrar</ConfirmButton></form>}
          </li>))}
      </ul>
      {others > 0 && <form action={revokeOtherSessionsAction} className="mt-3">
        <ConfirmButton message="Encerrar todas as outras sessões? Só esta continua aberta.">Encerrar todas as outras ({others})</ConfirmButton></form>}
    </Section>
  </div>);
}
