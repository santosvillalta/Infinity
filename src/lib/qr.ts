/**
 * QR CODE (ISO/IEC 18004, modelo 2) gerado no próprio servidor — B1 (R-02): o QR da ativação do 2FA leva o SEGREDO, então
 * nunca vai para serviço externo nem para biblioteca de terceiros. Escopo mínimo e suficiente: modo byte (UTF-8), nível de
 * correção M (~15%), versões 1–40, máscara escolhida pela penalidade da norma. Saída: matriz booleana (escuro = true) ou SVG.
 */

// códigos de correção por bloco e número de blocos, nível M, versões 1–40 (índice 0 sem uso) — tabela 9 da norma
const ECC_PER_BLOCK_M = [-1, 10, 16, 26, 18, 24, 16, 18, 22, 22, 26, 30, 22, 22, 24, 24, 28, 28, 26, 26, 26, 26, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28];
const BLOCKS_M = [-1, 1, 1, 1, 2, 2, 4, 4, 4, 5, 5, 5, 8, 9, 9, 10, 10, 11, 13, 14, 16, 17, 17, 18, 20, 21, 23, 25, 26, 28, 29, 31, 33, 35, 37, 38, 40, 43, 45, 47, 49];
const ECC_FORMAT_BITS_M = 0; // indicador do nível M nos bits de formato

/** Módulos de dados (após padrões de função) da versão — fórmula da norma. */
function rawDataModules(ver: number) {
  let r = (16 * ver + 128) * ver + 64;
  if (ver >= 2) {
    const align = Math.floor(ver / 7) + 2;
    r -= (25 * align - 10) * align - 55;
    if (ver >= 7) r -= 36;
  }
  return r;
}
const dataCodewords = (ver: number) => Math.floor(rawDataModules(ver) / 8) - ECC_PER_BLOCK_M[ver] * BLOCKS_M[ver];

function alignmentPositions(ver: number): number[] {
  if (ver === 1) return [];
  const count = Math.floor(ver / 7) + 2;
  const step = Math.floor((ver * 8 + count * 3 + 5) / (count * 4 - 4)) * 2;
  const out = [6];
  for (let pos = ver * 4 + 17 - 7; out.length < count; pos -= step) out.splice(1, 0, pos);
  return out;
}

// ---------------------------------------------------------------- Reed-Solomon sobre GF(256), polinômio 0x11D
function gfMul(x: number, y: number) {
  let z = 0;
  for (let i = 7; i >= 0; i--) { z = (z << 1) ^ ((z >>> 7) * 0x11d); z ^= ((y >>> i) & 1) * x; }
  return z & 0xff;
}
function rsDivisor(degree: number): number[] {
  const r = new Array<number>(degree).fill(0); r[degree - 1] = 1;
  let root = 1;
  for (let i = 0; i < degree; i++) {
    for (let j = 0; j < r.length; j++) { r[j] = gfMul(r[j], root); if (j + 1 < r.length) r[j] ^= r[j + 1]; }
    root = gfMul(root, 0x02);
  }
  return r;
}
function rsRemainder(data: number[], divisor: number[]): number[] {
  const r = new Array<number>(divisor.length).fill(0);
  for (const b of data) {
    const factor = b ^ (r.shift() as number); r.push(0);
    divisor.forEach((coef, i) => { r[i] ^= gfMul(coef, factor); });
  }
  return r;
}

// ---------------------------------------------------------------- codificação
function encodeCodewords(bytes: Uint8Array, ver: number): number[] {
  const capacityBits = dataCodewords(ver) * 8;
  const bits: number[] = [];
  const put = (val: number, len: number) => { for (let i = len - 1; i >= 0; i--) bits.push((val >>> i) & 1); };
  put(0b0100, 4);                                           // modo byte
  put(bytes.length, ver < 10 ? 8 : 16);                     // contagem de caracteres
  for (const b of bytes) put(b, 8);
  put(0, Math.min(4, capacityBits - bits.length));          // terminador
  put(0, (8 - (bits.length % 8)) % 8);                      // completa o byte
  for (let pad = 0xec; bits.length < capacityBits; pad ^= 0xec ^ 0x11) put(pad, 8);
  const data: number[] = [];
  for (let i = 0; i < bits.length; i += 8) data.push(bits.slice(i, i + 8).reduce((a, b) => (a << 1) | b, 0));

  // blocos (curtos primeiro), correção de cada um e intercalação
  const numBlocks = BLOCKS_M[ver]; const eccLen = ECC_PER_BLOCK_M[ver];
  const raw = Math.floor(rawDataModules(ver) / 8);
  const numShort = numBlocks - (raw % numBlocks);
  const shortLen = Math.floor(raw / numBlocks) - eccLen;    // dados por bloco curto
  const divisor = rsDivisor(eccLen);
  const blocks: { data: number[]; ecc: number[] }[] = [];
  for (let i = 0, k = 0; i < numBlocks; i++) {
    const len = shortLen + (i < numShort ? 0 : 1);
    const d = data.slice(k, k + len); k += len;
    blocks.push({ data: d, ecc: rsRemainder(d, divisor) });
  }
  const out: number[] = [];
  for (let i = 0; i <= shortLen; i++) for (const b of blocks) if (i < b.data.length) out.push(b.data[i]);
  for (let i = 0; i < eccLen; i++) for (const b of blocks) out.push(b.ecc[i]);
  return out;
}

