import { describe, expect, it } from "vitest";
import { mediaFileResponse, parseRange } from "../media-range";

describe("Range de vídeo (o Safari do iPhone só toca com resposta 206)", () => {
  it("lê os formatos que o navegador manda", () => {
    expect(parseRange("bytes=0-1", 100)).toEqual({ start: 0, end: 1 });
    expect(parseRange("bytes=10-", 100)).toEqual({ start: 10, end: 99 });
    expect(parseRange("bytes=-20", 100)).toEqual({ start: 80, end: 99 });
    expect(parseRange("bytes=90-500", 100)).toEqual({ start: 90, end: 99 });
    expect(parseRange(null, 100)).toBeNull();
  });
  it("pedido impossível ou malformado", () => {
    expect(parseRange("bytes=100-", 100)).toBe("unsatisfiable");
    expect(parseRange("bytes=5-2", 100)).toBe("unsatisfiable");
    expect(parseRange("bytes=0-1,5-9", 100)).toBeNull();       // várias faixas: entrega o arquivo inteiro
    expect(parseRange("items=0-1", 100)).toBeNull();
    expect(parseRange("bytes=abc", 100)).toBeNull();
  });

  const file = Buffer.from("0123456789");
  const src = { size: file.length, read: async (s: number, e: number) => file.subarray(s, e + 1) };

  it("206 com Content-Range e só o pedaço; cabeçalhos de proteção sempre", async () => {
    const r = await mediaFileResponse(src, { contentType: "video/mp4", cacheControl: "private, no-store", range: "bytes=2-5" });
    expect(r.status).toBe(206);
    expect(r.headers.get("content-range")).toBe("bytes 2-5/10");
    expect(r.headers.get("content-length")).toBe("4");
    expect(Buffer.from(await r.arrayBuffer()).toString()).toBe("2345");
    expect(r.headers.get("x-content-type-options")).toBe("nosniff");
    expect(r.headers.get("content-security-policy")).toContain("sandbox");
    expect(r.headers.get("accept-ranges")).toBe("bytes");
  });
  it("200 inteiro sem Range; 416 fora do arquivo", async () => {
    const full = await mediaFileResponse(src, { contentType: "image/jpeg", cacheControl: "public, max-age=3600" });
    expect(full.status).toBe(200);
    expect(full.headers.get("content-type")).toBe("image/jpeg");
    expect(full.headers.get("cache-control")).toBe("public, max-age=3600");
    const bad = await mediaFileResponse(src, { contentType: "video/mp4", cacheControl: "private, no-store", range: "bytes=50-" });
    expect(bad.status).toBe(416);
    expect(bad.headers.get("content-range")).toBe("bytes */10");
  });
});
