/**
 * Gera o VÍDEO DE EXEMPLO do E2E de Trabalhos (`tests/fixtures/trabalhos/exemplo-h264.mp4`) — desenho, nunca filmagem de cliente.
 * Rodar só quando precisar trocar o arquivo (o resultado fica no repositório; o CI não roda isto):
 *   pnpm tsx --tsconfig tsconfig.json scripts/e2e/make-portfolio-video.ts
 * Precisa do Google Chrome instalado (o Chromium do Playwright não tem H.264). O Chrome CODIFICA os quadros (WebCodecs, H.264
 * baseline) e este script monta um MP4 "normal" (não fragmentado, `moov` antes do `mdat`), como o de um celular, sem som e sem metadados.
 * Conteúdo: 1,2 s de tela PRETA (como vídeo que começa escuro) e depois um painel de LED desenhado com o selo amarelo "EXEMPLO" —
 * é o que prova que a capa automática pula o quadro preto.
 */
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { chromium } from "@playwright/test";

const W = 480, H = 360, FPS = 30, FRAMES = 75;                    // 2,5 s
const OUT = path.resolve("tests/fixtures/trabalhos/exemplo-h264.mp4");

type Encoded = { description: number[]; chunks: { data: number[]; key: boolean }[] };

async function encode(): Promise<Encoded> {
  const browser = await chromium.launch({ channel: "chrome" });
  try {
    const page = await browser.newPage();
    // WebCodecs só existe em página "segura" (https): uma página vazia servida pelo próprio Playwright, sem rede
    await page.route("https://video.exemplo.test/", (r) => r.fulfill({ contentType: "text/html", body: "<!doctype html><title>video</title>" }));
    await page.goto("https://video.exemplo.test/");
    await page.evaluate("window.__name = (f) => f");               // o tsx (esbuild) põe __name(...) nas funções enviadas à página
    return await page.evaluate(async ({ W, H, FPS, FRAMES }) => {
      const chunks: { data: number[]; key: boolean }[] = []; let description: number[] = [];
      const enc = new VideoEncoder({
        output: (c, meta) => { const d = new Uint8Array(c.byteLength); c.copyTo(d); chunks.push({ data: [...d], key: c.type === "key" });
          if (meta?.decoderConfig?.description) description = [...new Uint8Array(meta.decoderConfig.description as ArrayBuffer)]; },
        error: (e) => { throw e; },
      });
      enc.configure({ codec: "avc1.42E01E", width: W, height: H, bitrate: 150_000, framerate: FPS, avc: { format: "avc" } });
      const canvas = new OffscreenCanvas(W, H); const g = canvas.getContext("2d")!;
      for (let i = 0; i < FRAMES; i++) {
        g.fillStyle = "#000"; g.fillRect(0, 0, W, H);
        if (i >= 36) {                                                 // 1,2 s de preto
          g.fillStyle = "#1b1e24"; g.fillRect(40, 50, W - 80, H - 100);
          for (let y = 0; y < 8; y++) for (let x = 0; x < 12; x++) {
            g.fillStyle = `hsl(${(x * 30 + y * 12 + i * 4) % 360} 85% 55%)`; g.fillRect(56 + x * 31, 66 + y * 27, 24, 20);
          }
          g.fillStyle = "#facc15"; g.fillRect(W - 170, 14, 156, 40);
          g.fillStyle = "#111"; g.font = "bold 26px sans-serif"; g.fillText("EXEMPLO", W - 160, 44);
        }
        const frame = new VideoFrame(canvas, { timestamp: Math.round((i * 1e6) / FPS), duration: Math.round(1e6 / FPS) });
        enc.encode(frame, { keyFrame: i % FPS === 0 }); frame.close();
      }
      await enc.flush(); enc.close();
      return { description, chunks };
    }, { W, H, FPS, FRAMES });
  } finally { await browser.close(); }
}

const u32 = (n: number) => { const b = Buffer.alloc(4); b.writeUInt32BE(n >>> 0); return b; };
const u16 = (n: number) => { const b = Buffer.alloc(2); b.writeUInt16BE(n); return b; };
const box = (type: string, ...parts: Buffer[]) => { const body = Buffer.concat(parts); return Buffer.concat([u32(8 + body.length), Buffer.from(type, "latin1"), body]); };
const full = (type: string, ...parts: Buffer[]) => box(type, u32(0), ...parts);
const MATRIX = Buffer.concat([u32(0x10000), u32(0), u32(0), u32(0), u32(0x10000), u32(0), u32(0), u32(0), u32(0x40000000)]);

function mux({ description, chunks }: Encoded): Buffer {
  if (!description.length || chunks.length !== FRAMES) throw new Error("o Chrome não codificou o vídeo");
  const sizes = chunks.map((c) => c.data.length); const ms = Math.round((FRAMES * 1000) / FPS);
  const ftyp = box("ftyp", Buffer.from("isom", "latin1"), u32(512), Buffer.from("isomiso2avc1mp41", "latin1"));
  const moovWith = (offset: number) => box("moov",
    full("mvhd", u32(0), u32(0), u32(1000), u32(ms), u32(0x10000), u16(0x100), Buffer.alloc(10), MATRIX, Buffer.alloc(24), u32(2)),
    box("trak",
      box("tkhd", Buffer.from([0, 0, 0, 3]), u32(0), u32(0), u32(1), u32(0), u32(ms), Buffer.alloc(8), u16(0), u16(0), u16(0), u16(0), MATRIX, u32(W << 16), u32(H << 16)),
      box("mdia",
        full("mdhd", u32(0), u32(0), u32(FPS), u32(FRAMES), u16(0x55c4), u16(0)),
        full("hdlr", u32(0), Buffer.from("vide", "latin1"), Buffer.alloc(12), Buffer.from("Video\0", "latin1")),
        box("minf",
          box("vmhd", Buffer.from([0, 0, 0, 1]), Buffer.alloc(8)),
          box("dinf", full("dref", u32(1), box("url ", Buffer.from([0, 0, 0, 1])))),
          box("stbl",
            full("stsd", u32(1), box("avc1", Buffer.alloc(6), u16(1), Buffer.alloc(16), u16(W), u16(H), u32(0x480000), u32(0x480000), u32(0), u16(1),
              Buffer.alloc(32), u16(0x18), u16(0xffff), box("avcC", Buffer.from(description)))),
            full("stts", u32(1), u32(FRAMES), u32(1)),
            full("stss", u32(chunks.filter((c) => c.key).length), ...chunks.flatMap((c, i) => (c.key ? [u32(i + 1)] : []))),
            full("stsc", u32(1), u32(1), u32(FRAMES), u32(1)),
            full("stsz", u32(0), u32(FRAMES), ...sizes.map(u32)),
            full("stco", u32(1), u32(offset)))))));
  const moovSize = moovWith(0).length;
  const mdat = box("mdat", ...chunks.map((c) => Buffer.from(c.data)));
  return Buffer.concat([ftyp, moovWith(ftyp.length + moovSize + 8), mdat]);
}

void encode().then((e) => {
  const file = mux(e);
  mkdirSync(path.dirname(OUT), { recursive: true });
  writeFileSync(OUT, file);
  console.log(`${OUT}: ${file.length} bytes`);
});