// ---------------------------------------------------------------- montagem da matriz
type Grid = { size: number; dark: boolean[][]; fn: boolean[][] };
const newGrid = (size: number): Grid => ({ size, dark: Array.from({ length: size }, () => new Array<boolean>(size).fill(false)), fn: Array.from({ length: size }, () => new Array<boolean>(size).fill(false)) });
const setFn = (g: Grid, r: number, c: number, dark: boolean) => { g.dark[r][c] = dark; g.fn[r][c] = true; };

function drawFunctionPatterns(g: Grid, ver: number) {
  const n = g.size;
  for (let i = 0; i < n; i++) { setFn(g, 6, i, i % 2 === 0); setFn(g, i, 6, i % 2 === 0); }    // sincronismo
  for (const [r0, c0] of [[3, 3], [3, n - 4], [n - 4, 3]]) {                                     // posição + separador
    for (let dr = -4; dr <= 4; dr++) for (let dc = -4; dc <= 4; dc++) {
      const r = r0 + dr; const c = c0 + dc;
      if (r < 0 || r >= n || c < 0 || c >= n) continue;
      const d = Math.max(Math.abs(dr), Math.abs(dc));
      setFn(g, r, c, d !== 2 && d !== 4);
    }
  }
  const pos = alignmentPositions(ver);                                                          // alinhamento
  for (let i = 0; i < pos.length; i++) for (let j = 0; j < pos.length; j++) {
    if ((i === 0 && j === 0) || (i === 0 && j === pos.length - 1) || (i === pos.length - 1 && j === 0)) continue;
    for (let dr = -2; dr <= 2; dr++) for (let dc = -2; dc <= 2; dc++) setFn(g, pos[i] + dr, pos[j] + dc, Math.max(Math.abs(dr), Math.abs(dc)) !== 1);
  }
  drawFormat(g, 0);                                                                             // reserva (valor real depois)
  if (ver >= 7) {                                                                               // informação de versão
    let rem = ver; for (let i = 0; i < 12; i++) rem = (rem << 1) ^ ((rem >>> 11) * 0x1f25);
    const bits = (ver << 12) | rem;
    for (let i = 0; i < 18; i++) {
      const bit = ((bits >>> i) & 1) === 1; const a = n - 11 + (i % 3); const b = Math.floor(i / 3);
      setFn(g, b, a, bit); setFn(g, a, b, bit);
    }
  }
}

function drawFormat(g: Grid, mask: number) {
  const data = (ECC_FORMAT_BITS_M << 3) | mask;
  let rem = data; for (let i = 0; i < 10; i++) rem = (rem << 1) ^ ((rem >>> 9) * 0x537);
  const bits = ((data << 10) | rem) ^ 0x5412;
  const bit = (i: number) => ((bits >>> i) & 1) === 1;
  const n = g.size;
  for (let i = 0; i <= 5; i++) setFn(g, i, 8, bit(i));
  setFn(g, 7, 8, bit(6)); setFn(g, 8, 8, bit(7)); setFn(g, 8, 7, bit(8));
  for (let i = 9; i < 15; i++) setFn(g, 8, 14 - i, bit(i));
  for (let i = 0; i < 8; i++) setFn(g, 8, n - 1 - i, bit(i));
  for (let i = 8; i < 15; i++) setFn(g, n - 15 + i, 8, bit(i));
  setFn(g, n - 8, 8, true);                                                                     // módulo escuro
}

