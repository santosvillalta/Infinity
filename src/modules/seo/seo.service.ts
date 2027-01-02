/**
 * SEO — Etapa 19 (+ SEO técnico, docs/03-funcionalidades/SEO.md).
 * Só lê dados públicos (catálogo público e o contato da loja em `settings/store-contact`): nada de custo, margem, estoque
 * numérico, taxas ou dados de cliente entra em title, description, Open Graph ou JSON-LD.
 * Campo ausente é OMITIDO — nunca preenchido com valor inventado.
 *
 * PORTA DE ABERTURA: `searchIndexingOpen()` é a única chave que libera os buscadores. Fechada (padrão), TODA página sai com
 * `noindex, nofollow` e o robots.txt bloqueia tudo — mesmo com domínio real. As páginas só pedem indexação por `robotsMeta(true)`;
 * o layout raiz é `noindex` por padrão, então página esquecida nunca vira indexável.
 */
import { env } from "@config/env";
import { storeBrandFiles, storeDefaults } from "@config/store";
import { brandVisualFiles } from "@config/brand-visual";
import { seoBusiness, type SeoBusiness } from "@config/seo-business";
import { categoryServiceText } from "@config/category-service";
import { kindText, PORTFOLIO_DEFAULT_KIND } from "@config/portfolio";
import { getSetting } from "@/modules/settings/settings.service";
import { storeContact } from "@/modules/settings/store-contact";
import { isRealText } from "@/lib/text";
import { SHARE_HEIGHT, SHARE_TYPE, SHARE_WIDTH, shareImageUrl } from "@/modules/photo-variants/share-image";
import { squareImageUrl } from "@/modules/photo-variants/square-image";
import type { MaintenancePlan } from "@config/maintenance-plans";
import { categoryBrandNames, publishedProductTitleSources, sitemapCategories, sitemapGuides, sitemapPortfolio, sitemapProducts, settingsUpdatedAt } from "./seo.public-repo";
import type { Metadata } from "next";

/** Rotas privadas/transacionais: nunca indexadas, nunca no sitemap. */
export const PRIVATE_PATHS = [
  "/admin", "/api", "/carrinho", "/checkout", "/pedido", "/meus-pedidos", "/buscar", "/orcamento",
  "/minha-conta", "/conta", "/entrar", "/criar-conta", "/esqueci-minha-senha", "/redefinir-senha", "/confirmar-email", "/dev",
] as const;

/** Domínio ainda é placeholder? (docs/01-negocio-e-dados/05-DADOS-PENDENTES.md A6) Sem domínio real não emitimos canonical absoluto errado. */
export function siteUrl() {
  const raw = env.NEXT_PUBLIC_SITE_URL.replace(/\/$/, "");
  return { base: raw, isPlaceholder: /localhost|127\.0\.0\.1/.test(raw) };
}

/** Loja aberta aos buscadores? Exige DOMÍNIO REAL em **https** e `SEARCH_INDEXING=on`. Qualquer outro caso = fechada. */
export function searchIndexingOpen() {
  const { base, isPlaceholder } = siteUrl();
  return !isPlaceholder && base.startsWith("https://") && env.SEARCH_INDEXING === "on";
}

/**
 * Meta `robots` de uma página. `index` = a página PODE ser indexada quando a loja abrir; com a loja fechada vira sempre
 * `noindex, nofollow`. `follow` só vale para página indexável (listagem filtrada: `index:false, follow:true` quando aberta).
 */
export function robotsMeta(index: boolean, follow = true): NonNullable<Metadata["robots"]> {
  if (!searchIndexingOpen()) return { index: false, follow: false };
  return { index, follow };
}

/** Caminho do site → URL absoluta. Quem já é absoluto (foto no S3/CDN) passa como está: nunca vira `https://dominio/https://…`. */
export function absoluteUrl(path: string) {
  if (/^https?:[/][/]/i.test(path)) return path;
  const { base } = siteUrl();
  return `${base}${path.startsWith("/") ? path : `/${path}`}`;
}

/**
 * Canonical do produto: o `canonicalUrl` do cadastro só vale se for https e do MESMO endereço (host) da loja. Qualquer outro
 * (outro domínio, http, lixo) cai no canonical padrão — um canonical apontando para fora tiraria a página do índice.
 */
export function productCanonical(p: { slug: string; canonicalUrl: string | null }) {
  const own = absoluteUrl(productPath(p.slug));
  if (!p.canonicalUrl) return own;
  try {
    const u = new URL(p.canonicalUrl);
    return u.protocol === "https:" && u.host === new URL(siteUrl().base).host ? p.canonicalUrl : own;
  } catch { return own; }
}

export const productPath = (slug: string) => `/p/${slug}`;
export const categoryPath = (slug: string) => `/c/${slug}`;

/** Texto curto e honesto: sem HTML, sem espaços repetidos, cortado no limite do buscador. */
export function clamp(text: string | null | undefined, max: number) {
  const t = (text ?? "").replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim();
  if (!t) return null;
  return t.length <= max ? t : `${t.slice(0, max - 1).trimEnd()}…`;
}

