/**
 * R-10 — foto de PRODUTO enviada pelo painel (`uploadImageAction`), como o Next chama a Server Action.
 * Antes: o tipo vinha do `file.type` declarado pelo navegador; o conteúdo não era conferido e o EXIF (GPS de quem
 * fotografou) ia público. Depois: `sanitizeImage` (a mesma dos anexos de cliente) — tipo pelo conteúdo, estrutura
 * percorrida, metadados fora, extensão e Content-Type da chave pelo tipo DETECTADO.
 * Substituídos: `next/*`, a sessão, o banco, o service de produtos (só registra a foto) e o armazenamento (guarda em memória).
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({
  puts: [] as { key: string; body: Buffer; contentType: string }[],
  added: [] as { productId: string; url: string }[],
}));
const PID = "00000000-0000-4000-8000-0000000010a1";
const admin = { id: "00000000-0000-4000-8000-0000000010a2", email: "a@x", name: "a", roles: ["admin"], permissions: ["products.write"] };

vi.mock("next/cache", () => ({ revalidatePath: () => undefined }));
vi.mock("next/navigation", () => ({ redirect: (to: string) => { throw Object.assign(new Error("NEXT_REDIRECT"), { digest: `NEXT_REDIRECT;replace;${to};307;` }); } }));
vi.mock("@/lib/auth", () => ({ currentUser: async () => admin }));
// o envio não consulta o banco (roda sem DATABASE_URL); `Prisma` é importado por módulos vizinhos no carregamento
vi.mock("@/lib/db", async () => ({ db: {}, Prisma: (await import("@/generated/prisma/client")).Prisma }));
vi.mock("@/modules/products/products.service", () => ({
  addImage: async (_u: unknown, productId: string, img: { url: string }) => { h.added.push({ productId, url: img.url }); return { id: "img" }; },
}));
vi.mock("@/modules/storage/storage.service", async (orig) => ({
  ...(await orig<typeof import("@/modules/storage/storage.service")>()),
  getFileStorage: () => ({ id: "local", put: async (key: string, body: Buffer, contentType: string) => { h.puts.push({ key, body, contentType }); return { url: `/uploads/${key}`, key }; }, delete: async () => undefined }),
}));

const { uploadImageAction } = await import("@/app/(admin)/admin/produtos/actions");

/** roda a action e devolve a URL do redirect (toda ação do painel termina em redirect) */
const redirectOf = async (p: Promise<unknown>) => { try { await p; return ""; } catch (e) { return decodeURIComponent((String((e as { digest?: string }).digest ?? "").split(";")[2] ?? "").replace(/\+/g, " ")); } };
const enviar = (...files: File[]) => { const fd = new FormData(); fd.set("$id", PID); for (const f of files) fd.append("file", f); return redirectOf(uploadImageAction(fd)); };

const seg = (marker: number, payload: Buffer) => { const b = Buffer.alloc(4); b[0] = 0xff; b[1] = marker; b.writeUInt16BE(payload.length + 2, 2); return Buffer.concat([b, payload]); };
/** JPEG mínimo com APP1 EXIF trazendo coordenadas GPS e um comentário (COM). */
const jpegComGps = () => Buffer.concat([Buffer.from([0xff, 0xd8]), seg(0xe0, Buffer.from("JFIF\0\x01\x01", "latin1")),
  seg(0xe1, Buffer.from("Exif\0\0GPSLatitude=-23.5505;GPSLongitude=-46.6333", "latin1")), seg(0xfe, Buffer.from("Casa do fotografo")),
  seg(0xda, Buffer.from([1, 2, 3])), Buffer.from([0x11, 0x22, 0x33]), Buffer.from([0xff, 0xd9])]);
const PNG_SIG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const chunk = (type: string, data: Buffer) => { const l = Buffer.alloc(4); l.writeUInt32BE(data.length); return Buffer.concat([l, Buffer.from(type, "latin1"), data, Buffer.alloc(4)]); };
const png = () => Buffer.concat([PNG_SIG, chunk("IHDR", Buffer.alloc(13)), chunk("IDAT", Buffer.from([1, 2])), chunk("IEND", Buffer.alloc(0))]);

beforeEach(() => { h.puts.length = 0; h.added.length = 0; });

describe("R-10 — foto de produto: o tipo vem do conteúdo, não do navegador", () => {
  it("HTML renomeado para .jpg (e declarado image/jpeg) → recusado; nada gravado nem registrado", async () => {
    const html = new File(["<html><body><script>alert(document.cookie)</script></body></html>"], "foto.jpg", { type: "image/jpeg" });
    const url = await enviar(html);
    expect(url).toContain(`/admin/produtos/${PID}?aba=fotos`);
    expect(url).toContain("erro=");
    expect(url).toContain("foto.jpg");
    expect(h.puts).toHaveLength(0);
    expect(h.added).toHaveLength(0);
  });

  it("lote com uma foto boa e uma falsa → recusa o lote inteiro antes de gravar qualquer arquivo", async () => {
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
