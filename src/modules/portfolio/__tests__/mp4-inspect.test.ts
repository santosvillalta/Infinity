import { describe, expect, it } from "vitest";
import { InvalidVideoError, inspectAndCleanMp4 } from "../mp4-inspect";
import { box, ftyp, GPS, hdlr, mdat, mdhd, mvhd, phoneVideo, stsd, tkhd, trak, trakAt, trimmedVideo, videoWithAudioBytes, manyChunksVideo, manyMdats, videoWithStts } from "./mp4-fixture";

/** vídeo VÁLIDO (quadros no mdat) com caixas extras antes/depois do moov, no nível de cima */
function withTop(before: Buffer[], after: Buffer[]) {
  const moov = (at: number) => box("moov", mvhd(1000, 3000), trakAt("vide", "avc1", at, [16], { w: 32, h: 32 }));
  const at = Buffer.concat([ftyp(), ...before, moov(0), ...after]).length + 8;
  return Buffer.concat([ftyp(), ...before, moov(at), ...after, mdat(16)]);
}

const MAX = 60_000;
const types = (b: Buffer) => { const out: string[] = []; let i = 0; while (i + 8 <= b.length) { out.push(b.toString("latin1", i + 4, i + 8)); i += b.readUInt32BE(i); } return out; };

describe("vídeo dos Trabalhos: MP4/H.264 verificado caixa por caixa", () => {
  it("aceita o vídeo do celular: duração, tamanho e o mesmo comprimento (nada muda de lugar)", () => {
    const input = phoneVideo({ seconds: 12 });
    const r = inspectAndCleanMp4(input, { maxMs: MAX });
    expect(r).toMatchObject({ durationMs: 12_000, width: 640, height: 360, codec: "avc1" });
    expect(r.data.length).toBe(input.length);
    expect(types(r.data)).toEqual(["ftyp", "moov", "mdat"]);
  });

  it("tira a localização (©xyz em udta, meta do iPhone) e desativa a trilha de som — zerando os bytes", () => {
    const input = phoneVideo();
    expect(input.toString("latin1")).toContain(GPS);
    const r = inspectAndCleanMp4(input, { maxMs: MAX });
    const text = r.data.toString("latin1");
    expect(text).not.toContain(GPS);
    expect(text).not.toContain("com.apple.quicktime.location");
    expect(text).not.toContain("trak-note");
    expect(text).not.toContain("soun");
    expect(text).not.toContain("mp4a");
    expect(text).toContain("avc1");
    expect(inspectAndCleanMp4(r.data, { maxMs: MAX }).durationMs).toBe(12_000);   // o resultado continua válido
    expect(input.toString("latin1")).toContain(GPS);                                // a entrada não é alterada
  });

  it("aceita o invólucro do iPhone (.MOV com H.264) e o avc3", () => {
    expect(inspectAndCleanMp4(phoneVideo({ brand: "qt  " }), { maxMs: MAX }).codec).toBe("avc1");
    expect(inspectAndCleanMp4(phoneVideo({ format: "avc3" }), { maxMs: MAX }).codec).toBe("avc3");
  });

  it("recusa HEVC com a dica do 'Mais compatível'", () => {
    expect(() => inspectAndCleanMp4(phoneVideo({ format: "hvc1" }), { maxMs: MAX })).toThrow(/HEVC/);
    expect(() => inspectAndCleanMp4(phoneVideo({ format: "hev1" }), { maxMs: MAX })).toThrow(InvalidVideoError);
  });

  it("recusa vídeo acima de 60 s", () => {
    expect(() => inspectAndCleanMp4(phoneVideo({ seconds: 61 }), { maxMs: MAX })).toThrow(/60 s/);
    expect(inspectAndCleanMp4(phoneVideo({ seconds: 60 }), { maxMs: MAX }).durationMs).toBe(60_000);
  });

  it("recusa o que não é MP4 de verdade: truncado, sobra no fim, sem ftyp, sem vídeo, sem moov/mdat, fragmentado, duração zero", () => {
    const ok = phoneVideo();
    const bad: [string, Buffer][] = [
      ["truncado", ok.subarray(0, ok.length - 10)],
      ["sobra no fim", Buffer.concat([ok, Buffer.from("<script>")])],
      ["sem ftyp", ok.subarray(ftyp().length)],
      ["html renomeado", Buffer.from("<!doctype html><script>alert(1)</script>")],
      ["só som", Buffer.concat([ftyp(), box("moov", mvhd(1000, 5000), trak("soun", "mp4a")), mdat()])],
      ["sem mdat", Buffer.concat([ftyp(), box("moov", mvhd(1000, 5000), trak("vide", "avc1", 10, 10))])],
      ["dois moov", Buffer.concat([ftyp(), box("moov", mvhd(1000, 5000), trak("vide", "avc1", 10, 10)), box("moov", mvhd(1000, 5000)), mdat()])],
      ["fragmentado (moof)", Buffer.concat([ok, box("moof", Buffer.alloc(8))])],
      ["fragmentado (mvex)", Buffer.concat([ftyp(), box("moov", mvhd(1000, 5000), trak("vide", "avc1", 10, 10), box("mvex", Buffer.alloc(8))), mdat()])],
      ["duração zero", Buffer.concat([ftyp(), box("moov", mvhd(1000, 0), trak("vide", "avc1", 10, 10)), mdat()])],
      ["escala de tempo zero", Buffer.concat([ftyp(), box("moov", mvhd(0, 5000), trak("vide", "avc1", 10, 10)), mdat()])],
      ["marca desconhecida", phoneVideo({ brand: "XXXX" })],
      ["caixa com tamanho menor que o cabeçalho", Buffer.concat([ftyp(), Buffer.from([0, 0, 0, 4]), Buffer.from("moov", "latin1")])],
    ];
    for (const [name, b] of bad) expect(() => inspectAndCleanMp4(b, { maxMs: MAX }), name).toThrow(InvalidVideoError);
  });

  it("caixa de nível de cima desconhecida é zerada, não passa adiante", () => {
    const input = withTop([], [box("XYZW", Buffer.from("segredo", "latin1"))]);
    const r = inspectAndCleanMp4(input, { maxMs: MAX });
    expect(r.data.toString("latin1")).not.toContain("segredo");
    expect(types(r.data)).toEqual(["ftyp", "moov", "free", "mdat"]);
  });

  it("os BYTES do som (e de qualquer trilha que não é vídeo, como GPS de câmera de ação) são zerados; os do vídeo ficam", () => {
    const input = videoWithAudioBytes();
    expect(input.toString("latin1")).toContain("AUDIOAUDIO");
    const r = inspectAndCleanMp4(input, { maxMs: MAX });
    const out = r.data.toString("latin1");
    expect(out).not.toContain("AUDIO");
    expect(out).toContain("VIDEOVIDEOVIDEOV");
    expect(r.data.length).toBe(input.length);
  });

  it("data e hora da gravação (mvhd, tkhd, mdhd) zeradas", () => {
    const input = videoWithAudioBytes();
    const at = input.indexOf("mvhd", 0, "latin1") + 4;
    expect(input.readUInt32BE(at + 4)).toBe(0x7fffffff);
    const r = inspectAndCleanMp4(input, { maxMs: MAX });
    expect(r.data.readUInt32BE(at + 4)).toBe(0);
    expect(r.data.readUInt32BE(at + 8)).toBe(0);
  });

  it("toda entrada de codec é conferida (uma 2ª entrada HEVC não passa) e duração que arredonda para 0 é recusada", () => {
    const twoEntries = Buffer.concat([ftyp(), box("moov", mvhd(1000, 5000), box("trak", tkhd(10, 10), box("mdia", mdhd(1000, 5000), hdlr("vide"), box("minf", box("stbl", stsd("avc1", "hvc1")))))), mdat()]);
    expect(() => inspectAndCleanMp4(twoEntries, { maxMs: MAX })).toThrow(/HEVC/);
    const tiny = Buffer.concat([ftyp(), box("moov", mvhd(90000, 1), trak("vide", "avc1", 10, 10)), mdat()]);
    expect(() => inspectAndCleanMp4(tiny, { maxMs: MAX })).toThrow(InvalidVideoError);
    const huge = Buffer.concat([ftyp(), box("moov", mvhd(1000, 5000), trak("vide", "avc1", 30_000, 10)), mdat()]);
    expect(() => inspectAndCleanMp4(huge, { maxMs: MAX })).toThrow(InvalidVideoError);
  });

  it("caixas livres (free/skip/wide) não carregam nada: o conteúdo é zerado", () => {
    const input = withTop([box("free", Buffer.from("recado escondido", "latin1"))], []);
    expect(inspectAndCleanMp4(input, { maxMs: MAX }).data.toString("latin1")).not.toContain("recado");
  });

  it("tabela de amostras apontando para fora do mdat = recusado (não zera o vídeo nem o cabeçalho)", () => {
    const input = videoWithAudioBytes();
    const bad = Buffer.from(input); const co = bad.indexOf("stco", 0, "latin1");
    bad.writeUInt32BE(10, co + 12);                                             // o pedaço do VÍDEO "começa" dentro do ftyp
    expect(() => inspectAndCleanMp4(bad, { maxMs: MAX })).toThrow(InvalidVideoError);
  });

  it("tabela forjada com bilhões de amostras de tamanho fixo não trava o servidor", () => {
    const evil = Buffer.from(videoWithAudioBytes()); const sz = evil.indexOf("stsz", 0, "latin1");
    evil.writeUInt32BE(1, sz + 8); evil.writeUInt32BE(0xffffffff, sz + 12);     // tamanho fixo 1 byte, 4 bilhões de amostras
    const sc = evil.indexOf("stsc", 0, "latin1"); evil.writeUInt32BE(0xffffffff, sc + 16);
    const t0 = Date.now();
    expect(() => inspectAndCleanMp4(evil, { maxMs: MAX })).toThrow(InvalidVideoError);   // o trecho sai do mdat: recusado, na hora
    expect(Date.now() - t0).toBeLessThan(1000);
  });

  it("revisão do #128 (M-2): no mdat sobra SÓ o que a trilha de vídeo usa — quadros cortados (rosto, placa) e restos são zerados", () => {
    const input = trimmedVideo();
    expect(input.toString("latin1")).toContain("ROSTO-PLACA-CORTADO");
    const r = inspectAndCleanMp4(input, { maxMs: MAX });
    expect(r.data.toString("latin1")).not.toContain("ROSTO");
    expect(r.data.toString("latin1")).toContain("KEPTKEPTKEPTKEPT");
    expect(r.data.length).toBe(input.length);
  });

  it("trilha de vídeo sem tabela de quadros = recusado (não dá para saber o que guardar)", () => {
    const noTables = Buffer.concat([ftyp(), box("moov", mvhd(1000, 3000), trak("vide", "avc1", 32, 32)), mdat()]);
    expect(() => inspectAndCleanMp4(noTables, { maxMs: MAX })).toThrow(InvalidVideoError);
  });

  it("revisão do #128: os 60 s valem também pela TRILHA de vídeo (o mvhd pode mentir)", () => {
    expect(() => inspectAndCleanMp4(phoneVideo({ seconds: 30, trackSeconds: 90 }), { maxMs: MAX })).toThrow(/60 s/);
    const noMdhd = Buffer.from(phoneVideo()); const at = noMdhd.indexOf("mdhd", 0, "latin1"); noMdhd.write("xxxx", at, "latin1");
    expect(() => inspectAndCleanMp4(noMdhd, { maxMs: MAX })).toThrow(InvalidVideoError);

  });

  it("revisão do #128 (MÉDIA): 130 mil pedaços num arquivo de ~0,5 MB → recusado na hora (nunca estoura a pilha nem trava)", () => {
    const evil = manyChunksVideo(130_000);
    expect(evil.length).toBeLessThan(700_000);
    const t0 = Date.now();
    expect(() => inspectAndCleanMp4(evil, { maxMs: MAX })).toThrow(InvalidVideoError);
    expect(Date.now() - t0).toBeLessThan(1000);
  });

  it("muitas caixas mdat → recusado na hora", () => {
    const t0 = Date.now();
    expect(() => inspectAndCleanMp4(manyMdats(5000), { maxMs: MAX })).toThrow(InvalidVideoError);
    expect(Date.now() - t0).toBeLessThan(1000);
  });

  it("vídeo normal com milhares de quadros passa rápido", () => {
    const t0 = Date.now();
    expect(inspectAndCleanMp4(manyChunksVideo(5_000), { maxMs: MAX }).durationMs).toBe(5000);
    expect(Date.now() - t0).toBeLessThan(1000);
  });

  it("trilha de vídeo com duração 0, ou tabela de tempos que não bate com a de quadros → recusado", () => {
    const zero = Buffer.from(phoneVideo()); const at = zero.indexOf("mdhd", 0, "latin1");
    zero.writeUInt32BE(0, at + 4 + 4 + 4 + 4 + 4);                              // duração da trilha (após versão, criação, modificação, escala)
    expect(() => inspectAndCleanMp4(zero, { maxMs: MAX })).toThrow(InvalidVideoError);
    expect(inspectAndCleanMp4(videoWithStts(1), { maxMs: MAX }).durationMs).toBe(5000);
    expect(() => inspectAndCleanMp4(videoWithStts(7), { maxMs: MAX })).toThrow(InvalidVideoError);
  });

  it("entrada enorme e maliciosa não trava (laço de caixas termina)", () => {
    const evil = Buffer.concat([ftyp(), ...Array.from({ length: 20_000 }, () => box("free"))]);
    const t = Date.now();
    expect(() => inspectAndCleanMp4(evil, { maxMs: MAX })).toThrow(InvalidVideoError);
    expect(Date.now() - t).toBeLessThan(2000);
  });
});