// ------------------------------------------------------------------ metadata
/** Imagem de compartilhamento PADRÃO (1200×630, logo oficial sobre o fundo da marca): usada quando a página não tem foto própria. */
/** Logo quadrado (512×512, zona segura) da Organization no JSON-LD quando o painel não define `seo.logo_url`. */
export const DEFAULT_LOGO_PATH: string = brandVisualFiles.organizationLogo;
export const DEFAULT_OG_IMAGE = { url: `/${storeBrandFiles.shareDefault}`, alt: storeDefaults.name } as const;

type PageMetaInput = {
  /** título da página (o layout raiz acrescenta " | Nome da loja"); `absolute` ignora o modelo */
  title: string; absoluteTitle?: boolean; description?: string | null; path: string;
  /** PODE ser indexada quando a loja abrir. OBRIGATÓRIO de propósito: não há padrão que indexe sem querer. */
  index: boolean; follow?: boolean;
  /** emite o canonical (padrão sim). Página privada/transacional passa `false`. */
  canonical?: boolean;
  images?: { url: string; alt?: string }[];
};

/** Metadata completa de uma página pública: título, descrição, canonical, Open Graph e Twitter. Campo ausente é omitido. */
export async function pageMetadata(i: PageMetaInput): Promise<Metadata> {
  const { name: storeName } = await storeContact();
  const url = absoluteUrl(i.path);
  const description = clamp(i.description, 160);
  const ogTitle = i.absoluteTitle ? i.title : `${i.title} | ${storeName}`;
  const images = (i.images?.length ? i.images : [DEFAULT_OG_IMAGE]).map((m) => ({ url: absoluteUrl(m.url), ...(m.alt ? { alt: m.alt } : {}) }));
  return {
    title: i.absoluteTitle ? { absolute: i.title } : i.title,
    ...(description ? { description } : {}),
    ...(i.canonical !== false ? { alternates: { canonical: url } } : {}),
    openGraph: { type: "website", url, title: ogTitle, siteName: storeName, locale: "pt_BR", ...(description ? { description } : {}), images },
    twitter: { card: "summary_large_image", title: ogTitle, ...(description ? { description } : {}), images: images.map((m) => m.url) },
    robots: robotsMeta(i.index, i.follow ?? true),
  };
}

export type PublicProductForSeo = {
  name: string; slug: string; sku: string; seoTitle: string | null; seoDescription: string | null; seoKeywords: string | null;
  canonicalUrl: string | null; shortDescription: string | null; descriptionHtml: string | null; updatedAt: Date;
  brand: { name: string } | null;
  category: { name: string; slug: string; parent: { name: string; slug: string } | null } | null;
  images: { url: string; alt: string | null; isPrimary: boolean }[];
  offers: { id: string; label: string; packQty: number; minQty: number }[];
};

