import Link from "next/link";
import { requireCurrentUser } from "@/lib/auth";
import { qrSvg } from "@/lib/qr";
import { Card } from "@/components/admin/ui";
import { ImpactPanel } from "@/components/admin/impact-panel";
import { EnrollConfirmForm } from "@/components/admin/mfa-forms";
import { enrollmentView } from "@/modules/auth/admin-mfa.service";
import { confirmMfaAction } from "../actions";
import { brand } from "@config/brand-text";

export const dynamic = "force-dynamic";
export const metadata = { title: "Ativar a verificação em duas etapas" };

/**
 * Ativação do 2FA (B1 — R-02): QR code gerado NO SERVIDOR (o segredo nunca vai a serviço externo) + a chave em texto, e a
 * confirmação com um código. Administrador sem 2FA só vê esta tela (layout). Também serve para "Trocar de celular".
 */
export default async function ActivateMfaPage() {
  const user = await requireCurrentUser();
  const view = await enrollmentView(user);
  if (!view) {
    return (
      <Card className="p-6">
        <h1 className="text-lg font-semibold">A verificação em duas etapas já está ativa</h1>
        <p className="mt-2 text-sm text-ad-muted">Para usar outro celular, vá em <Link href="/admin/seguranca" className="ui-link">Segurança</Link> e escolha “Trocar de celular”.</p>
      </Card>
    );
  }
  const svg = qrSvg(view.uri, { label: `QR code para cadastrar ${brand.the} no aplicativo autenticador` });
  const ate = view.expiresAt.toLocaleTimeString("pt-BR", { timeZone: "America/Sao_Paulo", hour: "2-digit", minute: "2-digit" });
  const continueHref = view.change ? "/admin/seguranca" : "/admin";
  return (
    <Card className="p-5 sm:p-6">
      <h1 className="text-lg font-semibold">{view.change ? "Trocar de celular" : "Ativar a verificação em duas etapas"}</h1>
      <p className="mt-1 text-sm text-ad-muted">
        {view.change ? "Cadastre o celular novo. Até você confirmar, o celular antigo continua valendo."
          : user.mustEnrollMfa ? "Obrigatória para quem faz ações críticas no painel (dinheiro, preço, orçamento, frete, acesso): além da senha, o painel vai pedir um código do seu celular. Leva 2 minutos e protege a loja mesmo se alguém descobrir a sua senha."
            : "Além da senha, o painel vai pedir um código do seu celular. Protege a sua conta mesmo se alguém descobrir a senha."}
      </p>
      <ol className="mt-5 grid gap-5 text-sm">
        <li><p className="font-medium">1. Instale um aplicativo autenticador no celular</p>
          <p className="mt-1 text-ad-muted">Google Authenticator ou Microsoft Authenticator (gratuitos, na loja de aplicativos do celular). Se já tem um, use o mesmo.</p></li>
        <li><p className="font-medium">2. No aplicativo, toque em “+” e escaneie este QR code</p>
          <div className="mt-3 w-48 max-w-full rounded-lg border border-ad-line bg-white p-2 sm:w-56" dangerouslySetInnerHTML={{ __html: svg }} />
          <details className="mt-3">
            <summary className="cursor-pointer font-medium underline-offset-2 hover:underline">Não consegue escanear? Digite a chave</summary>
            <p className="mt-2 text-ad-muted">No aplicativo, escolha “Inserir chave de configuração”. Conta: <b>{view.account}</b>. Chave:</p>
            <p className="mt-1 select-all break-all rounded-lg border border-ad-line bg-ad-base px-3 py-2 font-mono text-base tracking-wider" data-testid="chave-2fa">{view.formatted}</p>
            <p className="mt-1 text-xs text-ad-muted">Tipo: baseado em tempo. Não mostre esta chave a ninguém.</p>
          </details>
          <p className="mt-2 text-xs text-ad-muted">Este QR code vale até {ate}. Se passar da hora, recarregue a página para gerar outro.</p></li>
        <li><p className="font-medium">3. Digite o código de 6 dígitos que apareceu no aplicativo</p>
          <div className="mt-3"><EnrollConfirmForm action={confirmMfaAction} account={view.account} continueHref={continueHref} /></div></li>
      </ol>
      <div className="mt-5"><ImpactPanel action="access.mfa_enroll" compact /></div>
    </Card>
  );
}
