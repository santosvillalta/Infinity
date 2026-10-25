/**
 * MP4 de TESTE montado caixa por caixa (sem arquivo binário no repositório): só a estrutura que a verificação lê.
 * Não toca em lugar nenhum — serve para provar o que é aceito, recusado e limpo.
 */
export function box(type: string, ...parts: Buffer[]): Buffer {
  const body = Buffer.concat(parts);
  const h = Buffer.alloc(8); h.writeUInt32BE(8 + body.length, 0); h.write(type, 4, "latin1");
  return Buffer.concat([h, body]);
}
/** caixa "full" (versão + flags) */
export const full = (type: string, version: number, ...parts: Buffer[]) => box(type, Buffer.from([version, 0, 0, 0]), ...parts);
const u32 = (n: number) => { const b = Buffer.alloc(4); b.writeUInt32BE(n >>> 0, 0); return b; };
const zeros = (n: number) => Buffer.alloc(n);

export const ftyp = (brand = "isom") => box("ftyp", Buffer.from(brand, "latin1"), u32(512), Buffer.from(`${brand}mp41`, "latin1"));
/** mvhd versão 0: criação, modificação, escala de tempo, duração (+ o resto zerado) */
export const mvhd = (timescale: number, duration: number, created = 0) => full("mvhd", 0, u32(created), u32(created), u32(timescale), u32(duration), zeros(80));
/** mdhd versão 0: criação, modificação, escala de tempo e duração DA TRILHA (+ idioma) */
export const mdhd = (timescale: number, duration: number, created = 0) => full("mdhd", 0, u32(created), u32(created), u32(timescale), u32(duration), zeros(4));
/** tkhd versão 0 com largura/altura em 16.16 no fim */
export const tkhd = (w: number, h: number) => full("tkhd", 0, zeros(20), zeros(8), zeros(8), zeros(36), u32(w * 65536), u32(h * 65536));
export const hdlr = (handler: string) => full("hdlr", 0, u32(0), Buffer.from(handler, "latin1"), zeros(12), Buffer.from("h\0", "latin1"));
export const stsd = (format: string, ...more: string[]) => full("stsd", 0, u32(1 + more.length), box(format, zeros(78)), ...more.map((m) => box(m, zeros(78))));
/** tabelas de amostras: 1 pedaço (chunk) em `offset`, com amostras dos tamanhos dados */
export const samples = (offset: number, sizes: number[]) => [
  full("stsz", 0, u32(0), u32(sizes.length), ...sizes.map(u32)),
  full("stsc", 0, u32(1), u32(1), u32(sizes.length), u32(1)),
  full("stco", 0, u32(1), u32(offset)),
];
type TrackOpts = { w?: number; h?: number; ms?: number; extra?: Buffer[] };
/** trilha com as tabelas de amostras apontando para `offset` (duração própria em `ms`, padrão 5 s) */
export const trakAt = (handler: string, format: string, offset: number, sizes: number[], o: TrackOpts = {}) =>
  box("trak", tkhd(o.w ?? 0, o.h ?? 0), box("mdia", mdhd(1000, o.ms ?? 5000), hdlr(handler), box("minf", box("stbl", stsd(format), ...samples(offset, sizes)))), ...(o.extra ?? []));
/** trilha SEM tabela de amostras (só para casos que devem ser recusados antes de chegar nelas) */
export const trak = (handler: string, format: string, w = 0, h = 0, ...extra: Buffer[]) =>
  box("trak", tkhd(w, h), box("mdia", mdhd(1000, 5000), hdlr(handler), box("minf", box("stbl", stsd(format)))), ...extra);
/** onde o celular grava a localização (©xyz) e o que um vídeo de iPhone leva em `meta` */
export const GPS = "+12.3456-045.6789/";
export const udtaGps = () => box("udta", box("©xyz", Buffer.from([0, 18, 0, 0]), Buffer.from(GPS, "latin1")));
export const metaApple = () => full("meta", 0, hdlr("mdta"), box("keys", Buffer.from("com.apple.quicktime.location.ISO6709", "latin1")));
export const mdat = (n = 64) => box("mdat", Buffer.alloc(n, 0x5a));

/** JPEG mínimo de TESTE: SOI · APP0 · APP1 (EXIF com GPS) · SOF0 (largura × altura) · SOS · dados · EOI */
const seg = (m: number, p: Buffer) => { const h = Buffer.alloc(4); h[0] = 0xff; h[1] = m; h.writeUInt16BE(p.length + 2, 2); return Buffer.concat([h, p]); };
const sof = (w: number, h: number) => { const p = Buffer.alloc(15); p[0] = 8; p.writeUInt16BE(h, 1); p.writeUInt16BE(w, 3); p[5] = 3; return seg(0xc0, p); };
export const jpeg = (w = 640, h = 480) => Buffer.concat([Buffer.from([0xff, 0xd8]), seg(0xe0, Buffer.from("JFIF\0\x01\x01", "latin1")),
  seg(0xe1, Buffer.from(`Exif\0\0GPS${GPS}`, "latin1")), sof(w, h), seg(0xda, Buffer.from([1, 2, 3])), Buffer.from([0x11, 0x22]), Buffer.from([0xff, 0xd9])]);
