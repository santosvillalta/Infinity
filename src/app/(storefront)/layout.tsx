import Link from "next/link";
import { cookies, headers } from "next/headers";
import { navCategories, storeContact } from "@/modules/catalog/catalog.service";
import { optedOutByBrowser } from "@/modules/analytics/collect";
import { STATS_COOKIE, parseStatsChoice } from "@/modules/analytics/stats-choice";
import { StatsNotice } from "@/components/store/stats-notice";
import { getAdsTrackingConfig } from "@/modules/conversion-measurement/ads.service";
import { CONSENT_COOKIE, adsConsentState } from "@/modules/conversion-measurement/consent";
import { CookieConsentBanner } from "@/components/store/ads/cookie-consent";
import { GoogleAdsTag } from "@/components/store/ads/google-ads-tag";
import { currentCartView } from "@/components/store/partner/current-partner";
import { organizationJsonLd, websiteJsonLd } from "@/modules/seo/seo.service";
import { JsonLd } from "@/components/store/json-ld";
import { SiteHeader } from "@/components/store/site-header";
import { WhatsAppFab } from "@/components/store/whatsapp-fab";
import { BulkBuyNotice } from "@/components/store/bulk-buy-notice";
import { bulkWhatsappHref } from "@config/bulk-purchase";
import { BrandLogo } from "@/components/store/brand";
import { ContactPhone } from "@/components/store/contact-phone";
import { FocusAware } from "@/components/store/focus-aware";
import { currentCustomer } from "@/lib/customer-session";
import { pickupExpressPublic } from "@/modules/pickup-express";
import { PickupStrip } from "@/components/store/pickup-express/pickup-showcase";
import { currentPartner } from "@/modules/partners/partner.session";
import { PartnerWelcome } from "@/components/store/partner/partner-welcome";
import { footerGuideLabel } from "@/modules/guides/guides.public-repo";

/** Só rotas que existem. Os Trabalhos (portfólio) estão em Serviços › Projetos (`/trabalhos` — TRABALHOS_E_MANUTENCAO.md §12). */
const FOOTER_GROUPS = [
  { title: "Comprar", links: [{ href: "/c", label: "Produtos" }, { href: "/#categorias", label: "Categorias" }, { href: "/carrinho", label: "Carrinho" }] },
  { title: "Serviços", links: [{ href: "/manutencao", label: "Manutenção" }, { href: "/trabalhos", label: "Projetos" }, { href: "/orcamento", label: "Orçamento" }] },
  { title: "Cliente", links: [{ href: "/minha-conta", label: "Minha conta" }, { href: "/meus-pedidos", label: "Meus pedidos" }, { href: "/orcamento?acompanhar=1", label: "Acompanhar orçamento" }, { href: "/institucional/contato", label: "Atendimento" }] },
  { title: "Infinity", links: [{ href: "/institucional/sobre", label: "Sobre" }, { href: "/institucional/envio", label: "Envio" }, { href: "/institucional/garantia", label: "Garantia" }] },
  { title: "Políticas", links: [{ href: "/institucional/privacidade", label: "Privacidade" }, { href: "/institucional/trocas", label: "Trocas e devoluções" }, { href: "/institucional/termos", label: "Termos de uso" }] },
];

