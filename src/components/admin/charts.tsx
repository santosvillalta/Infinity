/**
 * GRÁFICOS DO PAINEL (Etapa 26A.3) — SVG renderizado no servidor, SEM biblioteca nova. Interativo sem depender de hover:
 * cada ponto/barra é um LINK focável (teclado/toque) para o detalhe filtrado, com dica (<title>) e rótulo acessível.
 * Todo gráfico tem a TABELA equivalente ("Ver dados") — leitor de tela e quem prefere números.
 * Cores só pelos tokens do painel: cada métrica tem cor própria (`--ad-c-*`) e a SITUAÇÃO usa verde/amarelo/vermelho
 * (acima/abaixo do anterior, maior do período, passagem do funil, margem baixa) — sempre com texto/legenda junto.
 * A série anterior é tracejada (a diferença não depende só de cor).
 */
import Link from "next/link";
import { plural } from "@/lib/pt-format";

export type ChartPoint = { key: string; label: string; value: number | null; prev?: number | null; href?: string; hint?: string };

const W = 640; const H = 200; const PAD = { l: 44, r: 8, t: 10, b: 24 };
const niceMax = (v: number) => { if (v <= 0) return 1; const p = Math.pow(10, Math.floor(Math.log10(v))); const m = v / p; return (m <= 1 ? 1 : m <= 2 ? 2 : m <= 5 ? 5 : 10) * p; };

function DataTable({ points, format, prevLabel }: { points: ChartPoint[]; format: (v: number) => string; prevLabel?: string }) {
  return (<details className="mt-2 text-sm"><summary className="inline-flex min-h-10 cursor-pointer items-center text-ad-muted hover:text-ad-ink sm:min-h-8">Ver dados em tabela</summary>
    <div className="mt-2 max-h-72 overflow-auto"><table className="w-full text-left text-xs"><thead className="text-ad-muted"><tr><th className="py-1 font-medium">Período</th><th className="py-1 font-medium">Valor</th>{prevLabel && <th className="py-1 font-medium">{prevLabel}</th>}</tr></thead>
      <tbody>{points.map((p) => <tr key={p.key} className="border-t border-ad-line"><td className="py-1">{p.href ? <Link className="ui-link" href={p.href}>{p.label}</Link> : p.label}</td><td className="py-1 tabular-nums">{p.value == null ? "—" : format(p.value)}</td>{prevLabel && <td className="py-1 tabular-nums">{p.prev == null ? "—" : format(p.prev)}</td>}</tr>)}</tbody></table></div></details>);
}