/** foto de celular (M-1 da revisão do #128): 2ª imagem com GPS e um vídeo emendados DEPOIS do fim do JPEG (EOI) */
export const TAIL_VIDEO = "ftypmp42";
export const jpegWithTail = (w = 640, h = 480) => Buffer.concat([jpeg(w, h), jpeg(w, h), Buffer.from(`\0\0\0\x18${TAIL_VIDEO} GPS${GPS}`, "latin1")]);

/**
 * Monta ftyp + moov + mdat com as amostras da trilha de vídeo apontando para o começo do mdat (o offset depende do tamanho do moov,
 * que não depende do valor do offset: monta duas vezes). `payload` = conteúdo do mdat.
 */
function assemble(brand: string | undefined, payload: Buffer, rest: (videoAt: number) => Buffer[], mvhdBox: Buffer, video: (at: number) => Buffer) {
  const moov = (at: number) => box("moov", mvhdBox, video(at), ...rest(at));
  const at = ftyp(brand).length + moov(0).length + 8;
  return Buffer.concat([ftyp(brand), moov(at), box("mdat", payload)]);
}

/** vídeo comum de celular: H.264 (quadros no começo do mdat) + som + localização. `trackSeconds` = duração da trilha de vídeo. */
export function phoneVideo(opts: { seconds?: number; trackSeconds?: number; format?: string; brand?: string; mdatBytes?: number } = {}) {
  const s = opts.seconds ?? 12; const n = opts.mdatBytes ?? 64; const frames = Math.max(1, Math.floor(n / 2));
  return assemble(opts.brand, Buffer.alloc(n, 0x5a), () => [trak("soun", "mp4a"), udtaGps(), metaApple()], mvhd(1000, Math.round(s * 1000)),
    (at) => trakAt("vide", opts.format ?? "avc1", at, [frames], { w: 640, h: 360, ms: Math.round((opts.trackSeconds ?? s) * 1000), extra: [box("udta", Buffer.from("trak-note", "latin1"))] }));
}

/** vídeo com som DE VERDADE no mdat: "VIDEO…" (amostras da trilha de vídeo) seguido de "AUDIO…" (amostras do som) e data de gravação */
export function videoWithAudioBytes() {
  const v = Buffer.from("VIDEOVIDEOVIDEOV", "latin1"); const a = Buffer.from("AUDIOAUDIOAUDIOA", "latin1");
  return assemble(undefined, Buffer.concat([v, a]), (at) => [trakAt("soun", "mp4a", at + v.length, [8, 8])], mvhd(1000, 5000, 0x7fffffff),
    (at) => trakAt("vide", "avc1", at, [8, 8], { w: 320, h: 240 }));
}

/** vídeo "cortado sem reconverter": quadros que ninguém aponta (ex.: o pedaço cortado, com rosto ou placa) entre e depois dos usados */
export function trimmedVideo() {
  const kept = Buffer.from("KEPTKEPTKEPTKEPT", "latin1"); const cut = Buffer.from("ROSTO-PLACA-CORTADO", "latin1");
  return assemble(undefined, Buffer.concat([kept, cut]), () => [], mvhd(1000, 5000), (at) => trakAt("vide", "avc1", at, [8, 8], { w: 320, h: 240 }));
}

/** HOSTIL (revisão do #128): `chunks` pedaços de 1 byte na trilha de vídeo, todos dentro de um mdat pequeno (~0,5 MB com 130 mil). */
export function manyChunksVideo(chunks: number) {
  const tables = (at: number) => [
    full("stsz", 0, u32(1), u32(chunks)),                                       // tamanho fixo 1 byte
    full("stsc", 0, u32(1), u32(1), u32(1), u32(1)),
    full("stco", 0, u32(chunks), Buffer.concat(Array.from({ length: chunks }, (_, i) => u32(at + i)))),   // concat, não spread (pilha)
  ];
  const video = (at: number) => box("trak", tkhd(32, 32), box("mdia", mdhd(1000, 5000), hdlr("vide"), box("minf", box("stbl", stsd("avc1"), ...tables(at)))));
  const moov = (at: number) => box("moov", mvhd(1000, 5000), video(at));
  const at = ftyp().length + moov(0).length + 8;
  return Buffer.concat([ftyp(), moov(at), mdat(chunks)]);
}

/** HOSTIL: o vídeo válido seguido de `n` caixas mdat vazias. */
export const manyMdats = (n: number) => Buffer.concat([phoneVideo(), ...Array.from({ length: n }, () => box("mdat"))]);

/** vídeo com a tabela de tempos (`stts`) da trilha de vídeo dizendo `count` amostras (as tabelas de tamanho dizem 1). */
export function videoWithStts(count: number) {
  const v = Buffer.alloc(32, 0x5a);
  const video = (at: number) => box("trak", tkhd(32, 32), box("mdia", mdhd(1000, 5000), hdlr("vide"),
    box("minf", box("stbl", stsd("avc1"), full("stts", 0, u32(1), u32(count), u32(5000)), ...samples(at, [32])))));
  const moov = (at: number) => box("moov", mvhd(1000, 5000), video(at));
  const at = ftyp().length + moov(0).length + 8;
  return Buffer.concat([ftyp(), moov(at), box("mdat", v)]);
}