export default async function StoreLayout({ children }: { children: React.ReactNode }) {
  // Arq 51: o parceiro do link (cookie conferido) e o cliente da sessão — o carrinho daqui diz se um cupom digitado vale no lugar do desconto
  const [customer, partner, cart] = await Promise.all([currentCustomer(), currentPartner(), currentCartView()]);
  const [organization, contact, categories] = await Promise.all([organizationJsonLd(), storeContact(), navCategories()]);
  const pickupOn = await pickupExpressPublic().catch(() => false);   // configuração fora do ar não derruba a loja: a faixa só não aparece
  const guidesLabel = await footerGuideLabel();   // sem guia no ar (ou leitura com erro) o rodapé fica como sempre
  const account = customer ? { firstName: customer.name.trim().split(/\s+/)[0] || "Minha conta" } : null;   // só o primeiro nome vai ao cliente
  // LGPD parte 1 (R-08 §12, D-7): a faixa discreta de estatística só aparece na 1ª visita — sem escolha feita e sem Sec-GPC/DNT (que já recusam)
  // (lê pelo `cookies()`, não pelo cabeçalho: logo depois do envio SEM JavaScript, a resposta do próprio envio já enxerga a escolha nova)
  const [jar, reqHeaders] = [await cookies(), await headers()];
  // R-220 (medição dos anúncios do Google): DESLIGADA por padrão — sem o código de conversão no painel não há faixa, nem link, nem script.
  // Com ela ligada, o Google só carrega com o "Aceitar" (cookie próprio) e a faixa de cookies tem prioridade sobre a de estatística.
  const adsCfg = await getAdsTrackingConfig();
  const ads = adsCfg ? adsConsentState(jar.get(CONSENT_COOKIE)?.value, optedOutByBrowser(reqHeaders)) : null;
  const showConsentBanner = !!ads?.askUser;
  const showStatsNotice = !showConsentBanner && parseStatsChoice((await cookies()).get(STATS_COOKIE)?.value) === null && !optedOutByBrowser(await headers());
  const baseGroups = adsCfg ? FOOTER_GROUPS.map((g) => g.title === "Políticas" ? { ...g, links: [...g.links, { href: "/institucional/privacidade#cookies", label: "Preferências de cookies" }] } : g) : FOOTER_GROUPS;
  const footerGroups = guidesLabel ? baseGroups.map((g) => g.title === "Serviços" ? { ...g, links: [...g.links, { href: "/guias", label: guidesLabel }] } : g) : baseGroups;
  return (
    <div className="store flex min-h-screen flex-col">
      <JsonLd data={[organization, websiteJsonLd(contact.name)]} />
      {partner?.positions.topo && <PartnerWelcome name={partner.name} percent={partner.percent} overriddenBy={cart?.partner?.overriddenBy ?? null} dependsOnShipping={cart?.partner?.dependsOnShipping ?? false} storageKey={`parceiro-recolhido:${partner.slug}:${partner.expiresAt.getTime()}`}
        look={partner.look} />}
      {pickupOn && <PickupStrip />}
      <SiteHeader name={contact.name} cartCount={cart?.lines.length ?? 0 /* itens (linhas): não soma pacotes com unidades (24B.1) */} whatsappUrl={contact.whatsappUrl} categories={categories} account={account} />
      <main id="conteudo" tabIndex={-1} className="st-page flex-1 outline-none">{children}</main>
      <FocusAware focus={<footer className="mt-12 border-t border-st-line text-xs text-st-muted">
        {/* checkout: rodapé mínimo — políticas e atendimento continuam a um toque, sem o mapa do site inteiro */}
        <div className="mx-auto flex max-w-3xl flex-wrap items-center justify-center gap-x-5 gap-y-2 px-4 py-6">
          {[{ href: "/institucional/trocas", label: "Trocas e devoluções" }, { href: "/institucional/privacidade", label: "Privacidade" }, { href: "/institucional/envio", label: "Envio" }, { href: "/institucional/contato", label: "Atendimento" }]
            .map((l) => <Link key={l.href} href={l.href} target="_blank" rel="noopener" className="ui-link inline-flex min-h-10 items-center">{l.label}<span className="sr-only"> (abre em nova aba)</span></Link>)}
        </div>
      </footer>}>
      <footer className="mt-16 border-t border-st-line bg-st-surface text-sm st-footer">
        {/* compra em quantidade (06/12/2026): faixa no topo do rodapé, em todas as páginas com rodapé completo (o checkout tem o rodapé mínimo, sem ela) */}
        <BulkBuyNotice variant="strip" whatsappUrl={contact.whatsappUrl} />
        <div className="st-footer-main mx-auto grid max-w-7xl gap-10 px-4 py-12 md:px-6 lg:grid-cols-[1fr_3fr] lg:px-8">
          <div>
            <BrandLogo variant="compacta" className="h-10 w-auto" label={contact.name} />
            <p className="mt-3 max-w-xs text-st-muted">Peças e manutenção de painéis de LED</p>
            {/* transparência (Merchant, 18/11/2026): telefone por extenso e como link tel:, do número cadastrado no painel — além do botão do WhatsApp */}
            <ContactPhone display={contact.phoneDisplay} tel={contact.phoneTel} className="mt-3 text-st-muted" />
            {(contact.legalName || contact.cnpj || contact.address) && <address className="mt-4 not-italic text-xs leading-relaxed text-st-muted">
              {contact.legalName && <div>{contact.legalName}</div>}{contact.cnpj && <div>CNPJ {contact.cnpj}</div>}{contact.address && <div>{contact.address}</div>}</address>}
          </div>
          <nav aria-label="Rodapé" className="grid grid-cols-2 gap-x-6 gap-y-8 sm:grid-cols-3 md:grid-cols-5">
            {footerGroups.map((g) => (<div key={g.title}>
              <h2 className="mb-2 text-xs font-semibold uppercase tracking-[0.12em]">{g.title}</h2>
              <ul>{g.links.map((l) => <li key={l.label}><Link href={l.href} className="inline-flex min-h-10 items-center text-st-muted hover:text-st-ink"><span className="st-link py-0.5">{l.label}</span></Link></li>)}</ul>
            </div>))}
          </nav>
        </div>
        <div className="st-rgb-line opacity-60" aria-hidden />
      </footer>
      {showConsentBanner && <CookieConsentBanner />}
      {showStatsNotice && <StatsNotice />}
      </FocusAware>
      {contact.whatsappUrl && <WhatsAppFab href={contact.whatsappUrl} bulkHref={bulkWhatsappHref(contact.whatsappUrl)} />}
      {adsCfg && ads && <GoogleAdsTag conversionId={adsCfg.conversionId} consent={ads.consent} />}
    </div>
  );
}
