/**
 * VÍDEO DOS TRABALHOS — verificação PURA de MP4 (sem ffmpeg; o servidor não converte vídeo). Desenho:
 * docs/03-funcionalidades/TRABALHOS_E_MANUTENCAO.md §4.3.
 *  - a estrutura inteira é percorrida caixa por caixa: tamanho incoerente, arquivo truncado ou sobra no fim = recusado;
 *  - só `ftyp` de marca conhecida, um `moov`, ao menos um `mdat`; fragmentado (`moof`/`mvex`) recusado;
 *  - vídeo só H.264 (`avc1`/`avc3`); HEVC recusado com a dica do "Mais compatível"; duração pelo `mvhd`;
 *  - SEM localização, SEM som e SEM data: metadados (`udta`, `meta`, `uuid`/XMP, caixas desconhecidas) e as trilhas que não são de vídeo
 *    viram `free` do MESMO tamanho, zeradas; no `mdat` fica SÓ o que as trilhas de vídeo mantidas apontam (pelas tabelas `stsz` + `stsc` +
 *    `stco`/`co64`) — som, telemetria/GPS, quadros de um corte sem reconversão e sobras viram zero (revisão do #128, M-2); data e hora da gravação (`mvhd`, `tkhd`, `mdhd`) zeradas; caixas
 *    livres (`free`/`skip`/`wide`) zeradas. Nada muda de posição, então os ponteiros do vídeo continuam certos (revisão do PR 1, achado 4).
 */
export class InvalidVideoError extends Error {
  constructor(msg = "Este arquivo não é um vídeo MP4 válido.") { super(msg); this.name = "InvalidVideoError"; }
}
export type InspectedVideo = { data: Buffer; durationMs: number; width: number; height: number; codec: "avc1" | "avc3" };

type Box = { type: string; start: number; header: number; end: number };

/** Marcas do `ftyp` aceitas (MP4/ISO, MOV do iPhone, 3GP de Android antigo). */
const BRANDS = new Set(["isom", "iso2", "iso4", "iso5", "iso6", "mp41", "mp42", "avc1", "M4V ", "qt  ", "MSNV", "3gp4", "3gp5", "3gp6"]);
/** Nível de cima que fica como está; o resto vira `free` zerado. */
const KEEP_TOP = new Set(["ftyp", "moov", "mdat", "free", "skip", "wide"]);
/** Teto de caixas por nível: arquivo de verdade tem poucas; milhares = arquivo montado para cansar o servidor. */
const MAX_BOXES = 10_000;
/**
 * Tetos contra arquivo montado para cansar o servidor (revisão 2 do #128): poucas caixas mdat e pedaços/amostras proporcionais a um vídeo
 * de 60 s (celular: ~1 pedaço por quadro, 30–60 quadros por segundo, mais o som). Acima disso = "vídeo inválido", na hora.
 */
const MAX_MDATS = 16;
const MAX_CHUNKS = 20_000;
const MAX_SAMPLES = 50_000;
const HEVC = new Set(["hvc1", "hev1", "dvh1", "dvhe"]);
const MAX_SIDE = 20_000;
export const HEVC_MESSAGE = "Este vídeo está em HEVC (H.265), que nem todo celular abre. Grave em \"Mais compatível\" ou mande o vídeo para você mesmo no WhatsApp e salve de novo.";

function boxes(b: Buffer, start: number, end: number): Box[] {
  const out: Box[] = [];
  let i = start;
  while (i < end) {
    if (out.length >= MAX_BOXES || i + 8 > end) throw new InvalidVideoError();
    let size = b.readUInt32BE(i); let header = 8;
    if (size === 1) {                                                       // tamanho de 64 bits
      if (i + 16 > end) throw new InvalidVideoError();
      const big = b.readBigUInt64BE(i + 8);
      if (big > BigInt(end - i)) throw new InvalidVideoError();
      size = Number(big); header = 16;
    } else if (size === 0) size = end - i;                                  // "até o fim"
    if (size < header || i + size > end) throw new InvalidVideoError();
    out.push({ type: b.toString("latin1", i + 4, i + 8), start: i, header, end: i + size });
    i += size;
  }
  return out;
}
const kids = (b: Buffer, box: Box, skip = 0) => boxes(b, box.start + box.header + skip, box.end);
const find = (list: Box[], type: string) => list.find((x) => x.type === type);
/** troca a caixa por `free` do mesmo tamanho e zera o conteúdo (nada muda de posição) */
function neutralize(b: Buffer, box: Box) { b.write("free", box.start + 4, "latin1"); b.fill(0, box.start + box.header, box.end); }
function need(b: Box, bytes: number) { if (b.start + b.header + bytes > b.end) throw new InvalidVideoError(); }
/** zera criação e modificação de uma caixa "full" com datas (mvhd, tkhd, mdhd): v0 = 2 × 4 bytes, v1 = 2 × 8 bytes, logo depois da versão */
function zeroTimes(b: Buffer, box: Box) { const p = box.start + box.header; const n = b[p] === 1 ? 16 : 8; need(box, 4 + n); b.fill(0, p + 4, p + 4 + n); }

