/**
 * Ilustração do SINTOMA (página de Manutenção): painel de LED em pontos, com o defeito desenhado. Decorativa — não é foto de cliente nem
 * de trabalho real. Determinística (mesma figura no servidor e no navegador) e leve: 24 × 12 pontos.
 */
export type SymptomKind = "pixels" | "faded" | "black" | "lines";
const COLS = 24, ROWS = 12, CELL = 10;

function base(x: number, y: number): [number, number, number] {
  const t = y / ROWS;
  let c: [number, number, number] = [30 + 120 * t, 40 + 30 * t, 140 - 40 * t];               // céu em degradê
  if ((x - 17) ** 2 + (y - 4) ** 2 < 8) c = [255, 196, 60];                               // sol
  if (y >= 7 && y <= 9 && x >= 2 && x <= 13) c = x % 3 === 0 && y === 8 ? [230, 60, 80] : [245, 245, 240];  // faixa de texto
  if (y >= 10) c = [25, 150, 110];
  return c;
}
function pixel(kind: SymptomKind, x: number, y: number): [number, number, number] {
  const c = base(x, y); const hash = (x * 73 + y * 151) % 17;
  if (kind === "pixels" && (hash === 0 || hash === 5)) return [10, 10, 12];
  if (kind === "pixels" && x >= 8 && x < 12 && y >= 2 && y < 6) return [10, 10, 12];
  if (kind === "faded" && x >= 12) { const m = (c[0] + c[1] + c[2]) / 3; return [(c[0] + 2 * m) / 3 + 40, (c[1] + 2 * m) / 3 + 40, (c[2] + 2 * m) / 3 + 30]; }
  if (kind === "black" && ((x < 8 && y < 8) || (x >= 20 && y >= 6))) return [10, 10, 12];
  if (kind === "lines" && (x === 6 || x === 7)) return [255, 40, 200];
  if (kind === "lines" && y === 3) return [40, 255, 120];
  return c;
}

export function SymptomArt({ kind, className }: { kind: SymptomKind; className?: string }) {
  const dots = [];
  for (let y = 0; y < ROWS; y++) for (let x = 0; x < COLS; x++) {
    const [r, g, b] = pixel(kind, x, y);
    dots.push(<rect key={`${x}-${y}`} x={5 + x * CELL + 1.2} y={5 + y * CELL + 1.2} width={CELL - 2.4} height={CELL - 2.4} rx={2}
      fill={`rgb(${Math.min(255, Math.round(r))},${Math.min(255, Math.round(g))},${Math.min(255, Math.round(b))})`} />);
  }
  return (<svg viewBox={`0 0 ${COLS * CELL + 10} ${ROWS * CELL + 10}`} preserveAspectRatio="xMidYMid slice" className={className} aria-hidden="true" focusable="false">
    <rect width="100%" height="100%" fill="#0c0d10" />{dots}
  </svg>);
}
