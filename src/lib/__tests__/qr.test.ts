/**
 * B1 (R-02) — QR code gerado NO SERVIDOR para a ativação do 2FA (o segredo nunca vai a serviço externo). Confere a estrutura
 * da ISO/IEC 18004 que o leitor do celular usa para achar e decodificar: tamanho por versão, padrões de posição, faixas de
 * sincronismo, módulo escuro, informação de formato (nível M + máscara, com BCH válido, nas duas cópias) e de versão (v ≥ 7).
 * A leitura real por decodificador externo fica na evidência (docs/evidence/admin-2fa/).
 */
import { describe, expect, it } from "vitest";
import { qrMatrix, qrSvg } from "../qr";

const URI = "otpauth://totp/Infinity%20Technology:dono%40exemplo.com?secret=JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP&issuer=Infinity%20Technology&algorithm=SHA1&digits=6&period=30";

/** 15 bits de formato válidos (BCH(15,5) com a máscara 0x5412), calculados aqui de forma independente. */
function validFormats(): Map<number, { ecc: number; mask: number }> {
  const out = new Map<number, { ecc: number; mask: number }>();
  for (let data = 0; data < 32; data++) {
    let rem = data << 10;
    for (let i = 14; i >= 10; i--) if ((rem >> i) & 1) rem ^= 0x537 << (i - 10);
    out.set(((data << 10) | rem) ^ 0x5412, { ecc: data >> 3, mask: data & 7 });
  }
  return out;
}

function finderOk(m: boolean[][], r0: number, c0: number) {
  for (let r = 0; r < 7; r++) for (let c = 0; c < 7; c++) {
    const ring = Math.max(Math.abs(r - 3), Math.abs(c - 3));
    if (m[r0 + r][c0 + c] !== (ring !== 2)) return false;    // 3×3 escuro, anel claro, borda escura
  }
  return true;
}

describe("QR code (modo byte, correção M)", () => {
  it("versão pelo tamanho do texto: curto = versão 1 (21×21); o otpauth:// de 158 caracteres = versão 9 (53×53)", () => {
    expect(qrMatrix("HELLO")).toHaveLength(21);
    const m = qrMatrix(URI);
    expect(URI.length).toBe(158);                                       // > 152 (capacidade da versão 8, nível M) e ≤ 180 (versão 9)
    expect(m).toHaveLength(53);
    expect(m.every((row) => row.length === 53)).toBe(true);
    expect(qrMatrix("x".repeat(152))).toHaveLength(49);                 // limite exato da versão 8
    expect(qrMatrix("x".repeat(153))).toHaveLength(53);
  });

  it("padrões de posição nos três cantos, faixas de sincronismo e módulo escuro", () => {
    for (const text of ["HELLO", URI]) {
      const m = qrMatrix(text); const n = m.length; const v = (n - 17) / 4;
      expect(finderOk(m, 0, 0) && finderOk(m, 0, n - 7) && finderOk(m, n - 7, 0)).toBe(true);
      for (let i = 8; i < n - 8; i++) { expect(m[6][i]).toBe(i % 2 === 0); expect(m[i][6]).toBe(i % 2 === 0); }
      expect(m[4 * v + 9][8]).toBe(true);
    }
  });

  it("informação de formato: nível M, BCH válido e as duas cópias iguais", () => {
    const formats = validFormats();
    for (const text of ["HELLO", URI, "a".repeat(60)]) {
      const m = qrMatrix(text); const n = m.length;
      // cópia 1 (ao redor do canto superior esquerdo): bits 14…0
      const a = [...[0, 1, 2, 3, 4, 5, 7, 8].map((c) => m[8][c]), ...[7, 5, 4, 3, 2, 1, 0].map((r) => m[r][8])];
      // cópia 2: coluna 8 de baixo para cima (bits 14…8) e linha 8 à direita (bits 7…0)
      const b = [...[1, 2, 3, 4, 5, 6, 7].map((k) => m[n - k][8]), ...[8, 7, 6, 5, 4, 3, 2, 1].map((k) => m[8][n - k])];
      const bits = (xs: boolean[]) => xs.reduce((acc, x) => (acc << 1) | (x ? 1 : 0), 0);
      expect(bits(a)).toBe(bits(b));
      const f = formats.get(bits(a));
      expect(f, `formato inválido em ${text.slice(0, 10)}`).toBeDefined();
      expect(f!.ecc).toBe(0b00);                                         // M = 00
    }
  });

  it("informação de versão (v ≥ 7): 18 bits com BCH(18,6) válido e a versão certa, nas duas cópias", () => {
    const m = qrMatrix(URI); const n = m.length; const v = (n - 17) / 4;
    let rem = v; for (let i = 0; i < 12; i++) rem = (rem << 1) ^ ((rem >> 11) * 0x1f25);
    const esperado = (v << 12) | rem;
    for (let i = 0; i < 18; i++) {
      const bit = ((esperado >> i) & 1) === 1;
      const a = n - 11 + (i % 3); const b = Math.floor(i / 3);
      expect(m[b][a], `bit ${i} (canto superior direito)`).toBe(bit);
      expect(m[a][b], `bit ${i} (canto inferior esquerdo)`).toBe(bit);
    }
  });

  it("determinístico (mesmo texto, mesma matriz) e muda com o texto", () => {
    expect(qrMatrix(URI)).toEqual(qrMatrix(URI));
    expect(qrMatrix(URI)).not.toEqual(qrMatrix(URI.replace("JBSW", "KBSW")));
  });

  it("texto acima da capacidade da versão 40 (nível M: 2331 bytes) é recusado", () => {
    expect(qrMatrix("x".repeat(2331))).toHaveLength(177);
    expect(() => qrMatrix("x".repeat(2332))).toThrow();
  });

  it("SVG: só a matriz, com rótulo acessível e zona de silêncio; nunca o texto do QR fora do rótulo", () => {
    const svg = qrSvg(URI, { label: "QR code para o aplicativo autenticador" });
    expect(svg.startsWith("<svg")).toBe(true);
    expect(svg).toContain('role="img"');
    expect(svg).toContain('aria-label="QR code para o aplicativo autenticador"');
    expect(svg).toContain(`viewBox="0 0 ${53 + 8} ${53 + 8}"`);   // 4 módulos de margem de cada lado
    expect(svg).not.toContain("JBSWY3DP");                          // o segredo não vai em texto no SVG
  });
});
