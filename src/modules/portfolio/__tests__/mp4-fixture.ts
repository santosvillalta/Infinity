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
/** trilha com as tabelas de amostras apontando para `offset` */
export const trakAt = (handler: string, format: string, offset: number, sizes: number[], w = 0, h = 0) =>
  box("trak", tkhd(w, h), box("mdia", hdlr(handler), box("minf", box("stbl", stsd(format), ...samples(offset, sizes)))));
export const trak = (handler: string, format: string, w = 0, h = 0, ...extra: Buffer[]) =>
  box("trak", tkhd(w, h), box("mdia", hdlr(handler), box("minf", box("stbl", stsd(format)))), ...extra);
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

/** vídeo comum de celular: H.264 + som + localização */
export function phoneVideo(opts: { seconds?: number; format?: string; brand?: string } = {}) {
  const s = opts.seconds ?? 12;
  return Buffer.concat([
    ftyp(opts.brand),
    box("moov", mvhd(1000, Math.round(s * 1000)), trak("vide", opts.format ?? "avc1", 640, 360, box("udta", Buffer.from("trak-note", "latin1"))),
      trak("soun", "mp4a"), udtaGps(), metaApple()),
    mdat(),
  ]);
}

/** vídeo com som DE VERDADE no mdat: "VIDEO…" (amostras da trilha de vídeo) seguido de "AUDIO…" (amostras do som) e data de gravação */
export function videoWithAudioBytes() {
  const v = Buffer.from("VIDEOVIDEOVIDEOV", "latin1"); const a = Buffer.from("AUDIOAUDIOAUDIOA", "latin1");
  const moov = (vo: number, ao: number) => box("moov", mvhd(1000, 5000, 0x7fffffff), trakAt("vide", "avc1", vo, [8, 8], 320, 240), trakAt("soun", "mp4a", ao, [8, 8]));
  const head = ftyp().length + moov(0, 0).length + 8;                       // início dos dados do mdat
  return Buffer.concat([ftyp(), moov(head, head + v.length), box("mdat", v, a)]);
}