/** Linha + área da série atual; período anterior (mesmo índice) tracejado. Pontos = links para o detalhe do dia/semana. */
export function TrendChart({ points, format, title, prevLabel = "Período anterior", emptyText = "Sem dados no período.", color = "var(--ad-c-revenue)" }: { points: ChartPoint[]; format: (v: number) => string; title: string; prevLabel?: string; emptyText?: string; color?: string }) {
  const vals = points.flatMap((p) => [p.value, p.prev]).filter((v): v is number => v != null);
  if (!points.length || !vals.some((v) => v !== 0)) return <p className="rounded-lg border border-dashed border-ad-line-strong p-6 text-center text-sm text-ad-muted">{emptyText}</p>;
  const min = Math.min(0, ...vals); const max = niceMax(Math.max(...vals));
  const x = (i: number) => PAD.l + (points.length === 1 ? (W - PAD.l - PAD.r) / 2 : (i * (W - PAD.l - PAD.r)) / (points.length - 1));
  const y = (v: number) => PAD.t + (H - PAD.t - PAD.b) * (1 - (v - min) / (max - min || 1));
  const path = (key: "value" | "prev") => points.map((p, i) => (p[key] == null ? null : `${x(i)},${y(p[key]!)}`)).filter(Boolean).join(" L ");
  const cur = path("value"); const prv = path("prev");
  const every = Math.max(1, Math.ceil(points.length / 8));
  const gid = `tg-${title.replace(/\W+/g, "")}`;
  // ponto acima do período anterior = verde; abaixo = vermelho (o texto da dica/tabela diz o mesmo — cor nunca sozinha)
  const dotFill = (p: ChartPoint) => (p.value == null || p.prev == null || p.value === p.prev ? "var(--ad-raised)" : p.value > p.prev ? "var(--ad-success)" : "var(--ad-danger)");
  const cmp = (p: ChartPoint) => (p.value == null || p.prev == null ? "" : p.value > p.prev ? " · acima do anterior" : p.value < p.prev ? " · abaixo do anterior" : "");
  const anyCmp = points.some((p) => p.value != null && p.prev != null && p.value !== p.prev);
  return (<figure className="min-w-0">
    <svg viewBox={`0 0 ${W} ${H}`} className="h-auto w-full" role="img" aria-label={`${title}: ${plural(points.length, "ponto", "pontos")}`}>
      <defs><linearGradient id={gid} x1="0" x2="0" y1="0" y2="1"><stop offset="0%" stopColor={color} stopOpacity={0.28} /><stop offset="100%" stopColor={color} stopOpacity={0.02} /></linearGradient></defs>
      {[0, 0.5, 1].map((t) => { const v = min + (max - min) * t; return <g key={t}><line x1={PAD.l} x2={W - PAD.r} y1={y(v)} y2={y(v)} stroke="var(--ad-line)" strokeWidth={1} />
        <text x={PAD.l - 6} y={y(v) + 4} textAnchor="end" fontSize={10} fill="var(--ad-muted)">{format(v)}</text></g>; })}
      {prv && <path d={`M ${prv}`} fill="none" stroke="var(--ad-muted)" strokeWidth={1.5} strokeDasharray="4 4" opacity={0.8} />}
      {cur && <path d={`M ${cur} L ${x(points.length - 1)},${y(Math.max(min, 0))} L ${x(0)},${y(Math.max(min, 0))} Z`} fill={`url(#${gid})`} />}
      {cur && <path d={`M ${cur}`} fill="none" stroke={color} strokeWidth={2.5} strokeLinejoin="round" strokeLinecap="round" />}
      {points.map((p, i) => (<g key={p.key}>
        {i % every === 0 && <text x={x(i)} y={H - 6} textAnchor="middle" fontSize={10} fill="var(--ad-muted)">{p.label}</text>}
        {p.value != null && (p.href
          ? <a href={p.href} aria-label={`${p.label}: ${format(p.value)}${p.prev != null ? ` (${prevLabel.toLowerCase()}: ${format(p.prev)})` : ""}${cmp(p)}`}>
              <circle cx={x(i)} cy={y(p.value)} r={points.length > 40 ? 3 : 4.5} fill={dotFill(p)} stroke={color} strokeWidth={2} className="focus:outline-none" />
              <circle cx={x(i)} cy={y(p.value)} r={12} fill="transparent"><title>{`${p.label}: ${format(p.value)}${p.prev != null ? ` · ${prevLabel.toLowerCase()}: ${format(p.prev)}` : ""}${cmp(p)}${p.hint ? ` · ${p.hint}` : ""}`}</title></circle></a>
          : <circle cx={x(i)} cy={y(p.value)} r={3} fill={dotFill(p)} stroke={color} strokeWidth={1.5}><title>{`${p.label}: ${format(p.value)}${cmp(p)}`}</title></circle>)}
      </g>))}
    </svg>
    <figcaption className="mt-1 flex flex-wrap gap-x-4 gap-y-1 text-xs text-ad-muted"><span className="inline-flex items-center gap-1.5"><span aria-hidden className="h-0.5 w-5 rounded" style={{ background: color }} />Período atual</span>
      {prv && <span className="inline-flex items-center gap-1.5"><span aria-hidden className="h-0 w-5 border-t-2 border-dashed border-ad-muted" />{prevLabel}</span>}
      {anyCmp && <><span className="inline-flex items-center gap-1.5"><span aria-hidden className="h-2.5 w-2.5 rounded-full bg-ad-success" />acima do anterior</span>
        <span className="inline-flex items-center gap-1.5"><span aria-hidden className="h-2.5 w-2.5 rounded-full bg-ad-danger" />abaixo do anterior</span></>}</figcaption>
    <DataTable points={points} format={format} prevLabel={prv ? prevLabel : undefined} />
  </figure>);
}

