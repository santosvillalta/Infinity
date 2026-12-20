import Link from "next/link";
import { partnersConfig } from "@config/partners";
import { cookies, headers } from "next/headers";
import { notFound } from "next/navigation";
import { optedOutByBrowser } from "@/modules/analytics/collect";
import { STATS_COOKIE, parseStatsChoice } from "@/modules/analytics/stats-choice";
import { StatsChoicePanel } from "@/components/store/stats-choice-panel";
import { getAdsTrackingConfig } from "@/modules/conversion-measurement/ads.service";
import { CONSENT_COOKIE, adsConsentState } from "@/modules/conversion-measurement/consent";
import { CookieChoicePanel } from "@/components/store/ads/cookie-consent";
import { getSetting } from "@/modules/settings/settings.service";
import { policyParagraphs } from "@/modules/store-settings/store-settings.service";
import { storeContact } from "@/modules/catalog/catalog.service";
import { INSTITUTIONAL_PAGES, institutionalMetadata } from "@/modules/seo/seo.service";
import { fiscalNotice } from "@/lib/fiscal-notice";
import { WhatsAppIcon } from "@/components/store/whatsapp-icon";
import { ContactPhone } from "@/components/store/contact-phone";

/** Páginas institucionais: texto vem de settings. Enquanto for placeholder, dizemos que está em elaboração — nada é inventado (item 12). */
const PAGES = INSTITUTIONAL_PAGES;   // títulos, descrições e fonte do texto: um lugar só (seo.service), junto da regra de indexação
/** Lote L5: linha curta acima do título (só apresentação). */
const POLITICAS = new Set(["privacidade", "trocas", "envio", "garantia", "termos"]);

/** Sem texto real a página fica `noindex` e fora do sitemap (ver `institutionalIndexable`). */
export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }) {
  return institutionalMetadata((await params).slug);
}

/**
 * LGPD parte 1 (R-08 §12), só na página de privacidade: o canal para pedir os dados (e-mail de Empresa + assunto "Privacidade", D-2) e a
 * escolha de estatística (mostrar e mudar, D-7). O e-mail vem das configurações: acompanha qualquer troca; sem e-mail, diz "em configuração".
 */
