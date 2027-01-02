/**
 * Fotos leves (Arq 42b, 20/11/2026). A loja passa a exibir versões WebP reduzidas das fotos de produto (`/fotos/<largura>/<caminho>`), geradas
 * na primeira visita e guardadas em disco. Os ORIGINAIS e os dados (`product_images.url`) NÃO mudam: o feed do Google continua apontando para o original; o Open Graph do PRODUTO usa
 * a imagem de compartilhamento `share` abaixo (Arq 50); o JSON-LD e o mapa do site levam, em primeiro, a foto quadrada `square` abaixo (Arq 43), com as originais depois. Ver docs/03-funcionalidades/FOTOS_LEVES.md.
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
  /**
   * Imagem de COMPARTILHAMENTO (Arq 50, 19/12/2026): a prévia do WhatsApp/Facebook/Telegram/X ignora foto pesada (limite prático ~300 KB). `og:image` e `twitter:image`
   * do PRODUTO apontam para `/fotos/<versão>/og/products/…`: JPEG `width`×`height` (foto inteira sobre fundo `background`, sem cortar), no máximo `maxBytes`. Mesma rota,
   * mesma fila e mesmas travas das fotos leves; o tamanho `og` entra na URL no lugar da largura. Qualidade desce em degraus até caber; se nenhuma couber, responde o original.
   * Mudou algo aqui (tamanho, qualidade, fundo)? Suba `version`: o WhatsApp e o Cloudflare guardam a URL antiga. Interruptor: `enabled` (acima) desliga as duas coisas.
   */
  share: { token: "og", type: "image/jpeg", width: 1200, height: 630, maxBytes: 300_000, qualities: [82, 72, 62, 52, 42, 32], background: "#ffffff" },
  /**
   * Foto QUADRADA para o Google (Arq 43, 01/01/2027; docs/03-funcionalidades/FOTO_QUADRADA_NO_GOOGLE.md): o Google mostra a miniatura em quadrado e corta o meio da foto larga/alta.
   * A quadrada vai em PRIMEIRO na lista de imagens do JSON-LD e do mapa do site (`/fotos/<versão>/sq/products/…`): `size`×`size` JPEG, produto inteiro aparado da borda branca, margem
   * `marginPct` % de cada lado, fundo `background`. Mesma rota, mesma fila e mesmas travas das outras variantes. NADA disto vale sem critério: fundo não claro, transparente, minúscula, comprida
   * demais, em branco ou estourando `maxBytes` = fica a original (o mesmo endereço responde a foto original). Mudou algo aqui (tamanho, margem, critérios)? Suba `version`.
   * Interruptor: `enabled: false` tira a quadrada do JSON-LD e do mapa do site (volta ao de antes).
   */
  square: {
    enabled: true, token: "sq", type: "image/jpeg", size: 1200, marginPct: 5, background: "#ffffff", maxBytes: 500_000, qualities: [86, 78, 70, 60, 50],
    /** Maior lado (px) em que a foto é analisada/aparada: limita a memória (RGBA de 2400×2400 ≈ 23 MB). */
    analysisMaxSide: 2400,
    /** Fundo "claro": pelo menos `borderShare` dos pixels da borda com todos os canais ≥ `borderMinChannel` (de 255). */
    borderMinChannel: 235, borderShare: 0.95,
    /** Pixel é PRODUTO quando algum canal fica mais de `contentThreshold` abaixo do branco. */
    contentThreshold: 16,
    /** Transparência: mais que esta fração de pixels com alfa < 250 = foto vazada (fica a original). */
    maxTransparentShare: 0.005,
    /** Lado maior da foto inteira e do produto já aparado, em px do original (ampliar borra). */
    minSourceSide: 600, minCropSide: 500,
    /** Produto aparado mais comprido que isto (lado maior / lado menor) = fica a original. */
    maxElongation: 3,
    /** Fração mínima da foto que o produto deve cobrir (abaixo disso: quase branco sobre branco, aparar cortaria o produto). */
    minCoverage: 0.03,
  },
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
