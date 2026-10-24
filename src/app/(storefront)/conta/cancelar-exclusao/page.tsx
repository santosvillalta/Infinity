import Link from "next/link";
import { deletionByToken } from "@/modules/privacy/privacy-account.service";
import { Card } from "@/components/store/account/auth-forms";
import { PrivacyLinkForm } from "@/components/store/account/privacy-link-form";
import { ExpiredLinkNotice } from "@/components/store/account/expired-link-notice";

export const dynamic = "force-dynamic";
// o token do link não vai para outro site pelo Referer
export const metadata = { title: "Cancelar a exclusão da conta", robots: { index: false }, referrer: "no-referrer" as const };

const fmt = (d: Date) => new Intl.DateTimeFormat("pt-BR", { dateStyle: "long", timeZone: "America/Sao_Paulo" }).format(d);

/** Link do e-mail "pedido de exclusão recebido" (D-4: funciona sem entrar). Abrir não muda nada; só o botão cancela. */
export default async function CancelDeletionPage({ searchParams }: { searchParams: Promise<{ t?: string }> }) {
  const { t } = await searchParams;
  const token = typeof t === "string" ? t.slice(0, 100) : "";
  const info = await deletionByToken(token);
  return (<div className="mx-auto max-w-md py-4 lg:py-8">
    <h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">Cancelar a exclusão da conta</h1>
    <div className="mt-6"><Card>
      {info.valid ? <>
        <PrivacyLinkForm kind="cancel" token={token} label="Cancelar a exclusão">
          <p className="mb-5 text-sm text-st-muted">A exclusão da sua conta está marcada para <strong className="text-st-ink">{fmt(info.executeAfter!)}</strong>. Se você mudou de ideia (ou não pediu), cancele aqui: nada será apagado e a conta continua como estava.</p>
        </PrivacyLinkForm>
      </> : <ExpiredLinkNotice><p>Este link não vale mais: a exclusão já foi cancelada ou concluída. Se precisar de ajuda, fale com o nosso <Link href="/institucional/contato" className="ui-link">atendimento</Link>.</p></ExpiredLinkNotice>}
    </Card></div>
  </div>);
}