/** O Google corta o título perto de 60 caracteres (limite em pixels, ~580 px). */
export const TITLE_MAX = 60;
/** Descrição abaixo disto ganha a frase da loja (o Google mostra até ~155 caracteres); acima, fica como o dono escreveu. */
const DESCRIPTION_SHORT = 110;
/** Com a frase da loja, o total fica em até 155 caracteres (no celular o Google mostra menos que no computador). */
const DESCRIPTION_WITH_TAIL_MAX = 155;
/** Sobra no fim do corte que não pode ficar: pontuação solta, "+", e ligações que deixam a frase pela metade ("... de", "... com"). */
const TITLE_TAIL = /(?:[\s+\-–—,;:/&(]+|\s(?:de|do|da|dos|das|e|com|para|em|no|na|ou)$)$/i;

/** Palavras genéricas: saem primeiro quando o nome não cabe (o modelo, a marca e o diferencial ficam). */
const TITLE_FILLER = new Set(["de", "do", "da", "dos", "das", "para", "com", "e", "em", "no", "na", "ou", "reposição", "reposicao", "painel", "módulo", "modulo"]);
/** Diferenciais de ambiente/tipo: valem como o modelo (indoor × outdoor muda o produto). */
const TITLE_DISTINCT = /indoor|outdoor|rgb|smd|pcb/i;

/** Valor de uma palavra do nome para o título: maior = fica. 3 = primeira palavra, marca ou algo com número (modelo, pitch, quantidade). */
function titleWeight(token: string, index: number, keep: ReadonlySet<string>) {
  const word = token.toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");
  if (index === 0 || keep.has(word) || /\d/.test(token)) return 3;
  if (TITLE_DISTINCT.test(token)) return 2;
  if (token === "+") return 1.5;
  if (word === "led") return 1.2;   // a palavra do negócio: sai só depois das palavras comuns
  if (/^[-–—]+$/.test(token)) return 0.2;
  return TITLE_FILLER.has(word) ? 0 : 1;
}

function trimTitleTail(text: string) {
  let out = text;
  for (;;) {
    const open = out.lastIndexOf("(");
    if (open !== -1 && out.indexOf(")", open) === -1) out = out.slice(0, open);
    const next = out.replace(TITLE_TAIL, "");
    if (next === out) return out.trimEnd();
    out = next;
  }
}

/** Corte simples: palavra inteira até `max`, sem reticências; sem espaço para cortar (um código enorme) corta em `max`. */
function cutTitle(text: string, max: number) {
  if (text.length <= max) return text;
  const head = text.slice(0, max + 1);
  const space = head.lastIndexOf(" ");
  return trimTitleTail(space >= max / 2 ? head.slice(0, space) : text.slice(0, max));
}

/**
 * Encurta o NOME do produto para o título da página (title), sem inventar palavra (o nome inteiro continua no título principal (h1) e no JSON-LD):
 * 1. cabendo em `max`, fica como está;
 * 2. senão corta o fim em palavra inteira (sem reticências — o Google põe as dele) quando o que sai é só enfeite;
 * 3. se o fim cortado tem modelo, número, marca ou ambiente ("1921 Outdoor", "12 Hub75e"), tira em vez disso as palavras
 *    de menor valor (genéricas e depois comuns, da direita para a esquerda), mantendo a ordem do nome.
 * `keep` = palavras da marca, que não podem sair.
 */
export function fitTitle(name: string, max = TITLE_MAX, keep: readonly string[] = []) {
  const text = name.replace(/\s+/g, " ").trim();
  if (text.length <= max) return text;
  const cut = cutTitle(text, max);
  const tokens = text.split(" ");
  const protect = new Set(keep.flatMap((k) => k.toLowerCase().split(/\s+/)).map((w) => w.replace(/[^\p{L}\p{N}]/gu, "")).filter(Boolean));
  const lost = tokens.slice(cut.split(" ").length);
  if (cut.length >= max / 2 && !lost.some((t, i) => titleWeight(t, cut.split(" ").length + i, protect) >= 2)) return cut;
  const kept = tokens.map((t, i) => ({ t, i, w: titleWeight(t, i, protect) }));
  const size = () => kept.reduce((n, k) => n + k.t.length, 0) + kept.length - 1;
  while (size() > max) {
    let worst = -1;
    for (let j = kept.length - 1; j >= 1; j--) if (kept[j].w < 3 && (worst === -1 || kept[j].w < kept[worst].w)) worst = j;
    if (worst === -1) return cut;   // só sobrou o que não pode sair: volta ao corte simples
    kept.splice(worst, 1);
  }
  return trimTitleTail(kept.map((k) => k.t).join(" "));
}

/** Palavras da marca (não podem sair do título). */
const brandWords = (p: { brand: { name: string } | null }) => (p.brand ? [p.brand.name] : []);

/**
 * `<title>` da página de produto. Título escrito no painel (`seoTitle`) é do dono: nunca é cortado. Sem ele, o nome é encurtado
 * (`fitTitle`) e, se o resultado for IGUAL ao de outro produto publicado, ganha o SKU entre parênteses (único no cadastro): dois produtos
 * nunca saem com o mesmo título. Cabendo com " | Nome da loja" em 60 caracteres, o layout acrescenta o sufixo; senão o título vai sozinho.
 * O nome do sufixo é o MESMO do modelo de título do layout (`storeDefaults.name`).
 */
async function productTitle(p: PublicProductForSeo & { sku: string }) {
  const owner = p.seoTitle?.trim();
  const keep = brandWords(p);
  let base = owner || fitTitle(p.name, TITLE_MAX, keep);
  if (!owner && base !== p.name.replace(/\s+/g, " ").trim()) {
    const taken = new Set((await publishedProductTitleSources()).filter((o) => o.slug !== p.slug)
      .map((o) => (o.seoTitle?.trim() || fitTitle(o.name, TITLE_MAX, o.brand ? [o.brand.name] : [])).toLowerCase()));
    if (taken.has(base.toLowerCase()) && p.sku.length <= 30) base = `${fitTitle(p.name, TITLE_MAX - p.sku.length - 3, keep)} (${p.sku})`;
  }
  const fits = base.length + 3 + storeDefaults.name.length <= TITLE_MAX;
  return { text: base, meta: fits ? base : { absolute: base } };
}

/**
 * Descrição do produto: a do cadastro; sem ela, uma frase montada SÓ com fatos estáveis do cadastro (nome, marca, categoria).
 * Preço NÃO entra: o Google guarda o trecho por semanas e um preço velho publicado obriga a loja (CDC art. 30); o preço
 * vai só no `Offer` do JSON-LD. A descrição CURTA vinda do cadastro (não a de SEO) ganha no fim a frase fixa da loja, se couber
 * em 155 caracteres (com ponto final, se faltar) — o texto do dono nunca é cortado para isso.
 */
function productDescription(p: PublicProductForSeo, storeName: string) {
  const own = clamp(p.seoDescription ?? p.shortDescription ?? p.descriptionHtml, 160);
  if (own) {
    if (p.seoDescription || own.length >= DESCRIPTION_SHORT) return own;
    const tail = `${storeName}: peças e manutenção para painéis de LED.`;
    const sentence = /[.!?…]$/.test(own) ? own : `${own}.`;   // o texto do dono pode vir sem ponto final
    return sentence.length + 1 + tail.length <= DESCRIPTION_WITH_TAIL_MAX ? `${sentence} ${tail}` : own;
  }
  const parts = [p.brand ? `${p.name}, marca ${p.brand.name}` : p.name];
  if (p.category) parts.push(`categoria ${p.category.name}`);
  return clamp(`${parts.join(" · ")}. Peças para painéis de LED na ${storeName}.`, 160);
}

/** Metadata da página de produto. */
export async function productMetadata(p: PublicProductForSeo): Promise<Metadata> {
  const { name: storeName } = await storeContact();
  const { text: title, meta } = await productTitle(p);
  const description = productDescription(p, storeName);
  const canonical = productCanonical(p);
  const image = p.images.find((i) => i.isPrimary) ?? p.images[0] ?? null;
  // Prévia do WhatsApp/Facebook/Telegram/X (Arq 50): foto principal em JPEG leve 1200×630 (≤ 300 KB; o original de ~2 MB é ignorado pelos robôs). Foto fora do armazenamento local = o original, como antes.
  const share = image ? shareImageUrl(image.url) : undefined;
  const images = [image
    ? { url: absoluteUrl(share ?? image.url), alt: image.alt ?? p.name, ...(share ? { width: SHARE_WIDTH, height: SHARE_HEIGHT, type: SHARE_TYPE } : {}) }
    : { url: absoluteUrl(DEFAULT_OG_IMAGE.url), alt: DEFAULT_OG_IMAGE.alt }];
  return {
    title: meta,
    ...(description ? { description } : {}),
    ...(p.seoKeywords ? { keywords: p.seoKeywords } : {}),
    alternates: { canonical },
    openGraph: { type: "website", url: canonical, title, siteName: storeName, locale: "pt_BR", ...(description ? { description } : {}), images },
    twitter: { card: "summary_large_image", title, ...(description ? { description } : {}), images: images.map((i) => i.url) },
    robots: robotsMeta(true),
  };
}

/**
 * Categoria sem texto do dono: a frase cita as MARCAS reais dos produtos publicados nela (até 3, em ordem alfabética; marca
 * placeholder fica fora). Sem marca nenhuma, a frase de antes. Sem preço, sem quantidade, sem adjetivo.
 */
async function categoryFallbackDescription(c: { name: string; slug: string }, storeName: string) {
  const brands = (await categoryBrandNames(c.slug)).filter((b) => isRealText(b)).slice(0, 3);
  return clamp(brands.length
    ? `${c.name} para painéis de LED (${brands.join(", ")}): veja modelos e disponibilidade na ${storeName}.`
    : `${c.name}: produtos para painéis de LED na ${storeName}.`, 160);
}

export async function categoryMetadata(c: { name: string; slug: string; description: string | null; seoTitle: string | null; seoDescription: string | null }): Promise<Metadata> {
  const { name: storeName } = await storeContact();
  const title = c.seoTitle ?? c.name;
  // categoria de manutenção sem texto no banco: o padrão de `config/category-service.ts` (o banco sempre vence)
  const description = clamp(c.seoDescription ?? c.description, 160) ?? categoryServiceText(c.slug)?.description ?? (await categoryFallbackDescription(c, storeName));
  const canonical = absoluteUrl(categoryPath(c.slug));
  return {
    title, ...(description ? { description } : {}),
    alternates: { canonical },
    openGraph: { type: "website", url: canonical, title, siteName: storeName, locale: "pt_BR", ...(description ? { description } : {}), images: [{ url: absoluteUrl(DEFAULT_OG_IMAGE.url), alt: DEFAULT_OG_IMAGE.alt }] },
    twitter: { card: "summary_large_image", title, ...(description ? { description } : {}), images: [absoluteUrl(DEFAULT_OG_IMAGE.url)] },
    robots: robotsMeta(true),
  };
}

/** Páginas com filtro/paginação: canônica aponta para a versão limpa e as variações não são indexadas. */
export function filteredListingMetadata(basePath: string, hasFilters: boolean): Metadata {
  return { alternates: { canonical: absoluteUrl(basePath) }, robots: robotsMeta(!hasFilters) };
}

/**
 * Título e descrição de um TRABALHO para o Google (SEO.md §15). Conserto e manutenção levam o nome do serviço, que é o que as pessoas
 * buscam; instalação e outros tipos continuam "antes e depois" (não são conserto). Só texto que o dono escreveu no trabalho. Teto de
 * `TITLE_MAX` (r240): sem caber, o complemento encurta e depois sai; o nome nunca é cortado no meio de uma palavra.
 */
export function portfolioCaseSeo(c: { panelType: string; problem: string; solution: string; kind: { code: string; name: string; maintenance: boolean } }) {
  const name = c.panelType.replace(/\s+/g, " ").trim();
  const short = !c.kind.maintenance ? null : c.kind.code === PORTFOLIO_DEFAULT_KIND ? "reparo" : "manutenção";
  const suffixes = short ? [`${short} de painel de LED`, short] : ["antes e depois"];
  const title = suffixes.map((s) => `${name} — ${s}`).find((t) => t.length <= TITLE_MAX) ?? cutTitle(name, TITLE_MAX);
  const t = kindText(c.kind);
  const description = short
    ? `${suffixes[0].charAt(0).toUpperCase()}${suffixes[0].slice(1)}: ${c.problem} ${c.solution}`
    : `${c.kind.name}. ${t.problemShort}: ${c.problem} ${t.solutionShort}: ${c.solution}`;
  return { title, absoluteTitle: title.length + 3 + storeDefaults.name.length > TITLE_MAX, description };
}

// ------------------------------------------------------------------ páginas institucionais
/**
 * Páginas institucionais. `settingKey` = onde o texto é editado no painel. Página SEM texto real (placeholder) mostra "em
 * elaboração" ao cliente: fica `noindex` e fora do sitemap até o texto existir. `always` = conteúdo próprio da página.
 * `sobre` e `termos` são editados em Painel → Políticas (`policies.about_html`, `policies.terms_html`): só entram quando tiverem texto real.
 */
export const INSTITUTIONAL_PAGES: Record<string, { title: string; description: string; settingKey?: string; always?: boolean }> = {
  sobre: { title: "Sobre a empresa", description: "Quem é a empresa por trás da loja, o que ela faz com painéis de LED e como falar com a equipe.", settingKey: "policies.about_html" },
  contato: { title: "Contato", description: "Como falar com a equipe: atendimento ao cliente, manutenção de painéis de LED e orçamentos de produtos.", always: true },
  privacidade: { title: "Política de privacidade", description: "Como a loja trata os seus dados pessoais e como você pede acesso, correção ou exclusão.", settingKey: "policies.privacy_html" },
  trocas: { title: "Trocas e devoluções", description: "Regras para trocar ou devolver um produto comprado na loja.", settingKey: "policies.returns_html" },
  envio: { title: "Política de envio", description: "Como a loja envia os pedidos, prazos e cuidados com a entrega.", settingKey: "policies.shipping_html" },
  garantia: { title: "Garantia", description: "Garantia dos produtos e dos serviços da loja.", settingKey: "policies.warranty_html" },
  termos: { title: "Termos de uso", description: "Condições de uso da loja virtual.", settingKey: "policies.terms_html" },
};

/** Texto real já cadastrado? (placeholder `[CONFIGURAR_…]` e vazio não contam). */
export async function institutionalIndexable(slug: string): Promise<boolean> {
  const page = INSTITUTIONAL_PAGES[slug];
  if (!page) return false;
  if (page.always) return true;
  if (!page.settingKey) return false;
  return isRealText(await getSetting<string>(page.settingKey, ""));
}

export async function institutionalMetadata(slug: string): Promise<Metadata> {
  const page = INSTITUTIONAL_PAGES[slug];
  if (!page) return { title: "Página não encontrada", robots: { index: false, follow: false } };
  return pageMetadata({ title: page.title, description: page.description, path: `/institucional/${slug}`, index: await institutionalIndexable(slug) });
}

// ------------------------------------------------------------------ JSON-LD
type Json = Record<string, unknown>;
/** Remove chaves nulas/vazias: campo sem dado simplesmente não aparece no schema. */
function compact(obj: Json): Json {
  return Object.fromEntries(Object.entries(obj).filter(([, v]) => v !== null && v !== undefined && !(Array.isArray(v) && v.length === 0) && v !== ""));
}

export type OfferSeo = { priceCents: number; availability: "in_stock" | "low_stock" | "out_of_stock" | "backorder" | "quote_only" };

const AVAILABILITY: Record<OfferSeo["availability"], string | null> = {
  in_stock: "https://schema.org/InStock",
  low_stock: "https://schema.org/LimitedAvailability",
  out_of_stock: "https://schema.org/OutOfStock",
  backorder: "https://schema.org/BackOrder",
  quote_only: null, // sem preço público: não declaramos disponibilidade
};

/**
 * Schema Product. `offers` só existe quando há preço público real; disponibilidade em faixa,
 * nunca quantidade. Sem avaliações (não temos), sem GTIN inventado, sem marca inventada.
 */
/** Avaliações REAIS para o Google (PR 3, desenho §7): média e total iguais aos da página; sem avaliação = `null` (nada é emitido). */
export type ReviewsSeo = { average: number; count: number; textCount?: number; reviews: { rating: number; body: string; author: string; date: Date }[] } | null;

export function productJsonLd(p: PublicProductForSeo, offer: OfferSeo | null, gtin: string | null, reviews: ReviewsSeo = null): Json {
  // Foto quadrada para o Google (Arq 43): a da foto PRINCIPAL vai em primeiro; as originais seguem na ordem de sempre. Sem quadrada (CDN/S3, interruptor desligado): só as originais, como antes.
  const main = p.images.find((i) => i.isPrimary) ?? p.images[0];
  const square = main ? squareImageUrl(main.url) : undefined;
  const image = [...(square ? [absoluteUrl(square)] : []), ...p.images.map((i) => absoluteUrl(i.url))];
  const url = productCanonical(p);
  const availability = offer ? AVAILABILITY[offer.availability] : null;
  return compact({
    "@context": "https://schema.org", "@type": "Product",
    name: p.name, sku: p.sku,
    ...(gtin ? { gtin } : {}),
    description: clamp(p.seoDescription ?? p.shortDescription ?? p.descriptionHtml, 300),
    image, url,
    ...(p.brand ? { brand: { "@type": "Brand", name: p.brand.name } } : {}),
    ...(p.category ? { category: p.category.name } : {}),
    ...(offer && offer.availability !== "quote_only"
      ? { offers: compact({ "@type": "Offer", url, priceCurrency: "BRL", price: (offer.priceCents / 100).toFixed(2), ...(availability ? { availability } : {}), itemCondition: "https://schema.org/NewCondition" }) }
      : {}),
    ...(reviews && reviews.count > 0 ? {
      aggregateRating: { "@type": "AggregateRating", ratingValue: reviews.average.toFixed(1), ratingCount: reviews.count,
        // B-4 da revisão do #176: reviewCount = avaliações com texto visível; sem nenhuma, o campo some (nunca 0)
        ...((reviews.textCount ?? reviews.count) > 0 ? { reviewCount: reviews.textCount ?? reviews.count } : {}), bestRating: 5, worstRating: 1 },
      ...(reviews.reviews.length ? { review: reviews.reviews.map((r) => ({ "@type": "Review", reviewRating: { "@type": "Rating", ratingValue: r.rating, bestRating: 5, worstRating: 1 },
        author: { "@type": "Person", name: r.author }, datePublished: r.date.toISOString().slice(0, 10), reviewBody: clamp(r.body, 500) })) } : {}),
    } : {}),
  });
}

export function breadcrumbJsonLd(items: { name: string; path: string }[]): Json {
  return { "@context": "https://schema.org", "@type": "BreadcrumbList",
    itemListElement: items.map((i, n) => ({ "@type": "ListItem", position: n + 1, name: i.name, item: absoluteUrl(i.path) })) };
}

/**
 * Dados da empresa para o schema. Cada campo vazio/placeholder fica `null` e SOME do JSON-LD.
 * Ganchos (configurações opcionais; sem tela no painel ainda — ver SEO.md): `seo.locality` (cidade), `seo.region` (UF),
 * `seo.postal_code`, `seo.areas_served` (cidades atendidas, uma por linha ou separadas por vírgula), `seo.same_as` (links
 * oficiais https, um por linha) e `seo.logo_url`.
 */
export type OrganizationData = {
  name: string; legalName: string | null; cnpj: string | null; address: string | null; email: string | null; whatsappDigits: string | null;
  locality: string | null; region: string | null; postalCode: string | null; areasServed: string[]; sameAs: string[]; logoUrl: string | null;
};

/** Uma entrada por linha (ou `;`). Vírgula NÃO separa: "Campinas, SP" é uma cidade com estado, não duas regiões. Sem repetidos. */
const lines = (v: string) => [...new Set(v.split(/[\n;]+/).map((x) => x.trim()).filter(Boolean))];

/** WhatsApp salvo como o dono digita ("11 91234-5678", sem o país): mesma regra do link `wa.me` em `store-contact`. */
const e164Br = (digits: string) => (digits.length <= 11 ? `55${digits}` : digits);

/** Logo: caminho do próprio site ("/logo.png") ou link https. Qualquer outra coisa (http, javascript:, texto) não sai. */
function logoUrl(v: string | null) {
  if (!v) return null;
  if (v.startsWith("/") && !v.startsWith("//")) return absoluteUrl(v);
  try { return new URL(v).protocol === "https:" ? v : null; } catch { return null; }
}
/**
 * Só link https de verdade entra em `sameAs` (nada de javascript:, http ou texto solto). Link com usuário/senha é recusado e o que sobra é
 * `origem + caminho`: parâmetro de rastreio (`?utm_`, `?cplk=`) e fragmento (`#`) nunca vão ao Google.
 */
function httpsLinks(v: string) {
  return [...new Set(lines(v).flatMap((u) => {
    try {
      const x = new URL(u);
      if (x.protocol !== "https:" || !x.hostname || x.username || x.password) return [];
      return [`${x.origin}${x.pathname === "/" ? "" : x.pathname}`];
    } catch { return []; }
  }))];
}

/** Identificador da empresa no dado estruturado: o `Organization` do rodapé e o `provider` do `Service` da manutenção são a MESMA entidade. */
export const organizationId = () => absoluteUrl("/#organization");

export function organizationFromData(d: OrganizationData): Json {
  const address = d.address || d.locality || d.region || d.postalCode
    ? compact({ "@type": "PostalAddress", streetAddress: d.address, addressLocality: d.locality, addressRegion: d.region, postalCode: d.postalCode, addressCountry: "BR" })
    : null;
  // "LocalBusiness" só com endereço físico E cidade informados; sem isso é uma Organization (loja virtual) — nada inventado
  const local = !!(d.address && d.locality);
  return compact({
    "@context": "https://schema.org", "@type": local ? "LocalBusiness" : "Organization", "@id": organizationId(),
    name: d.name, url: absoluteUrl("/"),
    legalName: d.legalName, taxID: d.cnpj, address, email: d.email,
    telephone: d.whatsappDigits ? `+${e164Br(d.whatsappDigits)}` : null,
    logo: logoUrl(d.logoUrl) ?? absoluteUrl(DEFAULT_LOGO_PATH),   // `seo.logo_url` (painel) sobrescreve; vazia/inválida cai no ícone quadrado da marca
    areaServed: d.areasServed, sameAs: d.sameAs,
  });
}

/**
 * Organization/LocalBusiness: razão social, CNPJ e contato vêm de settings; cidade/UF, onde atende e links oficiais vêm de `seo.*` em settings
 * quando reais, senão de `config/seo-business.ts` (revisado em PR). Rua e CEP só vão ao Google se `publishStreetAddress` for true na config (hoje true, por decisão
 * do dono em 01/11/2026; `false` tira os dois). O padrão do PARÂMETRO é a config real.
 */
/** Cidade da empresa: `seo.locality` do painel quando real, senão a config. Fonte ÚNICA do `Organization` e do `Service` (r240). */
export async function businessLocality(biz: SeoBusiness = seoBusiness): Promise<string | null> {
  const value = await getSetting<string>("seo.locality", "");
  return isRealText(value) ? value.trim() : biz.locality;
}

export async function organizationJsonLd(biz: SeoBusiness = seoBusiness): Promise<Json> {
  const contact = await storeContact();
  const [region, postalCode, areas, sameAs, logo] = await Promise.all(
    ["seo.region", "seo.postal_code", "seo.areas_served", "seo.same_as", "seo.logo_url"].map((k) => getSetting<string>(k, "")));
  const real = (v: unknown) => (isRealText(v) ? v.trim() : null);
  return organizationFromData({
    name: contact.name, legalName: contact.legalName, cnpj: contact.cnpj, address: biz.publishStreetAddress ? contact.address : null, email: contact.email, whatsappDigits: contact.whatsappDigits,
    locality: await businessLocality(biz), region: real(region) ?? biz.region, postalCode: biz.publishStreetAddress ? real(postalCode) : null,
    areasServed: isRealText(areas) ? lines(areas) : [...biz.areasServed],
    sameAs: isRealText(sameAs) ? httpsLinks(sameAs) : httpsLinks(biz.sameAs.join("\n")),
    logoUrl: real(logo),
  });
}

/**
 * Página /manutencao (docs/03-funcionalidades/TRABALHOS_E_MANUTENCAO.md §5.6): `Service` com quem presta, a cidade da base
 * (`businessLocality()`, a mesma do Organization; SEO.md §15) e o Brasil (todas as cidades, conforme a agenda — D-2b), o reparo avulso e os pacotes ATIVOS da
 * preventiva (os que o dono salvou no painel, §11). SEM preço (sob consulta) e só com o que o dono confirmou.
 */
export function maintenanceServiceJsonLd(storeName: string, plans: readonly MaintenancePlan[], locality: string | null = seoBusiness.locality): Json {
  const offer = (name: string, description: string) => ({ "@type": "Offer", itemOffered: { "@type": "Service", name, description } });
  return {
    "@context": "https://schema.org", "@type": "Service", serviceType: "Manutenção de painéis de LED", name: "Manutenção de painéis de LED",
    url: absoluteUrl("/manutencao"), provider: { "@type": "Organization", "@id": organizationId(), name: storeName, url: absoluteUrl("/") },
    areaServed: [...(locality ? [{ "@type": "City", name: locality }] : []), { "@type": "Country", name: "Brasil" }],
    description: "Conserto e manutenção de painéis e telões de LED, com assistência técnica para qualquer negócio. Conserto no local só na cidade de São Paulo; nas outras cidades o painel é enviado ou buscado, conforme a disponibilidade da agenda. Diagnóstico em poucas horas depois que o painel chega, com relatório técnico assinado.",
    hasOfferCatalog: { "@type": "OfferCatalog", name: "Manutenção de painéis de LED", itemListElement: [
      offer("Reparo avulso", "Diagnóstico em poucas horas depois que o painel chega, relatório técnico assinado e reparo com garantia conforme a lei."),
      ...plans.map((p) => offer(`Manutenção preventiva — ${p.name}`, `${[p.frequency, ...p.items].join("; ")}. ${p.audience}`)),
    ] },
  };
}

/** FAQPage montado da MESMA lista que desenha as perguntas (`config/maintenance-page.ts`). Texto puro, sem HTML. */
export function faqJsonLd(items: readonly { q: string; a: string }[]): Json {
  return { "@context": "https://schema.org", "@type": "FAQPage",
    mainEntity: items.map((f) => ({ "@type": "Question", name: f.q, acceptedAnswer: { "@type": "Answer", text: f.a } })) };
}

/** WebSite (nome e idioma). Sem SearchAction: o Google aposentou a caixa de busca nos resultados e `/buscar` é noindex/bloqueada. */
export function websiteJsonLd(storeName: string): Json {
  return compact({
    "@context": "https://schema.org", "@type": "WebSite", name: storeName, url: absoluteUrl("/"), inLanguage: "pt-BR",
  });
}

// ------------------------------------------------------------------ sitemap
/**
 * Foto para o `<image:loc>`: só https (a loja aberta já exige), com espaço/acento codificados e `& < > " '` em entidade XML — o Next grava o texto
 * sem escapar, e uma única URL com `&` quebraria o sitemap inteiro. URL inválida ou http fica de fora.
 */
export function sitemapImageUrl(url: string): string | null {
  if (!url) return null;
  try {
    const u = new URL(absoluteUrl(url));
    if (u.protocol !== "https:") return null;
    return u.href.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&apos;");
  } catch { return null; }
}

/** `images` = fotos do produto (URL absoluta) para o Google Imagens; só entra quando há foto. */
export type SitemapEntry = { url: string; lastModified?: Date; changeFrequency?: "daily" | "weekly" | "monthly"; priority?: number; images?: string[] };

type SitemapInput = {
  products: { slug: string; updatedAt: Date; images?: { url: string }[] }[];
  categories: { slug: string; updatedAt: Date }[];
  /** páginas institucionais com texto real + a data da última edição do texto (quando conhecida) */
  institutional: { slug: string; updatedAt?: Date }[];
  /** Trabalhos PUBLICADOS (página de cada um em /manutencao/trabalhos/<slug>); `maintenance` = fica fora da lista /trabalhos (R-225) */
  portfolio?: { slug: string; updatedAt: Date; maintenance?: boolean }[];
  /** Guias PUBLICADOS (/guias e /guias/<slug>); data = a última publicação */
  guides?: { slug: string; updatedAt: Date }[];
};

const newest = (dates: Date[]) => (dates.length ? new Date(Math.max(...dates.map((d) => d.getTime()))) : undefined);

/** Monta o sitemap: SÓ páginas públicas e indexáveis. Data de modificação só quando é conhecida (nunca "agora"). */
export function composeSitemap({ products, categories, institutional, portfolio = [], guides = [] }: SitemapInput): SitemapEntry[] {
  const catalogUpdated = newest(products.map((p) => p.updatedAt));
  const projects = portfolio.filter((c) => !c.maintenance);
  return [
    { url: absoluteUrl("/"), ...(catalogUpdated ? { lastModified: catalogUpdated } : {}), changeFrequency: "daily", priority: 1 },
    { url: absoluteUrl("/c"), ...(catalogUpdated ? { lastModified: catalogUpdated } : {}), changeFrequency: "daily", priority: 0.8 },
    { url: absoluteUrl("/manutencao"), changeFrequency: "monthly", priority: 0.7 },   // 24A.4 — página pública de manutenção
    // Projetos (instalação e outros, sem manutenção — TRABALHOS_E_MANUTENCAO.md §12 e §14): só com projeto publicado (r220 B-3: página vazia não
    // vai ao Google); data = o projeto publicado mais recente. A página de cada trabalho, reparo incluído, segue mais abaixo
    ...(projects.length ? [{ url: absoluteUrl("/trabalhos"), lastModified: newest(projects.map((c) => c.updatedAt))!, changeFrequency: "weekly" as const, priority: 0.6 }] : []),
    // Guias: só com guia publicado (sem ele /guias é 404)
    ...(guides.length ? [{ url: absoluteUrl("/guias"), lastModified: newest(guides.map((g) => g.updatedAt))!, changeFrequency: "monthly" as const, priority: 0.6 }] : []),
    ...guides.map((g) => ({ url: absoluteUrl(`/guias/${g.slug}`), lastModified: g.updatedAt, changeFrequency: "monthly" as const, priority: 0.6 })),
    ...categories.map((c) => ({ url: absoluteUrl(categoryPath(c.slug)), lastModified: c.updatedAt, changeFrequency: "weekly" as const, priority: 0.7 })),
    ...products.map((p) => {
      // a foto quadrada do Google (Arq 43) entra primeiro; `images` vem ordenada com a principal na frente (seo.public-repo.ts). Só quem já levava imagem ganha a quadrada.
      const square = p.images?.length ? squareImageUrl(p.images[0].url) : undefined;
      const images = [...(square ? [square] : []), ...(p.images ?? []).map((i) => i.url)].map((u) => sitemapImageUrl(u)).filter((u): u is string => u !== null);
      return { url: absoluteUrl(productPath(p.slug)), lastModified: p.updatedAt, changeFrequency: "weekly" as const, priority: 0.9, ...(images.length ? { images } : {}) };
    }),
    ...institutional.map((i) => ({ url: absoluteUrl(`/institucional/${i.slug}`), ...(i.updatedAt ? { lastModified: i.updatedAt } : {}), changeFrequency: "monthly" as const, priority: 0.3 })),
    ...portfolio.map((c) => ({ url: absoluteUrl(`/manutencao/trabalhos/${c.slug}`), lastModified: c.updatedAt, changeFrequency: "monthly" as const, priority: 0.5 })),
  ];
}

/** Somente conteúdo público e indexável: home, catálogo, categorias ativas com produto, produtos ativos e institucionais COM texto. */
export async function buildSitemap(): Promise<SitemapEntry[]> {
  // loja fechada: o sitemap fica VAZIO (nada de catálogo nem URL provisória para quem já tem o endereço); a porta abre com a chave
  if (!searchIndexingOpen()) return [];
  const [products, categories, portfolio, guides] = await Promise.all([sitemapProducts(), sitemapCategories(), sitemapPortfolio(), sitemapGuides()]);
  const slugs = Object.keys(INSTITUTIONAL_PAGES);
  const indexable = (await Promise.all(slugs.map(async (s) => ((await institutionalIndexable(s)) ? s : null)))).filter((s): s is string => s !== null);
  const dates = await settingsUpdatedAt(indexable.flatMap((s) => INSTITUTIONAL_PAGES[s].settingKey ?? []));
  return composeSitemap({ products, categories, portfolio, guides, institutional: indexable.map((slug) => ({ slug, updatedAt: dates.get(INSTITUTIONAL_PAGES[slug].settingKey ?? "") })) });
}

/** Regras do robots.txt. Loja fechada (domínio provisório OU SEARCH_INDEXING≠on): bloqueia tudo e não anuncia sitemap. */
export function buildRobots() {
  if (!searchIndexingOpen()) return { rules: [{ userAgent: "*", disallow: "/" }], sitemap: undefined, host: undefined };
  return {
    rules: [{ userAgent: "*", allow: "/", disallow: [...PRIVATE_PATHS.map((p) => `${p}/`), ...PRIVATE_PATHS, "/*?*"] }],
    sitemap: absoluteUrl("/sitemap.xml"),
    host: absoluteUrl("/"),
  };
}