/** Barras verticais (ex.: pedidos por período). Cada barra é link. */
export function BarChart({ points, format, title, color = "var(--ad-c-orders)" }: { points: ChartPoint[]; format: (v: number) => string; title: string; color?: string }) {
  const top = Math.max(0, ...points.map((p) => p.value ?? 0));
  const max = niceMax(top);
  if (!points.some((p) => (p.value ?? 0) > 0)) return <p className="rounded-lg border border-dashed border-ad-line-strong p-6 text-center text-sm text-ad-muted">Sem dados no período.</p>;
  const bw = (W - PAD.l - PAD.r) / points.length; const every = Math.max(1, Math.ceil(points.length / 8));
  const y = (v: number) => PAD.t + (H - PAD.t - PAD.b) * (1 - v / max);
  const avg = points.reduce((s, p) => s + (p.value ?? 0), 0) / points.length;
  return (<figure className="min-w-0">
    <svg viewBox={`0 0 ${W} ${H}`} className="h-auto w-full" role="img" aria-label={`${title}: ${plural(points.length, "barra", "barras")}`}>
      {[0, 0.5, 1].map((t) => <g key={t}><line x1={PAD.l} x2={W - PAD.r} y1={y(max * t)} y2={y(max * t)} stroke="var(--ad-line)" /><text x={PAD.l - 6} y={y(max * t) + 4} textAnchor="end" fontSize={10} fill="var(--ad-muted)">{format(max * t)}</text></g>)}
      {points.map((p, i) => { const v = p.value ?? 0; const best = v > 0 && v === top;
        const bar = <rect x={PAD.l + i * bw + bw * 0.15} y={y(v)} width={Math.max(1, bw * 0.7)} height={Math.max(0, H - PAD.b - y(v))} rx={3} fill={color} opacity={best ? 1 : v >= avg ? 0.75 : 0.45}><title>{`${p.label}: ${format(v)}${best ? " · maior do período" : v < avg ? " · abaixo da média" : ""}`}</title></rect>;
        return <g key={p.key}>{p.href ? <a href={p.href} aria-label={`${p.label}: ${format(v)}${best ? " (maior do período)" : ""}`}>{bar}</a> : bar}{i % every === 0 && <text x={PAD.l + i * bw + bw / 2} y={H - 6} textAnchor="middle" fontSize={10} fill="var(--ad-muted)">{p.label}</text>}</g>; })}
      {avg > 0 && <line x1={PAD.l} x2={W - PAD.r} y1={y(avg)} y2={y(avg)} stroke="var(--ad-warning)" strokeWidth={1.5} strokeDasharray="5 4" />}
    </svg>
    <figcaption className="mt-1 flex flex-wrap gap-x-4 gap-y-1 text-xs text-ad-muted">
      <span className="inline-flex items-center gap-1.5"><span aria-hidden className="h-2.5 w-2.5 rounded-sm" style={{ background: color }} />maior do período (cor cheia)</span>
      <span className="inline-flex items-center gap-1.5"><span aria-hidden className="h-2.5 w-2.5 rounded-sm opacity-45" style={{ background: color }} />abaixo da média</span>
      <span className="inline-flex items-center gap-1.5"><span aria-hidden className="h-0 w-5 border-t-2 border-dashed border-ad-warning" />média {format(avg)}</span></figcaption>
    <DataTable points={points} format={format} />
  </figure>);
}

/** Barras horizontais em HTML (ranking): leitura boa no celular, sem SVG. */
export type RankTone = "success" | "warning" | "danger";
const TONE_TEXT: Record<RankTone, string> = { success: "text-ad-success", warning: "text-ad-warning", danger: "text-ad-danger" };
export function RankBars({ items, format, empty = "Sem dados.", color = "var(--ad-c-revenue)" }: { items: { key: string; label: string; value: number; sub?: string; href?: string; tone?: RankTone }[]; format: (v: number) => string; empty?: string; color?: string }) {
  if (!items.length) return <p className="text-sm text-ad-muted">{empty}</p>;
  const max = Math.max(1, ...items.map((i) => i.value));
  return (<ol className="grid gap-2.5">{items.map((i) => (<li key={i.key} className="min-w-0 text-sm">
    <div className="flex items-baseline justify-between gap-2"><span className="min-w-0 truncate">{i.href ? <Link className="ui-link" href={i.href}>{i.label}</Link> : i.label}</span><span className="shrink-0 font-medium tabular-nums">{format(i.value)}</span></div>
    <div className="mt-1 h-2 rounded-full bg-ad-subtle"><div className="h-2 rounded-full" style={{ width: `${Math.max(2, (i.value / max) * 100)}%`, background: i.tone ? `var(--ad-${i.tone})` : color }} /></div>
    {i.sub && <p className={`mt-0.5 text-xs ${i.tone ? TONE_TEXT[i.tone] : "text-ad-muted"}`}>{i.sub}</p>}
  </li>))}</ol>);
}