/**
 * Trechos [início, fim) das amostras de uma trilha no arquivo, pelas tabelas (`stsz` + `stsc` + `stco`/`co64`). Cada trecho tem de cair
 * inteiro dentro de um `mdat` (senão a tabela é forjada: recusa). Sem tabelas = `null` (não dá para saber onde estão os quadros).
 */
function sampleRanges(b: Buffer, stbl: Box | undefined, mdats: Box[], checkTiming = false): [number, number][] | null {
  if (!stbl) return null;
  const t = kids(b, stbl);
  if (checkTiming) {                                                             // trilha de vídeo: a tabela de tempos tem de bater com a de quadros
    const stts = find(t, "stts"); const stsz0 = find(t, "stsz");
    if (stts && stsz0) {
      need(stts, 8); const tp = stts.start + stts.header; const n = b.readUInt32BE(tp + 4);
      if (n > MAX_SAMPLES) throw new InvalidVideoError();
      need(stts, 8 + n * 8); let total = 0;
      for (let i = 0; i < n; i++) total += b.readUInt32BE(tp + 8 + i * 8);
      need(stsz0, 12);
      if (total !== b.readUInt32BE(stsz0.start + stsz0.header + 8)) throw new InvalidVideoError();
    }
  }
  if (find(t, "stz2")) throw new InvalidVideoError();                            // tabela compacta: não usada por celular; recusa
  const stsz = find(t, "stsz"); const stsc = find(t, "stsc"); const stco = find(t, "stco") ?? find(t, "co64");
  if (!stsz || !stsc || !stco) return null;
  need(stsz, 12); const zp = stsz.start + stsz.header; const fixed = b.readUInt32BE(zp + 4); const count = b.readUInt32BE(zp + 8);
  if (count > MAX_SAMPLES) throw new InvalidVideoError();
  if (!fixed) need(stsz, 12 + count * 4);
  need(stsc, 8); const cp = stsc.start + stsc.header; const runs = b.readUInt32BE(cp + 4); need(stsc, 8 + runs * 12);
  const wide = stco.type === "co64"; need(stco, 8); const op = stco.start + stco.header; const chunks = b.readUInt32BE(op + 4);
  if (chunks > MAX_CHUNKS || runs > MAX_CHUNKS) throw new InvalidVideoError();
  need(stco, 8 + chunks * (wide ? 8 : 4));
  const out: [number, number][] = [];
  let sample = 0;
  for (let ch = 1, run = 0; ch <= chunks && sample < count; ch++) {
    while (run + 1 < runs && b.readUInt32BE(cp + 8 + (run + 1) * 12) <= ch) run++;
    const per = runs ? b.readUInt32BE(cp + 8 + run * 12 + 4) : 0;
    const start = wide ? Number(b.readBigUInt64BE(op + 8 + (ch - 1) * 8)) : b.readUInt32BE(op + 8 + (ch - 1) * 4);
    // tamanho fixo: conta direto (sem laço por amostra — `count` não tem tabela que o limite: um arquivo forjado com bilhões travaria)
    const take = Math.min(per, count - sample); let len = 0;
    if (fixed) { len = fixed * take; sample += take; }
    else for (let k = 0; k < take; k++, sample++) len += b.readUInt32BE(zp + 12 + sample * 4);
    if (!len) continue;
    if (!mdats.some((m) => start >= m.start + m.header && start + len <= m.end)) throw new InvalidVideoError();
    out.push([start, start + len]);
  }
  return out;
}

