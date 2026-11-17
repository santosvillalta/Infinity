import type { NextConfig } from "next";
import { buildSecurityHeaders } from "./config/security-headers";

const siteUrl = process.env.NEXT_PUBLIC_SITE_URL ?? "http://localhost:3000";
/** `admin`: o painel (media-src com `blob:`, SEM os endereços do Google). A loja leva os endereços do Google Ads (R-220) — só permite, não carrega nada. */
const security = (admin: boolean) =>
  buildSecurityHeaders({ siteUrl, s3PublicUrl: process.env.S3_PUBLIC_URL || undefined, isDev: process.env.NODE_ENV !== "production", mediaBlob: admin, googleAds: !admin });

const nextConfig: NextConfig = {
  /** Etapa 22: imagem Docker enxuta com `node server.js` (sem node_modules completo em runtime). */
  output: "standalone",
  /** Permite uma 2ª instância local (ex.: prévia com banco `_test`) sem disputar a pasta `.next` do `pnpm dev`. */
  distDir: process.env.NEXT_DIST_DIR || ".next",
  poweredByHeader: false,
  async headers() {
    return [
      // UMA CSP por resposta: a loja e o resto com `media-src 'self'`; as páginas do PAINEL com `media-src 'self' blob:` (capa do vídeo —
      // TRABALHOS_E_MANUTENCAO.md §12, revisão r220 B-2). O 1º padrão exclui `/admin` e `/admin/...` (não pega `/adminx`).
      { source: "/:path((?!admin(?:/|$)).*)", headers: security(false) },
      { source: "/admin/:path*", headers: security(true) },                  // casa também "/admin" (zero segmentos)
      // painel: nunca cacheado por proxy/CDN compartilhado (Etapa 23C.1)
      { source: "/admin/:path*", headers: [{ key: "Cache-Control", value: "private, no-store, max-age=0" }] },
      { source: "/admin", headers: [{ key: "Cache-Control", value: "private, no-store, max-age=0" }] },
      // área do cliente e páginas com dados pessoais (24B.2): nunca em cache compartilhado nem reaproveitadas após sair
      ...["/minha-conta", "/minha-conta/:path*", "/entrar", "/criar-conta", "/confirmar-email", "/esqueci-minha-senha", "/redefinir-senha", "/meus-pedidos", "/pedido/:path*", "/checkout"].map((source) => ({ source, headers: [{ key: "Cache-Control", value: "private, no-store, max-age=0" }] })),
    ];
  },
};

export default nextConfig;