function drawCodewords(g: Grid, codewords: number[]) {
  const n = g.size; let i = 0; const total = codewords.length * 8;
  for (let right = n - 1; right >= 1; right -= 2) {
    if (right === 6) right = 5;                                                                 // pula a coluna do sincronismo
    for (let vert = 0; vert < n; vert++) {
      for (let j = 0; j < 2; j++) {
        const c = right - j;
        const upward = ((right + 1) & 2) === 0;
        const r = upward ? n - 1 - vert : vert;
        if (!g.fn[r][c] && i < total) { g.dark[r][c] = ((codewords[i >>> 3] >>> (7 - (i & 7))) & 1) === 1; i++; }
      }
    }
  }
}

const MASKS: ((r: number, c: number) => boolean)[] = [
  (r, c) => (r + c) % 2 === 0, (r) => r % 2 === 0, (_r, c) => c % 3 === 0, (r, c) => (r + c) % 3 === 0,
  (r, c) => (Math.floor(r / 2) + Math.floor(c / 3)) % 2 === 0, (r, c) => ((r * c) % 2) + ((r * c) % 3) === 0,
  (r, c) => (((r * c) % 2) + ((r * c) % 3)) % 2 === 0, (r, c) => (((r + c) % 2) + ((r * c) % 3)) % 2 === 0,
];
function applyMask(g: Grid, mask: number) {
  for (let r = 0; r < g.size; r++) for (let c = 0; c < g.size; c++) if (!g.fn[r][c] && MASKS[mask](r, c)) g.dark[r][c] = !g.dark[r][c];
}

/** Penalidade da norma (N1 sequências, N2 blocos 2×2, N3 padrão parecido com o de posição, N4 proporção de escuros). */
function penalty(m: boolean[][]): number {
  const n = m.length; let score = 0;
  const lines: boolean[][] = [...m, ...m[0].map((_, c) => m.map((row) => row[c]))];
  for (const line of lines) {
    let run = 1;
    for (let i = 1; i <= n; i++) {
      if (i < n && line[i] === line[i - 1]) run++;
      else { if (run >= 5) score += 3 + (run - 5); run = 1; }
    }
    const s = line.map((x) => (x ? "1" : "0")).join("");
    for (const pat of ["10111010000", "00001011101"]) for (let i = s.indexOf(pat); i >= 0; i = s.indexOf(pat, i + 1)) score += 40;
  }
  for (let r = 0; r < n - 1; r++) for (let c = 0; c < n - 1; c++) {
    const v = m[r][c]; if (v === m[r][c + 1] && v === m[r + 1][c] && v === m[r + 1][c + 1]) score += 3;
  }
  const dark = m.reduce((a, row) => a + row.filter(Boolean).length, 0);
  score += Math.floor(Math.abs((dark * 100) / (n * n) - 50) / 5) * 10;
  return score;
}

/** Matriz do QR (linhas × colunas; escuro = true), sem a zona de silêncio. Texto grande demais para a versão 40 → erro. */
export function qrMatrix(text: string): boolean[][] {
  const bytes = new TextEncoder().encode(text);
  let ver = 1;
  while (ver <= 40 && 4 + (ver < 10 ? 8 : 16) + bytes.length * 8 > dataCodewords(ver) * 8) ver++;
  if (ver > 40) throw new Error("texto grande demais para um QR code");
  const codewords = encodeCodewords(bytes, ver);
  let best: boolean[][] | null = null; let bestScore = Infinity;
  for (let mask = 0; mask < 8; mask++) {
    const g = newGrid(ver * 4 + 17);
    drawFunctionPatterns(g, ver);
    drawCodewords(g, codewords);
    applyMask(g, mask);
    drawFormat(g, mask);
    const s = penalty(g.dark);
    if (s < bestScore) { bestScore = s; best = g.dark; }
  }
  return best!;
}

/** SVG do QR com 4 módulos de zona de silêncio; `label` vira o nome acessível (o texto do QR não aparece no SVG). */
export function qrSvg(text: string, opts: { label: string; margin?: number }): string {
  const m = qrMatrix(text); const margin = opts.margin ?? 4; const size = m.length + margin * 2;
  let d = "";
  m.forEach((row, r) => row.forEach((dark, c) => { if (dark) d += `M${c + margin},${r + margin}h1v1h-1z`; }));
  const label = opts.label.replace(/[&<>"]/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[ch]!);
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${size} ${size}" role="img" aria-label="${label}" shape-rendering="crispEdges">`
    + `<rect width="${size}" height="${size}" fill="#ffffff"/><path d="${d}" fill="#000000"/></svg>`;
}
