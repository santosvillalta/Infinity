import { describe, expect, it } from "vitest";
import { checkPdf, displayName, validateSupportFile } from "../attachment-validate";

const seg = (m: number, p: Buffer) => { const h = Buffer.alloc(4); h[0] = 0xff; h[1] = m; h.writeUInt16BE(p.length + 2, 2); return Buffer.concat([h, p]); };
const JPEG = Buffer.concat([Buffer.from([0xff, 0xd8]), seg(0xe0, Buffer.from("JFIF\0\x01\x01", "latin1")), seg(0xe1, Buffer.from("Exif\0\0GPS", "latin1")), seg(0xda, Buffer.from([1])), Buffer.from([0xff, 0xd9])]);
const pdf = (inner: string) => Buffer.from(`%PDF-1.4\n${inner}\n${" ".repeat(60)}\n%%EOF\n`, "latin1");

describe("anexos do atendimento — validação", () => {
  it("tipo pelo CONTEÚDO; extensão/tipo declarado só confirmam", () => {
    expect(validateSupportFile({ bytes: JPEG, name: "foto.JPEG", declaredType: "image/jpeg" }).type).toBe("image/jpeg");
    expect(validateSupportFile({ bytes: JPEG, name: "foto", declaredType: "" }).fileName).toBe("foto.jpg");
    expect(validateSupportFile({ bytes: pdf("1 0 obj << /Type /Catalog >> endobj"), name: "nf.pdf", declaredType: "application/pdf" }).type).toBe("application/pdf");
    expect(() => validateSupportFile({ bytes: JPEG, name: "foto.png" })).toThrow(/extensão/);
    expect(() => validateSupportFile({ bytes: JPEG, name: "foto.jpg", declaredType: "text/html" })).toThrow(/tipo do arquivo/);
    expect(() => validateSupportFile({ bytes: Buffer.from("<svg onload=alert(1)>"), name: "x.svg" })).toThrow(/não aceito/);
    expect(() => validateSupportFile({ bytes: Buffer.from("GIF89a..."), name: "x.gif" })).toThrow(/não aceito/);
    expect(() => validateSupportFile({ bytes: Buffer.alloc(0), name: "x.jpg" })).toThrow(/vazio/);
    expect(() => validateSupportFile({ bytes: Buffer.alloc(5 * 1024 * 1024 + 1, 1), name: "x.jpg" })).toThrow(/até 5 MB/);
  });

  it("imagem sai sem EXIF", () => {
    expect(validateSupportFile({ bytes: JPEG, name: "a.jpg" }).data.toString("latin1")).not.toContain("GPS");
  });

  it("PDF: recusa conteúdo ativo e arquivo truncado", () => {
    expect(() => checkPdf(pdf("<< /S /JavaScript /JS (x) >>"))).toThrow(/conteúdo ativo/);
    expect(() => checkPdf(pdf("<< /OpenAction 3 0 R >>"))).toThrow(/conteúdo ativo/);
    expect(() => checkPdf(pdf("<< /Type /EmbeddedFile >>"))).toThrow(/conteúdo ativo/);
    expect(() => checkPdf(pdf("<< /Launch (cmd.exe) >>"))).toThrow(/conteúdo ativo/);
    expect(() => checkPdf(Buffer.from(`%PDF-1.4\n${"x".repeat(100)}`, "latin1"))).toThrow(/incompleto/);
    expect(() => checkPdf(Buffer.from("MZ executável"))).toThrow(/inválido/);
  });

  it("nome só para exibir: sem caminho, sem marcação, sem bidi, curto, extensão do tipo real", () => {
    expect(displayName("..\\..\\windows\\system32\\evil.jpg", "jpg")).toBe("evil.jpg");
    expect(displayName("/etc/passwd", "pdf")).toBe("passwd.pdf");
    expect(displayName("fatura‮fdp.exe", "pdf")).toBe("faturafdp.pdf");
    expect(displayName('a"<b>|c*?.pdf', "pdf")).toBe("abc.pdf");
    expect(displayName("", "png")).toBe("anexo.png");
    expect(displayName("x".repeat(300) + ".jpg", "jpg").length).toBeLessThanOrEqual(80);
  });
});