/** Zera no mdat TUDO o que não é quadro das trilhas de vídeo mantidas (som, GPS, pedaço cortado sem reconverter, sobras). Uma varredura só. */
function keepOnly(b: Buffer, mdats: Box[], keep: [number, number][]) {
  keep.sort((x, y) => x[0] - y[0]);
  const ms = [...mdats].sort((x, y) => x.start - y.start);
  let k = 0;
  for (const m of ms) {
    let at = m.start + m.header;
    while (k < keep.length && keep[k][1] <= at) k++;
    for (let j = k; j < keep.length && keep[j][0] < m.end; j++) { const [s0, e0] = keep[j]; if (s0 > at) b.fill(0, at, s0); if (e0 > at) at = e0; }
    if (at < m.end) b.fill(0, at, m.end);
  }
}

function trackInfo(b: Buffer, trak: Box) {
  const children = kids(b, trak);
  const mdia = find(children, "mdia"); if (!mdia) throw new InvalidVideoError();
  const mdiaKids = kids(b, mdia);
  const hdlr = find(mdiaKids, "hdlr"); if (!hdlr) throw new InvalidVideoError();
  need(hdlr, 12);
  const handler = b.toString("latin1", hdlr.start + hdlr.header + 8, hdlr.start + hdlr.header + 12);
  const minf = find(mdiaKids, "minf"); const stbl = minf && find(kids(b, minf), "stbl") || undefined;
  if (handler !== "vide") return { handler, children, mdiaKids, stbl, format: "", width: 0, height: 0, trackMs: 0 };
  const stsd = stbl && find(kids(b, stbl), "stsd");
  if (!stsd) throw new InvalidVideoError();
  need(stsd, 16);
  const entry = stsd.start + stsd.header + 8;
  // TODAS as entradas de codec (revisão do PR 1, achado 7): uma 2ª entrada HEVC não passa escondida atrás da 1ª
  const entries = kids(b, stsd, 8);
  if (entries.length !== b.readUInt32BE(stsd.start + stsd.header + 4)) throw new InvalidVideoError();
  const odd = entries.find((e) => e.type !== entries[0].type);
  const format = odd && HEVC.has(odd.type) ? odd.type : odd ? "mixed" : entries[0].type;
  // tamanho de exibição: tkhd (16.16), girado pela matriz (vídeo em pé do celular); sem ele, o da amostra
  let width = 0; let height = 0;
  const tkhd = find(children, "tkhd");
  if (tkhd) {
    const p = tkhd.start + tkhd.header; const v1 = b[p] === 1; const m = p + (v1 ? 52 : 40); const wAt = p + (v1 ? 88 : 76);
    if (wAt + 8 <= tkhd.end) {
      width = b.readUInt32BE(wAt) >>> 16; height = b.readUInt32BE(wAt + 4) >>> 16;
      if (b.readInt32BE(m + 4) !== 0) [width, height] = [height, width];   // b ≠ 0: girado 90°/270°
    }
  }
  if ((!width || !height) && entry + 36 <= stsd.end) { width = b.readUInt16BE(entry + 32); height = b.readUInt16BE(entry + 34); }
  // duração DA TRILHA (mdhd): o mvhd pode dizer 30 s e a trilha ter 90 (revisão do #128)
  const mdhd = find(mdiaKids, "mdhd"); if (!mdhd) throw new InvalidVideoError();
  const mp = mdhd.start + mdhd.header; const m1 = b[mp] === 1; need(mdhd, m1 ? 32 : 20);
  const ts = b.readUInt32BE(mp + (m1 ? 20 : 12)); const du = m1 ? Number(b.readBigUInt64BE(mp + 24)) : b.readUInt32BE(mp + 16);
  if (!ts || !du || du === 0xffffffff) throw new InvalidVideoError();       // duração 0 também (revisão 2 do #128)
  return { handler, children, mdiaKids, stbl, format, width, height, trackMs: Math.round((du * 1000) / ts) };
}

