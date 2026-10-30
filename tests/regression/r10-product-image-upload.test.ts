/**
 * R-10 — foto de PRODUTO enviada pelo painel: rota `POST /api/painel/produtos/[id]/fotos` (Arquiteto 13; antes, a Server Action
 * `uploadImageAction`, que o Next corta em 1 MB — `tests/regression/arq13-product-photo-route.test.ts`).
 * Antes: o tipo vinha do `file.type` declarado pelo navegador; o conteúdo não era conferido e o EXIF (GPS de quem
 * fotografou) ia público. Depois: `sanitizeImage` (a mesma dos anexos de cliente) — tipo pelo conteúdo, estrutura
 * percorrida, metadados fora, extensão e Content-Type da chave pelo tipo DETECTADO.
 * Substituídos: o banco (só "o produto existe"), o service de produtos (só registra a foto) e o armazenamento (guarda em memória).
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({
  puts: [] as { key: string; body: Buffer; contentType: string }[],
  added: [] as { productId: string; url: string }[],
  permissions: ["products.write"] as string[],
}));
const PID = "00000000-0000-4000-8000-0000000010a1";
const user = () => ({ id: "00000000-0000-4000-8000-0000000010a2", email: "a@x", name: "a", roles: ["x"], permissions: h.permissions });

// o envio só pergunta ao banco se o produto existe; `Prisma` é importado por módulos vizinhos no carregamento
vi.mock("@/lib/db", async () => ({
  db: { product: { findFirst: async ({ where }: { where: { id: string } }) => (where.id === PID ? { id: PID } : null) } },
  Prisma: (await import("@/generated/prisma/client")).Prisma,
}));
vi.mock("@/modules/products/products.service", () => ({
  addImage: async (_u: unknown, productId: string, img: { url: string }) => { h.added.push({ productId, url: img.url }); return { id: "img" }; },
}));
vi.mock("@/modules/storage/storage.service", async (orig) => ({
  ...(await orig<typeof import("@/modules/storage/storage.service")>()),
  getFileStorage: () => ({ id: "local", put: async (key: string, body: Buffer, contentType: string) => { h.puts.push({ key, body, contentType }); return { url: `/uploads/${key}`, key }; }, delete: async () => undefined }),
}));

const { handleProductImageUpload } = await import("@/lib/product-image-upload-route");

/** envia pela rota (mesma origem, tamanho declarado) e devolve "msg=…" no sucesso ou "erro=<mensagem>" na recusa */
async function enviarPara(pid: string, ...files: File[]) {
  const fd = new FormData(); for (const f of files) fd.append("file", f);
  const r = new Request(`http://loja.test/api/painel/produtos/${pid}/fotos`, { method: "POST", body: fd });
  const hd = new Headers(r.headers); hd.set("host", "loja.test"); hd.set("origin", "http://loja.test");
  hd.set("content-length", String(files.reduce((s, f) => s + f.size, 0) + 1024));
  const res = await handleProductImageUpload(new Request(r.url, { method: "POST", headers: hd, body: r.body, duplex: "half" } as RequestInit), user() as never, pid);
  const body = (await res.json()) as { ok?: boolean; error?: string };
  return res.status === 200 ? "msg=ok" : `erro=${body.error}`;
}
const enviar = (...files: File[]) => enviarPara(PID, ...files);

const seg = (marker: number, payload: Buffer) => { const b = Buffer.alloc(4); b[0] = 0xff; b[1] = marker; b.writeUInt16BE(payload.length + 2, 2); return Buffer.concat([b, payload]); };
/** JPEG mínimo com APP1 EXIF trazendo coordenadas GPS e um comentário (COM). */
const jpegComGps = () => Buffer.concat([Buffer.from([0xff, 0xd8]), seg(0xe0, Buffer.from("JFIF\0\x01\x01", "latin1")),
  seg(0xe1, Buffer.from("Exif\0\0GPSLatitude=-23.5505;GPSLongitude=-46.6333", "latin1")), seg(0xfe, Buffer.from("Casa do fotografo")),
  seg(0xda, Buffer.from([1, 2, 3])), Buffer.from([0x11, 0x22, 0x33]), Buffer.from([0xff, 0xd9])]);
const PNG_SIG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const chunk = (type: string, data: Buffer) => { const l = Buffer.alloc(4); l.writeUInt32BE(data.length); return Buffer.concat([l, Buffer.from(type, "latin1"), data, Buffer.alloc(4)]); };
const png = () => Buffer.concat([PNG_SIG, chunk("IHDR", Buffer.from([0, 0, 0, 1, 0, 0, 0, 1, 8, 2, 0, 0, 0])), chunk("IDAT", Buffer.from([1, 2])), chunk("IEND", Buffer.alloc(0))]);

beforeEach(() => { h.puts.length = 0; h.added.length = 0; h.permissions = ["products.write"]; });

