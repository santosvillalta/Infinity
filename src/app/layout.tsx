import type { Metadata } from "next";
import "./globals.css";
import { storeDefaults } from "@config/store";
import { DEFAULT_OG_IMAGE, siteUrl } from "@/modules/seo/seo.service";

export const metadata: Metadata = {
  metadataBase: new URL(siteUrl().base),
  title: { default: storeDefaults.name, template: `%s | ${storeDefaults.name}` },
  description: "Peças, componentes e manutenção para painéis de LED.",
  // páginas sem Open Graph próprio (a maioria é noindex) ainda compartilham com a marca; as públicas trazem o seu pelo seo.service
  openGraph: { type: "website", siteName: storeDefaults.name, locale: "pt_BR", images: [DEFAULT_OG_IMAGE] },
  twitter: { card: "summary_large_image", images: [DEFAULT_OG_IMAGE.url] },
  // PADRÃO = fechado: toda página nasce `noindex` e só as públicas pedem indexação (`robotsMeta(true)` em seo.service, que também
  // respeita a chave SEARCH_INDEXING). Página nova ou esquecida nunca vira indexável. Sem canonical aqui: um canonical global
  // apontaria para a Home todas as páginas que não definem o próprio.
  robots: { index: false, follow: false },
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="pt-BR">
      <body className="min-h-screen antialiased">{children}</body>
    </html>
  );
}
