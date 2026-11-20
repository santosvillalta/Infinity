/**
 * Fotos leves (Arq 42b, 20/11/2026). A loja passa a exibir versões WebP reduzidas das fotos de produto (`/fotos/<largura>/<caminho>`), geradas
 * na primeira visita e guardadas em disco. Os ORIGINAIS e os dados (`product_images.url`) NÃO mudam: feed do Google, JSON-LD, OG e sitemap
 * continuam apontando para o original. Ver docs/03-funcionalidades/FOTOS_LEVES.md.
 */
export const photoVariants = {
  /** INTERRUPTOR: `false` = a loja volta a exibir só os originais (a rota `/fotos` passa a devolver o original, sem converter). */
  enabled: true,
  /** Versão das variantes: vai na URL (`/fotos/v1/<largura>/…`) e na pasta (`_variantes/v1/…`). Subir (v2) quando mudar `quality`, as larguras, as opções de conversão ou a versão do sharp:
   *  as URLs novas furam o cache de 1 ano do navegador e do Cloudflare e a pasta antiga pode ser apagada (r239 B2). */
  version: "v1",
  /** Larguras permitidas (px). Qualquer outra largura é 404 — o cliente não escolhe o tamanho. */
  widths: [320, 480, 640, 960, 1280],
  /** Qualidade do WebP (0–100). */
  quality: 78,
  /** Conversões ao mesmo tempo: 1 (a VPS tem 2 vCPU; a outra fica para o Next e o Postgres, r239 B7); as demais esperam na fila e, passado `timeoutMs`, recebem o original. */
  maxConcurrent: 1,
  /** Teto de espera + conversão por pedido; estourou = responde o original (nunca imagem quebrada). */
  timeoutMs: 8_000,
  /** Pasta (dentro de `UPLOAD_DIR`) onde ficam as variantes prontas; pode ser apagada a qualquer hora (regenera). */
  cacheDir: "_variantes",
  /** Original maior que isto não é convertido (os envios são limitados a 5 MB; folga para fotos antigas). */
  maxOriginalBytes: 20 * 1024 * 1024,
  /** Teto de pixels do original (proteção contra imagem-bomba). */
  maxInputPixels: 40_000_000,
} as const;

export type PhotoWidth = (typeof photoVariants.widths)[number];