/** Divisão por canal (barra única empilhada) — texto sempre ao lado (não depende de cor). */
export function SplitBar({ parts, format }: { parts: { key: string; label: string; value: number; color: string; href?: string }[]; format: (v: number) => string }) {
  const total = parts.reduce((s, p) => s + p.value, 0);
  if (total <= 0) return <p className="text-sm text-ad-muted">Sem vendas no período.</p>;
  return (<div>
    <div className="flex h-3 overflow-hidden rounded-full bg-ad-subtle" role="img" aria-label={parts.map((p) => `${p.label} ${Math.round((p.value / total) * 100)}%`).join(", ")}>
      {parts.map((p) => <div key={p.key} style={{ width: `${(p.value / total) * 100}%`, background: p.color }} />)}</div>
    <ul className="mt-2 grid gap-1 text-sm">{parts.map((p) => <li key={p.key} className="flex items-center justify-between gap-2">
      <span className="inline-flex items-center gap-2"><span aria-hidden className="h-2.5 w-2.5 rounded-sm" style={{ background: p.color }} />{p.href ? <Link className="ui-link" href={p.href}>{p.label}</Link> : p.label}</span>
      <span className="tabular-nums">{format(p.value)} <span className="text-ad-muted">· {Math.round((p.value / total) * 100)}%</span></span></li>)}</ul>
  </div>);
}

/** Funil em degraus (sessões), com taxa entre etapas e aviso de amostra pequena. */
export function FunnelChart({ steps }: { steps: { key: string; label: string; sessions: number; rateFromPrevious: number | null; lowSample: boolean }[] }) {
  const max = Math.max(1, steps[0]?.sessions ?? 0);
  if (!steps.length || max <= 1 && (steps[0]?.sessions ?? 0) === 0) return <p className="text-sm text-ad-muted">Sem visitas registradas no período.</p>;
  // passagem entre etapas: ≥ 50% boa (verde), 20–50% atenção (amarelo), < 20% perda forte (vermelho); amostra pequena = neutro
  const tone = (s: (typeof steps)[number]) => (s.rateFromPrevious == null || s.lowSample ? null : s.rateFromPrevious >= 0.5 ? "success" : s.rateFromPrevious >= 0.2 ? "warning" : "danger");
  const word = { success: "boa passagem", warning: "atenção", danger: "perda forte" } as const;
  return (<div><ol className="grid gap-2" aria-label="Funil de compra">{steps.map((s) => { const t = tone(s); return (<li key={s.key} className="text-sm">
    <div className="flex flex-wrap items-baseline justify-between gap-x-2"><span>{s.label}</span><span className="tabular-nums"><b>{s.sessions}</b> {s.sessions === 1 ? "sessão" : "sessões"}{s.rateFromPrevious != null && <span className={t ? TONE_TEXT[t] : "text-ad-muted"}> · {(s.rateFromPrevious * 100).toFixed(0)}% da etapa anterior{s.lowSample ? " (amostra pequena)" : t ? ` — ${word[t]}` : ""}</span>}</span></div>
    <div className="mt-1 h-2.5 rounded-full bg-ad-subtle"><div className="h-2.5 rounded-full" style={{ width: `${Math.max(1, (s.sessions / max) * 100)}%`, background: t ? `var(--ad-${t})` : "var(--ad-c-conv)" }} /></div>
  </li>); })}</ol>
    <p className="mt-2 text-xs text-ad-muted">Cor da barra = passagem da etapa anterior: verde ≥ 50%, amarelo 20–49%, vermelho &lt; 20%.</p></div>);
}