describe("R-10 — foto de produto: o tipo vem do conteúdo, não do navegador", () => {
  it("HTML renomeado para .jpg (e declarado image/jpeg) → recusado; nada gravado nem registrado", async () => {
    const html = new File(["<html><body><script>alert(document.cookie)</script></body></html>"], "foto.jpg", { type: "image/jpeg" });
    const url = await enviar(html);
    expect(url).toContain("erro=");
    expect(url).toContain("foto.jpg");
    expect(h.puts).toHaveLength(0);
    expect(h.added).toHaveLength(0);
  });

  it("duas fotos no mesmo envio (uma boa e uma falsa) → recusado antes de gravar qualquer arquivo (uma por envio)", async () => {
    const boa = new File([png()], "boa.png", { type: "image/png" });
    const falsa = new File(["%PDF-1.7 nao sou foto"], "falsa.webp", { type: "image/webp" });
    expect(await enviar(boa, falsa)).toContain("erro=");
    expect(h.puts).toHaveLength(0);
  });

  it("foto com GPS no EXIF → gravada SEM o EXIF, o GPS e o comentário", async () => {
    const url = await enviar(new File([jpegComGps()], "obra.jpg", { type: "image/jpeg" }));
    expect(url).toContain("msg=");
    expect(h.puts).toHaveLength(1);
    const gravado = h.puts[0].body.toString("latin1");
    expect(gravado.includes("GPS")).toBe(false);
    expect(gravado.includes("Exif")).toBe(false);
    expect(gravado.includes("Casa do fotografo")).toBe(false);
    expect(gravado.includes("JFIF")).toBe(true);   // a imagem em si continua
    expect(h.added).toEqual([{ productId: PID, url: `/uploads/${h.puts[0].key}` }]);
  });

  it("PNG declarado como image/jpeg → aceito, mas a chave e o Content-Type seguem o tipo DETECTADO (png)", async () => {
    await enviar(new File([png()], "trocado.jpg", { type: "image/jpeg" }));
    expect(h.puts).toHaveLength(1);
    expect(h.puts[0].key).toMatch(new RegExp(`^products/${PID}/[0-9a-f-]{36}\\.png$`));
    expect(h.puts[0].contentType).toBe("image/png");
  });

  it("foto válida com tipo declarado vazio (navegador não soube dizer) → aceita pelo conteúdo", async () => {
    await enviar(new File([jpegComGps()], "sem-tipo", { type: "" }));
    expect(h.puts).toHaveLength(1);
    expect(h.puts[0].key.endsWith(".jpg")).toBe(true);
    expect(h.puts[0].contentType).toBe("image/jpeg");
  });

  it("acima de 5 MB → recusado pelo tamanho, nada gravado", async () => {
    const grande = Buffer.concat([jpegComGps(), Buffer.alloc(5 * 1024 * 1024)]);
    expect(await enviar(new File([grande], "grande.jpg", { type: "image/jpeg" }))).toContain("mais de 5 MB");
    expect(h.puts).toHaveLength(0);
  });
});

describe("R-10 (revisão independente) — nada é gravado antes da permissão e do produto válido", () => {
  it("sessão SEM products.write (ex.: financeiro) chamando a rota direto → recusa e NENHUM arquivo gravado", async () => {
    h.permissions = ["orders.read"];
    const url = await enviar(new File([png()], "boa.png", { type: "image/png" }));
    expect(url).toContain("erro=Sem permissão");
    expect(h.puts).toHaveLength(0);
  });
  it("`$id` que não é um id de produto (prefixo de caminho) → recusa e NENHUM arquivo gravado", async () => {
    for (const pid of ["../../outra-pasta", "x/y", ""]) expect(await enviarPara(pid, new File([png()], "boa.png", { type: "image/png" }))).toContain("erro=");
    expect(h.puts).toHaveLength(0);
  });
});

describe("R-10 (revisão independente) — JPEG com dados depois do fim da imagem", () => {
  it("2ª imagem com GPS ou vídeo emendados depois do EOI (fotos de celular) → gravada só a 1ª imagem, sem GPS", async () => {
    const emendado = Buffer.concat([jpegComGps(), jpegComGps(), Buffer.from("\0\0\0\x18ftypmp42 GPS do video", "latin1")]);
    await enviar(new File([emendado], "celular.jpg", { type: "image/jpeg" }));
    expect(h.puts).toHaveLength(1);
    const gravado = h.puts[0].body.toString("latin1");
    expect(gravado.includes("GPS")).toBe(false);
    expect(gravado.includes("ftyp")).toBe(false);
  });
});

describe("R-10 (revisão do #126) — dimensões", () => {
  it("PNG de 13000 px de largura → recusado com o motivo (até 12000 px por lado), nada gravado", async () => {
    const ih = Buffer.from([0, 0, 0x32, 0xc8, 0, 0, 0, 1, 8, 2, 0, 0, 0]);   // 13000 × 1
    const grande = Buffer.concat([PNG_SIG, chunk("IHDR", ih), chunk("IDAT", Buffer.from([1, 2])), chunk("IEND", Buffer.alloc(0))]);
    const url = await enviar(new File([grande], "panorama.png", { type: "image/png" }));
    expect(url).toContain("erro=“panorama.png”");
    expect(url).toContain("12000 px");
    expect(h.puts).toHaveLength(0);
  });
});
