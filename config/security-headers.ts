/**
 * Headers de segurança (Etapa 22). Função pura, testada, usada pelo next.config.ts.
 * CSP compatível com o que o site realmente usa: scripts/estilos inline do Next, imagens próprias
 * + data: (QR Code do PIX) + URL pública do S3/R2 quando houver, e os domínios do Mercado Pago
 * reservados para o Brick de cartão (script, API e iframe de 3DS).
 * HSTS só quando o domínio público é HTTPS — nunca em localhost/provisório.
 */
export type HeaderEntry = { key: string; value: string };

/** `mediaBlob`: só nas páginas do PAINEL (next.config.ts) — o vídeo escolhido no aparelho é aberto por `blob:` para tirar a capa (§12). */
export function buildSecurityHeaders(opts: { siteUrl: string; s3PublicUrl?: string; isDev?: boolean; mediaBlob?: boolean }): HeaderEntry[] {
  const https = opts.siteUrl.startsWith("https://");
  const s3 = opts.s3PublicUrl ? new URL(opts.s3PublicUrl).origin : "";
  const mp = "https://*.mercadopago.com https://*.mercadolibre.com https://*.mercadolivre.com";
  const csp = [
    "default-src 'self'",
    `script-src 'self' 'unsafe-inline'${opts.isDev ? " 'unsafe-eval'" : ""} https://sdk.mercadopago.com`,
    "style-src 'self' 'unsafe-inline' https://sdk.mercadopago.com",
    `img-src 'self' data: blob:${s3 ? ` ${s3}` : ""} ${mp}`,
    "font-src 'self' data:",
    // vídeos dos Trabalhos (docs/03-funcionalidades/TRABALHOS_E_MANUTENCAO.md §4.5): só da própria rota — nunca de fora nem do S3.
    // `blob:` SÓ NO PAINEL (§12, revisão r220 B-2): o vídeo que o dono ESCOLHE no aparelho é aberto por `URL.createObjectURL` para
    // tirar a capa e "escolher o quadro". Sem isto o navegador recusava o vídeo e a capa automática NUNCA funcionava (o dono tirava
    // print). A loja não precisa: continua só `'self'`. `blob:` só nasce de script da própria página (mesma origem).
    `media-src 'self'${opts.mediaBlob ? " blob:" : ""}`,
    `connect-src 'self' https://api.mercadopago.com ${mp}`,
    `frame-src ${mp}`,
    "frame-ancestors 'none'",
    "form-action 'self'",
    "base-uri 'self'",
    "object-src 'none'",
    ...(https ? ["upgrade-insecure-requests"] : []),
  ].join("; ");
  return [
    { key: "Content-Security-Policy", value: csp },
    { key: "X-Content-Type-Options", value: "nosniff" },
    { key: "X-Frame-Options", value: "DENY" },
    { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
    { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=(), payment=(self \"https://*.mercadopago.com\")" },
    { key: "Cross-Origin-Opener-Policy", value: "same-origin-allow-popups" },
    ...(https ? [{ key: "Strict-Transport-Security", value: "max-age=31536000; includeSubDomains" }] : []),
  ];
}
