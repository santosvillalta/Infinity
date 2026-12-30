import { redirect } from "next/navigation";
import { currentCustomer, safeBack } from "@/lib/customer-session";
import { AuthShell } from "@/components/store/account/auth-shell";
import { LoginForm } from "@/components/store/account/auth-forms";
import { googleSignInAvailable } from "@/modules/customers/customer-oauth.service";
import { productForQuestion } from "@/modules/support/support.service";
import { storeContact } from "@/modules/settings/store-contact";
import { ItemThumb } from "@/components/store/account/item-thumb";
import { WhatsAppIcon } from "@/components/store/whatsapp-icon";
import { brand } from "@config/brand-text";

export const dynamic = "force-dynamic";
const PRODUCT_DOUBT_BACK = "/minha-conta/suporte/novo?produto=";
export const metadata = { title: "Minha conta — entrar", robots: { index: false } };

/** Entrar com e-mail e senha (24B.2) ou com o Google (chave desligada por padrão — LOGIN_GOOGLE.md). Comprar sem conta continua permitido. */
export default async function LoginPage({ searchParams }: { searchParams: Promise<{ voltar?: string; google?: string }> }) {
  const { voltar, google } = await searchParams;
  const back = safeBack(voltar);
  if (await currentCustomer()) redirect(back);
  // "Tire sua dúvida sobre este produto": quem não está na conta entra (ou cria a conta) e volta direto para a dúvida
  const doubt = back.startsWith(PRODUCT_DOUBT_BACK);
  // desenho §2.1 (D-1): o cartão do produto da dúvida e o WhatsApp como alternativa para quem não quer criar conta agora
  const [product, contact] = doubt ? await Promise.all([productForQuestion(back.slice(PRODUCT_DOUBT_BACK.length)), storeContact()]) : [null, null];
  const wa = product && contact?.whatsappUrl ? `${contact.whatsappUrl}?text=${encodeURIComponent(`Olá! Tenho uma dúvida sobre ${product.name} (código ${product.sku}).`)}` : null;
  return (<AuthShell title={doubt ? "Entre para tirar sua dúvida" : "Minha conta"}
    lead={doubt ? `A conversa fica guardada na sua conta, e você recebe um aviso por e-mail quando ${brand.the} responder. Depois de entrar ou criar a conta, você volta direto para a sua dúvida.`
      : "Acompanhe seus pedidos e facilite suas próximas compras."}>
    {product && <div className="mb-5 flex items-center gap-3.5 rounded-2xl border border-st-line bg-st-surface p-3" data-testid="produto-da-duvida">
      <ItemThumb thumb={product.thumb} size="md" />
      <div className="min-w-0"><p className="text-sm text-st-muted">Sua dúvida será sobre</p>
        <p className="font-semibold [overflow-wrap:anywhere]">{product.name}</p><p className="text-sm text-st-muted">Código {product.sku}</p></div>
    </div>}
    <LoginForm back={back} google={googleSignInAvailable()} googleError={google === "erro"} />
    {wa && <p className="mt-4 text-sm text-st-muted">Quer perguntar sem criar conta?{" "}
      <a href={wa} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-10 items-center gap-1.5 align-middle font-medium text-st-ink"><WhatsAppIcon className="h-4 w-4" /><span className="ui-link">Fale pelo WhatsApp</span></a></p>}
  </AuthShell>);
}
