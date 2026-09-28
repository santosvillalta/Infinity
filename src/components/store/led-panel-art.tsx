/** Ilustração decorativa: um módulo de LED genérico. `diagnostic` mostra uma região apagada em "diagnóstico".
 *  Não representa produto, cliente ou trabalho real. `id` precisa ser único na página (gradientes/clip do SVG).
 *  `compact` usa menos pixels (miniaturas): menos nós no DOM. */
const BOARD = { x: 10, y: 22, w: 420, h: 262 };
const glow = (c: number, r: number) => 0.3 + 0.62 * (0.5 + 0.5 * Math.sin(c * 0.42 - r * 0.36));

export function LedPanelArt({ id, diagnostic = false, compact = false, label = true, className }:
  { id: string; diagnostic?: boolean; compact?: boolean; label?: boolean; className?: string }) {
  const cols = compact ? 12 : 18, rows = compact ? 7 : 10;
  const pitch = Math.min((BOARD.w - 46) / (cols - 1), (BOARD.h - 64) / (rows - 1)), size = pitch * 0.6;
  const x0 = BOARD.x + (BOARD.w - (cols - 1) * pitch) / 2, y0 = BOARD.y + (BOARD.h - (rows - 1) * pitch) / 2;
  const d = { c0: Math.round(cols * 0.61), r0: Math.round(rows * 0.3) };
  const isDefect = (c: number, r: number) => c >= d.c0 && c <= d.c0 + 2 && r >= d.r0 && r <= d.r0 + 2;

  const pixels = [];
  for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
    const off = diagnostic && isDefect(c, r);
    pixels.push(<rect key={`${c}-${r}`} x={x0 + c * pitch - size / 2} y={y0 + r * pitch - size / 2} width={size} height={size} rx={size * 0.27}
      fill={off ? "#6b707a" : "#f6f2e9"} opacity={off ? 0.1 : Number(glow(c * 18 / cols, r * 10 / rows).toFixed(3))} />);
  }
  const ring = { x: x0 + d.c0 * pitch - pitch / 2 - 3, y: y0 + d.r0 * pitch - pitch / 2 - 3, w: 3 * pitch + 6, h: 3 * pitch + 6 };
  const rgb = `${id}-rgb`, scan = `${id}-scan`, clip = `${id}-clip`;

  return (<svg viewBox="0 0 440 300" className={className} aria-hidden="true" focusable="false">
    <defs>
      <linearGradient id={rgb} x1="0" x2="1" y1="0" y2="0"><stop offset="0" stopColor="var(--st-r)" /><stop offset="0.5" stopColor="var(--st-g)" /><stop offset="1" stopColor="var(--st-b)" /></linearGradient>
      <linearGradient id={scan} x1="0" x2="1" y1="0" y2="0"><stop offset="0" stopColor="#fff" stopOpacity="0" /><stop offset="0.5" stopColor="#fff" stopOpacity="0.14" /><stop offset="1" stopColor="#fff" stopOpacity="0" /></linearGradient>
      <clipPath id={clip}><rect x={BOARD.x} y={BOARD.y} width={BOARD.w} height={BOARD.h} rx={18} /></clipPath>
    </defs>
    <rect x={BOARD.x + 6} y={BOARD.y + 12} width={BOARD.w - 12} height={BOARD.h} rx={18} fill="#000" opacity="0.12" />
    <rect x={BOARD.x} y={BOARD.y} width={BOARD.w} height={BOARD.h} rx={18} fill="#1a1c21" />
    <rect x={BOARD.x + 0.5} y={BOARD.y + 0.5} width={BOARD.w - 1} height={BOARD.h - 1} rx={17.5} fill="none" stroke="#2c2f36" />
    <g clipPath={`url(#${clip})`}>
      {pixels}
      {!compact && <rect className="st-scan" x={-40} y={BOARD.y} width={130} height={BOARD.h} fill={`url(#${scan})`} />}
    </g>
    {diagnostic && <>
      <rect className={compact ? undefined : "st-pulse"} x={ring.x} y={ring.y} width={ring.w} height={ring.h} rx={8} fill="none" stroke={`url(#${rgb})`} strokeWidth={compact ? 3 : 2} strokeDasharray="6 5" />
      {label && <g transform={`translate(${ring.x + ring.w / 2 - 44} ${ring.y - 30})`}>
        <rect width={88} height={22} rx={11} fill="#f6f2e9" />
        <circle cx={13} cy={11} r={3.5} fill="var(--st-r)" />
        <text x={22} y={15} fontSize={11} fontWeight={600} fill="#1a1c21" fontFamily="ui-sans-serif, system-ui, sans-serif">diagnóstico</text>
      </g>}
    </>}
    <rect x={150} y={BOARD.y + BOARD.h - 3} width={44} height={9} rx={2} fill="#2c2f36" />
    <rect x={246} y={BOARD.y + BOARD.h - 3} width={44} height={9} rx={2} fill="#2c2f36" />
    {!compact && <rect x={BOARD.x + 24} y={BOARD.y + BOARD.h + 10} width={BOARD.w - 48} height={2} rx={1} fill={`url(#${rgb})`} opacity="0.55" />}
  </svg>);
}