async function privacyExtras(email: string | null) {
  const [h, jar] = [await headers(), await cookies()];
  // R-220: o quadro "Preferências de cookies" só existe com a medição de anúncios LIGADA (sem ela não há cookie de marketing)
  const ads = (await getAdsTrackingConfig()) ? adsConsentState(jar.get(CONSENT_COOKIE)?.value, optedOutByBrowser(h)) : null;
  return (<div className="mt-8 grid gap-4">
    <section className="rounded-xl border border-st-line p-4 text-sm" data-testid="canal-privacidade">
      <p className="font-medium">Pedidos sobre os seus dados</p>
      <p className="mt-1 text-st-muted">Para saber quais dados temos, corrigir, pedir uma cópia ou pedir a exclusão, escreva para o e-mail abaixo com o assunto “Privacidade”. É gratuito e respondemos em até 15 dias.</p>
      {email && !/[?&#]/.test(email)
        ? <p className="mt-2"><a href={`mailto:${email}?subject=Privacidade`} className="ui-link inline-flex min-h-11 items-center break-all">{email}</a></p>
        : <p className="mt-2 opacity-70">E-mail da loja em configuração.</p>}
    </section>
    {/* R-221 (Arq 51, docs/03-funcionalidades/LINK_PARCEIRO.md §3): o cookie do link de parceiro — necessário para o desconto, sem dado pessoal */}
    <section className="rounded-xl border border-st-line p-4 text-sm" data-testid="cookie-parceiro">
      <p className="font-medium">Link de parceiro (desconto automático)</p>
      <p className="mt-1 text-st-muted">Se você chegou à loja pelo link de um parceiro, guardamos neste aparelho um cookie (<code>{partnersConfig.cookieName}</code>) só com o apelido do parceiro e até quando o desconto vale (no máximo {partnersConfig.maxCookieDays} dias). Ele serve só para dar o desconto no carrinho: não guarda nome, e-mail, o que você vê nem o que compra, e não é usado para publicidade. Para tirar o desconto, apague os cookies deste site no navegador.</p>
      <p className="mt-2 text-st-muted">Se você fizer um pedido com esse desconto disponível, o pedido guarda que veio pelo link: o nome do parceiro e se o desconto dele foi usado. Quando o pedido é pago, um aviso com o número do pedido, a quantidade de itens e os valores vai para a loja ou para o e-mail que ela cadastrou para o parceiro, sem seu nome, endereço ou contato.</p>
    </section>
    <StatsChoicePanel choice={parseStatsChoice(jar.get(STATS_COOKIE)?.value)} browserOptOut={optedOutByBrowser(h)} />
    {ads && <CookieChoicePanel consent={ads.consent} explicit={ads.explicit} browserOptOut={optedOutByBrowser(h)} />}
  </div>);
}

export default async function InstitutionalPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params; const page = PAGES[slug]; if (!page) notFound();
  const [contact, content] = await Promise.all([storeContact(), page.settingKey ? getSetting<string>(page.settingKey, "") : Promise.resolve("")]);
  // Lote L5 (docs/03-funcionalidades/UIUX_L5_INSTITUCIONAIS_E_ERROS.md): trilha, título grande, conteúdo em cartão de leitura e o bloco
  // "Ficou com alguma dúvida?". Só o molde muda: os textos (inclusive o aviso "em elaboração") são os de antes.
  return (<article className="mx-auto w-full max-w-3xl py-4 sm:py-8">
    <header className="mb-6">
      <nav aria-label="Trilha de navegação" className="mb-4 text-sm text-st-muted">
        <ol className="flex flex-wrap items-center gap-1.5"><li><Link href="/" className="ui-link">Início</Link></li><li aria-hidden="true">›</li><li aria-current="page">{page.title}</li></ol>
      </nav>
      <p className="text-xs font-semibold uppercase tracking-[0.14em] text-st-muted">{POLITICAS.has(slug) ? "Políticas da loja" : "A Infinity"}</p>
      <h1 className="mt-2 text-3xl font-semibold tracking-tight sm:text-4xl">{page.title}</h1>
    </header>
    {slug === "contato" ? (
      <div className="grid gap-3 text-sm">
        {/* Etapa 26: orienta para o canal certo — o atendimento com histórico fica na conta; este contato continua separado */}
        <ul className="grid gap-3">
          <li className="rounded-xl border border-st-line bg-st-surface p-4"><p className="font-medium">Já é cliente?</p>
            <p className="mt-1 text-st-muted">Entre na sua conta para abrir e acompanhar um atendimento sobre pedidos, entregas e devoluções — com histórico e aviso por e-mail.</p>
            <Link href="/minha-conta/suporte" className="ui-link mt-2 inline-flex min-h-11 items-center">Ir para o atendimento da minha conta</Link></li>
          <li className="rounded-xl border border-st-line bg-st-surface p-4"><p className="font-medium">Manutenção de painel?</p>
            <p className="mt-1 text-st-muted">Descreva os sintomas e envie fotos pelo fluxo de manutenção.</p>
            <Link href="/manutencao" className="ui-link mt-2 inline-flex min-h-11 items-center">Solicitar avaliação</Link></li>
        </ul>
        <div className="space-y-2 rounded-xl border border-st-line bg-st-surface p-4">
          <p className="font-medium">Assunto geral</p>
          <p className="text-st-muted">Fale com a {contact.name} sobre produtos, quantidades e orçamentos.</p>
          {contact.whatsappUrl ? <p><a href={contact.whatsappUrl} target="_blank" rel="noopener noreferrer" className="st-btn st-btn-secondary min-h-11 text-sm"><WhatsAppIcon className="h-4 w-4" />Falar no WhatsApp</a></p> : <p className="opacity-70">Canal de WhatsApp em configuração.</p>}
          <ContactPhone display={contact.phoneDisplay} tel={contact.phoneTel} />
          {contact.email ? <p>E-mail: <a href={`mailto:${contact.email}`} className="ui-link">{contact.email}</a></p> : <p className="opacity-70">E-mail de contato em configuração.</p>}
        </div>
        {/* nota fiscal SOB PEDIDO (MEI; @/lib/fiscal-notice): aqui os canais são os da própria página */}
        <div className="space-y-2 rounded-xl border border-st-line bg-st-surface p-4" data-testid="aviso-nota-fiscal">
          <p className="font-medium">Nota fiscal</p>
          <p className="text-st-muted">Emitimos nota fiscal quando você solicitar: peça por um dos canais desta página, {fiscalNotice.tail}</p>
        </div>
      </div>
    ) : <div className="rounded-[1.25rem] border border-st-line bg-st-surface p-5 text-[0.95rem] leading-relaxed sm:p-8">{policyParagraphs(content).length ? (
      // texto simples editado no painel: o React escapa tudo — sem HTML injetável (Etapa 23B)
      <div className="space-y-3">{policyParagraphs(content).map((par, i) => <p key={i} className="whitespace-pre-line">{par}</p>)}</div>
    ) : slug === "sobre" ? (
      <p>A {contact.name} trabalha com peças, componentes e manutenção de painéis de LED. Mais informações sobre a empresa serão publicadas em breve.</p>
    ) : (
      <p className="text-st-muted">Este conteúdo está em elaboração. Para dúvidas sobre {page.title.toLowerCase()}, fale conosco pelos canais de contato.</p>
    )}</div>}
    {slug === "privacidade" && await privacyExtras(contact.email)}
    {slug !== "contato" && <aside className="mt-8 flex flex-col gap-4 rounded-[1.25rem] border border-st-line bg-st-soft p-5 sm:flex-row sm:items-center sm:justify-between sm:p-6">
      <div><p className="font-semibold">Ficou com alguma dúvida?</p><p className="mt-1 text-sm text-st-muted">Fale com a equipe {contact.name}.</p></div>
      <div className="flex flex-wrap gap-2">
        {contact.whatsappUrl && <a href={contact.whatsappUrl} target="_blank" rel="noopener noreferrer" className="st-btn st-btn-primary"><WhatsAppIcon className="h-4 w-4" />Falar no WhatsApp</a>}
        <Link href="/institucional/contato" className="st-btn st-btn-secondary">Outros contatos</Link>
      </div>
    </aside>}
  </article>);
}
