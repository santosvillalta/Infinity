import { photoVariants } from "@config/photo-variants";

/**
 * A regra do desenho da foto QUADRADA para o Google (Arq 43; docs/03-funcionalidades/FOTO_QUADRADA_NO_GOOGLE.md). Pura: recebe os bytes da foto e o `sharp`
 * (para testar com o de verdade e para o serviço só carregá-lo na hora de converter, r239 M1) e devolve OU o JPEG quadrado OU `keep` + o motivo (= fica a ORIGINAL).
 *
 * Passos (uma única decodificação, no máximo `analysisMaxSide` px do lado maior):
 *  1. tamanho da foto inteira (lado maior ≥ `minSourceSide`), senão `pequena`;
 *  2. transparência: mais de `maxTransparentShare` de pixels com alfa < 250 → `transparente` (achatar no branco poderia sumir com o produto ou mudar a cor);
 *  3. fundo claro: `borderShare` dos pixels da borda com os três canais ≥ `borderMinChannel` → senão `fundo-nao-claro` (escuro, colorido, ou produto encostado na borda);
 *  4. produto = pixels mais de `contentThreshold` abaixo do branco; caixa que os envolve (+1 px para não serrilhar a ponta). Nenhum → `sem-produto`;
 *  5. produto aparado com lado maior ≥ `minCropSide` (em px do original), senão `pequena`; e não mais comprido que `maxElongation` : 1, senão `comprida`;
 *  6. a caixa cobre ao menos `minCoverage` da foto, senão `sem-produto` (quase branco sobre branco: aparar cortaria o produto);
 *  7. a caixa cabe inteira em (1 − 2·margem) do quadrado, centralizada sobre o fundo branco; JPEG em degraus de qualidade até caber em `maxBytes`.
 * Foto estragada: o sharp lança (o serviço responde a original). Nada aqui lê disco nem guarda estado.
 */
type SharpFn = (typeof import("sharp"))["default"];
export type SquareReason = "pequena" | "transparente" | "fundo-nao-claro" | "sem-produto" | "comprida";
export type SquareResult = { kind: "square"; data: Buffer } | { kind: "keep"; reason: SquareReason };

/**
 * Imagem gerada por IA: o Google manda PRESERVAR o metadado IPTC `DigitalSourceType` (Merchant Center, "Metadados de imagens de IA"). As fotos do catálogo geradas por IA trazem o código dentro do
 * manifesto C2PA/XMP (texto puro nos bytes); a quadrada é um arquivo novo e o sharp descarta metadados, então o código é procurado nos bytes do original e regravado como XMP no JPEG. (O manifesto C2PA
 * em si não pode ser copiado: ele é assinado sobre os bytes do original e deixaria de valer.) Do mais específico ao mais geral; nenhum código encontrado = nada é gravado.
 */
const IPTC_AI_CODES = ["compositeWithTrainedAlgorithmicMedia", "trainedAlgorithmicMedia", "compositeSynthetic", "algorithmicMedia"] as const;
export function aiSourceType(original: Buffer): string | null {
  return IPTC_AI_CODES.find((code) => original.includes(code)) ?? null;
}
const xmpFor = (code: string) => `<?xpacket begin="\uFEFF" id="W5M0MpCehiHzreSzNTczkc9d"?><x:xmpmeta xmlns:x="adobe:ns:meta/"><rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#"><rdf:Description rdf:about="" xmlns:Iptc4xmpExt="http://iptc.org/std/Iptc4xmpExt/2008-02-29/" Iptc4xmpExt:DigitalSourceType="http://cv.iptc.org/newscodes/digitalsourcetype/${code}"/></rdf:RDF></x:xmpmeta><?xpacket end="w"?>`;

const keep = (reason: SquareReason): SquareResult => ({ kind: "keep", reason });

