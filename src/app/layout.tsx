import type { Metadata } from "next";
import "./globals.css";
import { storeDefaults } from "@config/store";
import { siteUrl } from "@/modules/seo/seo.service";

export const metadata: Metadata = {
  metadataBase: new URL(siteUrl().base),
  title: { default: storeDefaults.name, template: `%s | ${storeDefaults.name}` },
  description: "Peças, componentes e manutenção para painéis de LED.",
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
