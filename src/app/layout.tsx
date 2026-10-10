import type { Metadata } from "next";
import "./globals.css";
import { storeDefaults } from "@config/store";
import { absoluteUrl, siteUrl } from "@/modules/seo/seo.service";

export const metadata: Metadata = {
  metadataBase: new URL(siteUrl().base),
  title: { default: storeDefaults.name, template: `%s | ${storeDefaults.name}` },
  description: "Peças, componentes e manutenção para painéis de LED.",
  alternates: { canonical: absoluteUrl("/") },
  // Sem domínio real configurado (docs/01-negocio-e-dados/05-DADOS-PENDENTES.md A6) nada é indexado: evita indexar um endereço provisório.
  robots: siteUrl().isPlaceholder ? { index: false, follow: false } : { index: true, follow: true },
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="pt-BR">
      <body className="min-h-screen antialiased">{children}</body>
    </html>
  );
}