export async function squareFrom(original: Buffer, sharp: SharpFn): Promise<SquareResult> {
  const c = photoVariants.square;
  const open = () => sharp(original, { limitInputPixels: photoVariants.maxInputPixels, failOn: "error" });

  // 1. tamanho da foto inteira, já com a orientação EXIF aplicada (só lê o cabeçalho)
  const meta = await open().metadata();
  const swap = (meta.orientation ?? 1) >= 5;
  const srcW = (swap ? meta.height : meta.width) ?? 0, srcH = (swap ? meta.width : meta.height) ?? 0;
  if (Math.max(srcW, srcH) < c.minSourceSide) return keep("pequena");

  const { data, info } = await open().rotate().toColourspace("srgb")
    .resize({ width: c.analysisMaxSide, height: c.analysisMaxSide, fit: "inside", withoutEnlargement: true })
    .ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const { width: W, height: H } = info;
  if (Math.min(W, H) < 8) return keep("comprida");                          // uma fita de poucos pixels não tem borda para medir
  if (Math.min(W, H) < 8) return keep("comprida");                          // uma fita de poucos pixels não tem borda para medir
  const scale = W / srcW;                                                   // ≤ 1: quanto a análise encolheu a foto

  // 2. transparência
  let vazados = 0;
  for (let i = 3; i < data.length; i += 4) if (data[i] < 250) vazados++;
  if (vazados / (W * H) > c.maxTransparentShare) return keep("transparente");

  // 3. fundo claro: as duas linhas e colunas de fora
  const claro = (x: number, y: number) => { const i = (y * W + x) * 4; return Math.min(data[i], data[i + 1], data[i + 2]) >= c.borderMinChannel; };
  let borda = 0, claros = 0;
  for (let k = 0; k < 2; k++) {
    for (let x = 0; x < W; x++) { borda += 2; if (claro(x, k)) claros++; if (claro(x, H - 1 - k)) claros++; }
    for (let y = 2; y < H - 2; y++) { borda += 2; if (claro(k, y)) claros++; if (claro(W - 1 - k, y)) claros++; }
  }
  if (claros / borda < c.borderShare) return keep("fundo-nao-claro");

  // 4. a caixa do produto
  const limite = 255 - c.contentThreshold;
  let x0 = W, x1 = -1, y0 = H, y1 = -1;
  for (let y = 0; y < H; y++) {
    const row = y * W * 4;
    for (let x = 0; x < W; x++) {
      const i = row + x * 4;
      if (Math.min(data[i], data[i + 1], data[i + 2]) < limite) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
    }
  }
  if (x1 < 0) return keep("sem-produto");
  x0 = Math.max(0, x0 - 1); y0 = Math.max(0, y0 - 1); x1 = Math.min(W - 1, x1 + 1); y1 = Math.min(H - 1, y1 + 1);
  const cw = x1 - x0 + 1, ch = y1 - y0 + 1;

  // 5. tamanho e forma do produto aparado
  if (Math.max(cw, ch) / scale < c.minCropSide) return keep("pequena");
  if (Math.max(cw, ch) / Math.min(cw, ch) > c.maxElongation) return keep("comprida");
  // 6. produto que só aparece por pouco: aparar poderia cortá-lo
  if ((cw * ch) / (W * H) < c.minCoverage) return keep("sem-produto");

  // 7. desenho: cabe inteiro na caixa interna, centralizado; margem igual dos dois lados (a diferença é de no máximo 1 px quando o resto é ímpar)
  const inner = Math.round((c.size * (100 - 2 * c.marginPct)) / 100);
  const k = Math.min(inner / cw, inner / ch);
  const rw = Math.max(1, Math.min(inner, Math.round(cw * k))), rh = Math.max(1, Math.min(inner, Math.round(ch * k)));
  const left = Math.floor((c.size - rw) / 2), top = Math.floor((c.size - rh) / 2);
  const { data: tela, info: ti } = await sharp(data, { raw: { width: W, height: H, channels: 4 } })
    .extract({ left: x0, top: y0, width: cw, height: ch })
    .resize({ width: rw, height: rh, fit: "fill" })
    .flatten({ background: c.background })
    .extend({ top, bottom: c.size - rh - top, left, right: c.size - rw - left, background: c.background })
    .raw().toBuffer({ resolveWithObject: true });
  let out = Buffer.alloc(0);
  const ai = aiSourceType(original);
  for (const quality of c.qualities) {
    const enc = sharp(tela, { raw: { width: ti.width, height: ti.height, channels: ti.channels } }).jpeg({ quality, mozjpeg: true, chromaSubsampling: "4:4:4" });
    out = await (ai ? enc.withXmp(xmpFor(ai)) : enc).toBuffer();
    if (out.length <= c.maxBytes) break;
  }
  return { kind: "square", data: out };
}
