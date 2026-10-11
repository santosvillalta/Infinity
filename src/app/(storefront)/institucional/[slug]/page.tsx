import Link from "next/link";
import { notFound } from "next/navigation";
import { getSetting } from "@/modules/settings/settings.service";
import { policyParagraphs } from "@/modules/store-settings/store-settings.service";
import { storeContact } from "@/modules/catalog/catalog.service";
import { absoluteUrl } from "@/modules/seo/seo.service";
import { fiscalNotice } from "@/lib/fiscal-notice";

/** Páginas institucionais: texto vem de settings. Enquanto for placeholder, dizemos que está em elaboração — nada é inventado (item 12). */
const PAGES: Record<string, { title: string; settingKey?: string }> = {
  sobre: { title: "Sobre a empresa" },
  contato: { title: "Contato" },
  privacidade: { title: "Política de privacidade", settingKey: "policies.privacy_html" },
  trocas: { title: "Trocas e devoluções", settingKey: "policies.returns_html" },
  envio: { title: "Política de envio", settingKey: "policies.shipping_html" },
  garantia: { title: "Garantia", settingKey: "policies.warranty_html" },
  termos: { title: "Termos de uso" },
};

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params; const page = PAGES[slug];
  if (!page) return { title: "Página não encontrada", robots: { index: false, follow: false } };
  return { title: page.title, alternates: { canonical: absoluteUrl(`/institucional/${slug}`) }, robots: { index: true, follow: true } };
}

export default async function InstitutionalPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params; const page = PAGES[slug]; if (!page) notFound();
  const [contact, content] = await Promise.all([storeContact(), page.settingKey ? getSetting<string>(page.settingKey, "") : Promise.resolve("")]);
  return (<article className="max-w-2xl">
    <h1 className="mb-4 text-2xl font-semibold">{page.title}</h1>
    {slug === "contato" ? (
      <div className="space-y-5 text-sm">
        {/* Etapa 26: orienta para o canal certo — o atendimento com histórico fica na conta; este contato continua separado */}
        <ul className="grid gap-3">
          <li className="rounded-xl border border-st-line p-4"><p className="font-medium">Já é cliente?</p>
            <p className="mt-1 text-st-muted">Entre na sua conta para abrir e acompanhar um atendimento sobre pedidos, entregas e devoluções — com histórico e aviso por e-mail.</p>
            <Link href="/minha-conta/suporte" className="mt-2 inline-flex min-h-11 items-center font-medium underline underline-offset-4">Ir para o atendimento da minha conta</Link></li>
          <li className="rounded-xl border border-st-line p-4"><p className="font-medium">Manutenção de painel?</p>
            <p className="mt-1 text-st-muted">Descreva os sintomas e envie fotos pelo fluxo de manutenção.</p>
            <Link href="/manutencao" className="mt-2 inline-flex min-h-11 items-center font-medium underline underline-offset-4">Solicitar avaliação</Link></li>
        </ul>
        <div className="space-y-2">
          <p className="font-medium">Assunto geral</p>
          <p>Fale com a {contact.name} sobre produtos, quantidades e orçamentos.</p>
          {contact.whatsappUrl ? <p><a href={contact.whatsappUrl} target="_blank" rel="noopener noreferrer" className="underline">WhatsApp</a></p> : <p className="opacity-70">Canal de WhatsApp em configuração.</p>}
          {contact.email ? <p>E-mail: <a href={`mailto:${contact.email}`} className="underline">{contact.email}</a></p> : <p className="opacity-70">E-mail de contato em configuração.</p>}
        </div>
        {/* nota fiscal SOB PEDIDO (MEI; @/lib/fiscal-notice): aqui os canais são os da própria página */}
        <div className="space-y-2" data-testid="aviso-nota-fiscal">
          <p className="font-medium">Nota fiscal</p>
          <p>Emitimos nota fiscal quando você solicitar: peça por um dos canais desta página, {fiscalNotice.tail}</p>
        </div>
      </div>
    ) : slug === "sobre" ? (
      <p className="text-sm">A {contact.name} trabalha com peças, componentes e manutenção de painéis de LED. Mais informações sobre a empresa serão publicadas em breve.</p>
    ) : policyParagraphs(content).length ? (
      // texto simples editado no painel: o React escapa tudo — sem HTML injetável (Etapa 23B)
      <div className="space-y-3 text-sm leading-relaxed">{policyParagraphs(content).map((par, i) => <p key={i} className="whitespace-pre-line">{par}</p>)}</div>
    ) : (
      <p className="text-sm opacity-70">Este conteúdo está em elaboração. Para dúvidas sobre {page.title.toLowerCase()}, fale conosco pelos canais de contato.</p>
    )}
  </article>);
}