export function inspectAndCleanMp4(input: Buffer, opts: { maxMs: number }): InspectedVideo {
  if (input.length < 16 || input.toString("latin1", 4, 8) !== "ftyp") throw new InvalidVideoError();
  const out = Buffer.from(input);                                           // a entrada nunca é alterada
  const top = boxes(out, 0, out.length);
  const ftyp = top[0];
  if (ftyp.type !== "ftyp" || ftyp.end - ftyp.start < 12 || !BRANDS.has(out.toString("latin1", ftyp.start + 8, ftyp.start + 12))) throw new InvalidVideoError();
  if (top.some((t) => t.type === "moof" || t.type === "mfra")) throw new InvalidVideoError("Vídeo em partes (fragmentado) não é aceito. Envie o vídeo como foi gravado.");
  const moovs = top.filter((t) => t.type === "moov");
  if (moovs.length !== 1 || !top.some((t) => t.type === "mdat")) throw new InvalidVideoError();
  for (const t of top) {
    if (!KEEP_TOP.has(t.type)) neutralize(out, t);
    else if (t.type === "free" || t.type === "skip" || t.type === "wide") out.fill(0, t.start + t.header, t.end);   // achado 8: nada escondido
  }
  const mdats = top.filter((t) => t.type === "mdat");
  if (mdats.length > MAX_MDATS) throw new InvalidVideoError();

  const moov = moovs[0]; const inMoov = kids(out, moov);
  if (find(inMoov, "mvex")) throw new InvalidVideoError("Vídeo em partes (fragmentado) não é aceito. Envie o vídeo como foi gravado.");
  const mvhd = find(inMoov, "mvhd"); if (!mvhd) throw new InvalidVideoError();
  const p = mvhd.start + mvhd.header; const v1 = out[p] === 1;
  need(mvhd, v1 ? 32 : 20);
  const timescale = out.readUInt32BE(p + (v1 ? 20 : 12));
  const duration = v1 ? Number(out.readBigUInt64BE(p + 24)) : out.readUInt32BE(p + 16);
  if (!timescale || !duration || duration === 0xffffffff) throw new InvalidVideoError();
  const durationMs = Math.round((duration * 1000) / timescale);
  if (durationMs < 1) throw new InvalidVideoError();                             // achado 6: o banco recusaria (erro genérico)
  zeroTimes(out, mvhd);
  if (durationMs > opts.maxMs) throw new InvalidVideoError(`O vídeo pode ter até ${Math.round(opts.maxMs / 1000)} s. Corte o vídeo e envie de novo.`);

  let video: { codec: "avc1" | "avc3"; width: number; height: number } | null = null;
  const keep: [number, number][] = [];
  for (const k of inMoov) {
    if (k.type === "mvhd" || k.type === "iods") continue;
    if (k.type !== "trak") { neutralize(out, k); continue; }                 // udta, meta, uuid e o que mais vier
    const t = trackInfo(out, k);
    if (t.handler !== "vide") { neutralize(out, k); continue; }              // som, GPS, legenda, timecode: fora (os bytes saem no keepOnly)
    if (HEVC.has(t.format)) throw new InvalidVideoError(HEVC_MESSAGE);
    if (t.format !== "avc1" && t.format !== "avc3") throw new InvalidVideoError("Só vídeo em H.264 (MP4) é aceito.");
    for (const c of t.children) if (c.type === "udta" || c.type === "meta" || c.type === "uuid") neutralize(out, c);
    for (const c of [find(t.children, "tkhd"), find(t.mdiaKids, "mdhd")]) if (c) zeroTimes(out, c);
    if (!t.width || !t.height || t.width > MAX_SIDE || t.height > MAX_SIDE) throw new InvalidVideoError();
    if (t.trackMs > opts.maxMs) throw new InvalidVideoError(`O vídeo pode ter até ${Math.round(opts.maxMs / 1000)} s. Corte o vídeo e envie de novo.`);
    const ranges = sampleRanges(out, t.stbl, mdats, true);
    if (!ranges) throw new InvalidVideoError();
    if (keep.length + ranges.length > MAX_CHUNKS) throw new InvalidVideoError();
    for (const r of ranges) keep.push(r);                                      // laço, não spread: muitos itens estouram a pilha
    video ??= { codec: t.format, width: t.width, height: t.height };
  }
  if (!video) throw new InvalidVideoError("O arquivo não tem imagem de vídeo.");
  keepOnly(out, mdats, keep);                                                 // revisão do #128 (M-2): no mdat, só os quadros usados
  return { data: out, durationMs, ...video };
}
