import { requireCurrentUser } from "@/lib/auth";
import { listUsers, assignableRoles, ROLE_LABELS } from "@/modules/users/users.service";
import { PageHeader, Section, Button, Badge, Card } from "@/components/admin/ui";
import { PageFeedback } from "@/components/admin/page-feedback";
import { ConfirmButton } from "@/components/admin/confirm-button";
import { ImpactPanel } from "@/components/admin/impact-panel";
import { CreateUserForm, ResetPasswordForm } from "@/components/admin/user-password-forms";
import { StepUpField } from "@/components/admin/step-up-field";
import { stepUpView } from "@/modules/auth/step-up";
import { createUserAction, resetPasswordAction, setRolesAction, setActiveAction, resetMfaAction, revokeAllSessionsAction } from "./actions";

export const dynamic = "force-dynamic";

export default async function UsersPage({ searchParams }: { searchParams: Promise<{ msg?: string; erro?: string }> }) {
  const user = await requireCurrentUser();
  const sp = await searchParams;
  const [users, roles] = await Promise.all([listUsers(user), Promise.resolve(assignableRoles(user))]);
  const fmt = (d: Date | null) => (d ? d.toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo", dateStyle: "short", timeStyle: "short" }) : "nunca");
  const su = stepUpView(user);                                       // B1: ações de acesso pedem o código do aplicativo de novo
  return (<div>
    <PageHeader title="Usuários e acessos" description="Quem pode entrar no painel e o que cada pessoa pode fazer. Mudanças valem na próxima página que a pessoa abrir." />
    <PageFeedback sp={sp} />
    <div className="space-y-3">
      {users.map((u) => (
        <Card key={u.id} className="p-4">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <p className="font-medium">{u.name}{u.isSelf && <span className="ml-2 text-xs text-slate-500">(você)</span>}</p>
              <p className="text-sm text-slate-600 dark:text-slate-400">{u.email}</p>
              <p className="mt-1 text-xs text-slate-500">Último acesso: {fmt(u.lastLoginAt)}</p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <Badge tone={u.isActive ? "success" : "neutral"}>{u.isActive ? "Ativo" : "Desativado"}</Badge>
              {u.mustChangePassword && <Badge tone="warning">Aguardando troca de senha</Badge>}
              <Badge tone={u.mfaEnabled ? "success" : u.roles.includes("admin") ? "warning" : "neutral"}>{u.mfaEnabled ? "2 etapas ativa" : u.roles.includes("admin") ? "2 etapas pendente (obrigatória)" : "Sem 2 etapas"}</Badge>
              {u.roles.map((r) => <Badge key={r} tone="info">{ROLE_LABELS[r]?.label ?? r}</Badge>)}
            </div>
          </div>
          <details className="mt-3 text-sm">
            <summary className="cursor-pointer text-sky-800 underline-offset-2 hover:underline dark:text-sky-300">Gerenciar acesso</summary>
            <div className="mt-3 grid gap-4 md:grid-cols-2">
              <form action={setRolesAction} className="space-y-1">
                <input type="hidden" name="userId" value={u.id} /><input type="hidden" name="$email" value={u.email} />
                <fieldset><legend className="mb-1 font-medium">Papéis</legend>
                  {roles.map((r) => <label key={r.code} className="flex items-start gap-2"><input type="checkbox" name="roles" value={r.code} defaultChecked={u.roles.includes(r.code)} className="mt-1 h-4 w-4" /><span>{r.label}</span></label>)}
                </fieldset>
                <ImpactPanel action="access.roles" compact />
                <StepUpField stepUp={su} id={`su-papeis-${u.id}`} always />
                <Button size="sm" type="submit" variant="secondary">Salvar papéis</Button>
              </form>
              <div className="space-y-3">
                <ImpactPanel action="access.password_reset" />
                <ResetPasswordForm action={resetPasswordAction} userId={u.id} email={u.email} stepUp={su} />
                {!u.isSelf && <form action={setActiveAction}>
                  <input type="hidden" name="userId" value={u.id} /><input type="hidden" name="$email" value={u.email} /><input type="hidden" name="active" value={String(!u.isActive)} />
                  <div className="mb-2"><ImpactPanel action={u.isActive ? "access.deactivate" : "access.reactivate"} compact /></div>
                  <div className="mb-2"><StepUpField stepUp={su} id={`su-ativo-${u.id}`} always /></div>
                  {u.isActive ? <ConfirmButton message={`Desativar ${u.email}? O acesso é encerrado imediatamente.`}>Desativar</ConfirmButton> : <Button size="sm" variant="secondary" type="submit">Reativar</Button>}
                </form>}
                {/* B1 (R-02): celular e códigos perdidos — nunca o próprio (o próprio 2FA se troca em Segurança) */}
                {!u.isSelf && u.mfaEnabled && <form action={resetMfaAction}>
                  <input type="hidden" name="userId" value={u.id} /><input type="hidden" name="$email" value={u.email} />
                  <div className="mb-2"><ImpactPanel action="access.mfa_reset" compact /></div>
                  <div className="mb-2"><StepUpField stepUp={su} id={`su-2fa-${u.id}`} always /></div>
                  <ConfirmButton message={`Redefinir a verificação em duas etapas de ${u.email}? As sessões dela são encerradas e ela ativa de novo no próximo acesso.`}>Redefinir 2 etapas</ConfirmButton>
                </form>}
              </div>
            </div>
          </details>
        </Card>))}
    </div>
    <Section title="Novo usuário" description="Uma senha provisória é gerada e mostrada uma única vez. A pessoa entra com ela.">
      <div className="mb-3"><ImpactPanel action="access.user_create" /></div>
      <CreateUserForm action={createUserAction} roles={roles} stepUp={su} />
    </Section>
    {/* B3 — plano de emergência (docs/07-lancamento/PLANO_DE_EMERGENCIA.md): tira todo mundo do painel, inclusive quem invadiu */}
    <Section title="Emergência" description="Suspeita de invasão (alerta de aparelho novo que ninguém reconhece, código errado várias vezes, algo mudado sem ninguém ter mudado)? Encerre todas as sessões e siga o plano de emergência: trocar as senhas e revisar a auditoria.">
      <form action={revokeAllSessionsAction} className="grid max-w-xl gap-3">
        <ImpactPanel action="access.revoke_all_sessions" />
        <StepUpField stepUp={su} id="su-emergencia" always />
        <ConfirmButton message="Encerrar TODAS as sessões do painel? Todas as pessoas, inclusive você, saem agora e entram de novo com senha e código.">Encerrar todas as sessões do painel</ConfirmButton>
      </form>
    </Section>
    <p className="mt-4 text-xs text-slate-500">Você só pode conceder papéis com permissões que você mesmo tem. O último administrador ativo não pode ser desativado nem perder o papel.</p>
  </div>);
}
