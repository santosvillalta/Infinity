import Link from "next/link";
import { revertInfo } from "@/modules/privacy/email-change.service";
import { Card } from "@/components/store/account/auth-forms";
import { PrivacyLinkForm } from "@/components/store/account/privacy-link-form";
import { ExpiredLinkNotice } from "@/components/store/account/expired-link-notice";
import { brand } from "@config/brand-text";

export const dynamic = "force-dynamic";
// o token do link não vai para outro site pelo Referer
export const metadata = { title: "Não fui eu", robots: { index: false }, referrer: "no-referrer" as const };

/** Link "Não fui eu" do e-mail ANTIGO depois de uma troca de e-mail (7 dias). Abrir não muda nada; só o botão desfaz. */
export default async function RevertEmailPage({ searchParams }: { searchParams: Promise<{ t?: string }> }) {
  const { t } = await searchParams;
  const token = typeof t === "string" ? t.slice(0, 100) : "";
  const info = await revertInfo(token);
  return (<div className="mx-auto max-w-md py-4 lg:py-8">
    <h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">Não foi você que trocou o e-mail?</h1>
    <div className="mt-6"><Card>
      {info.valid ? <>
        <PrivacyLinkForm kind="revert" token={token} label="Não fui eu: desfazer a troca">
          <p className="mb-3 text-sm text-st-muted">O e-mail da sua conta {brand.in} foi trocado. Se não foi você, desfaça aqui:</p>
          <ul className="mb-5 list-disc space-y-1 pl-5 text-sm text-st-muted">
            <li>a conta volta a usar este e-mail;</li>
            <li>todas as sessões abertas são encerradas;</li>
            <li>a senha é apagada — você cria uma nova em “Esqueci minha senha”;</li>
            <li>se alguém pediu a exclusão da conta, o pedido é cancelado — também quando não der para desfazer a troca sozinho.</li>
          </ul>
        </PrivacyLinkForm>
      </> : <ExpiredLinkNotice><p>Este link não vale mais (já foi usado ou passou do prazo de 7 dias). Se você não reconhece a troca, fale com o nosso <Link href="/institucional/contato" className="ui-link">atendimento</Link>.</p></ExpiredLinkNotice>}
    </Card></div>
  </div>);
}
