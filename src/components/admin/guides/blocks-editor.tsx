"use client";
import { useState } from "react";
import { Plus } from "lucide-react";
import { BLOCK_NAMES, type GuideBlock, type GuideTarget } from "@/modules/guides/guides.model";
import type { GuideTargets } from "@/modules/guides/guides.service";
import { guideLimits as L } from "@config/guides";
import { Button, Input, Select, Textarea } from "../ui";
import { Arrows, Field, Remove, TargetSelect, TextField, move } from "./shared";

/** Editor do conteúdo: blocos prontos, na ordem em que aparecem. A ordem é por botões ↑ ↓ (nada depende de arrastar). */
export type EditorBlock = { key: number; block: GuideBlock };
type Ctx = { targets: GuideTargets; self: string };

const NO_TARGET: GuideTarget = { type: "category", id: "" };
const EMPTY: Record<GuideBlock["type"], () => GuideBlock> = {
  heading: () => ({ type: "heading", text: "" }),
  paragraph: () => ({ type: "paragraph", text: "" }),
  list: () => ({ type: "list", ordered: false, items: [""] }),
  table: () => ({ type: "table", head: ["", ""], rows: [["", ""]] }),
  notice: () => ({ type: "notice", tone: "warn", title: "", items: [""] }),
  cta: () => ({ type: "cta", title: "", text: "", button: { label: "", target: { type: "maintenance" } } }),
  links: () => ({ type: "links", title: "", items: [{ label: "", target: NO_TARGET }] }),
  dots: () => ({ type: "dots", caption: "", figures: [{ label: "P2.5", spacing: "close" }, { label: "P4", spacing: "wide" }] }),
};

function summary(b: GuideBlock): string {
  if (b.type === "heading" || b.type === "paragraph") return b.text;
  if (b.type === "list") return b.items[0] ?? "";
  if (b.type === "table") return b.head.filter(Boolean).join(" · ");
  if (b.type === "dots") return b.caption;
  return b.title;
}

/** Lista de frases curtas dentro de um bloco. */
function Items({ label, items, max, maxLen, onChange }: { label: string; items: string[]; max: number; maxLen: number; onChange: (v: string[]) => void }) {
  return (<div className="grid gap-2">
    <ol className="grid gap-2">{items.map((t, i) => (
      <li key={i} className="grid gap-2 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-start">
        <Textarea rows={2} aria-label={`${label} ${i + 1}`} value={t} maxLength={maxLen} onChange={(e) => onChange(items.map((x, k) => (k === i ? e.target.value : x)))} />
        <Arrows i={i} n={items.length} label={`${label} ${i + 1}`} onMove={(d) => onChange(move(items, i, d))} onRemove={() => onChange(items.filter((_, k) => k !== i))} />
      </li>))}</ol>
    {items.length < max && <div><Button type="button" variant="secondary" size="sm" onClick={() => onChange([...items, ""])}><Plus className="h-4 w-4" aria-hidden />{label}</Button></div>}
  </div>);
}

function TableFields({ b, onChange }: { b: Extract<GuideBlock, { type: "table" }>; onChange: (b: GuideBlock) => void }) {
  const cols = b.head.length;
  const column = (d: 1 | -1) => onChange({ ...b, head: d > 0 ? [...b.head, ""] : b.head.slice(0, -1), rows: b.rows.map((r) => (d > 0 ? [...r, ""] : r.slice(0, -1))) });
  return (<div className="grid gap-3">
    <div className="grid gap-2 sm:grid-cols-2">{b.head.map((h, i) => (
      <Field key={i} label={`Título da ${i + 1}ª coluna`}><Input value={h} maxLength={L.tableHead} onChange={(e) => onChange({ ...b, head: b.head.map((x, k) => (k === i ? e.target.value : x)) })} /></Field>))}</div>
    <ol className="grid gap-2">{b.rows.map((r, i) => (
      <li key={i} className="flex items-start gap-2 rounded-lg border border-ad-line p-2">
        <div className="grid min-w-0 flex-1 gap-2 sm:grid-cols-2">{r.map((c, j) => (
          <Input key={j} aria-label={`Linha ${i + 1}, ${b.head[j] || `coluna ${j + 1}`}`} value={c} maxLength={L.tableCell}
            onChange={(e) => onChange({ ...b, rows: b.rows.map((row, k) => (k === i ? row.map((x, n) => (n === j ? e.target.value : x)) : row)) })} />))}</div>
        {b.rows.length > 1 && <Remove label={`linha ${i + 1}`} onClick={() => onChange({ ...b, rows: b.rows.filter((_, k) => k !== i) })} />}
      </li>))}</ol>
    <div className="flex flex-wrap gap-2">
      {b.rows.length < L.rows && <Button type="button" variant="secondary" size="sm" onClick={() => onChange({ ...b, rows: [...b.rows, b.head.map(() => "")] })}><Plus className="h-4 w-4" aria-hidden />Linha</Button>}
      {cols < L.columns && <Button type="button" variant="secondary" size="sm" onClick={() => column(1)}><Plus className="h-4 w-4" aria-hidden />Coluna</Button>}
      {cols > 2 && <Button type="button" variant="secondary" size="sm" onClick={() => { if (window.confirm("Tirar a última coluna, com o que está escrito nela?")) column(-1); }}>Tirar última coluna</Button>}
    </div>
  </div>);
}

type ButtonValue = { label: string; target: GuideTarget };
function ButtonFields({ value, ctx, onChange }: { value: ButtonValue; ctx: Ctx; onChange: (v: ButtonValue) => void }) {
  return (<div className="grid gap-3">
    <Field label="Texto do botão"><Input value={value.label} maxLength={L.buttonLabel} onChange={(e) => onChange({ ...value, label: e.target.value })} /></Field>
    <div className="grid gap-1"><span className="text-sm font-medium">O botão leva para</span>
      <TargetSelect label="O botão leva para" targets={ctx.targets} self={ctx.self} value={value.target} onChange={(target) => onChange({ ...value, target })} />
      <span className="text-xs text-ad-muted">Escolha na lista: não há campo de endereço livre.</span></div>
  </div>);
}

function Fields({ b, ctx, onChange }: { b: GuideBlock; ctx: Ctx; onChange: (b: GuideBlock) => void }) {
  switch (b.type) {
    case "heading": return <TextField label="Subtítulo" value={b.text} max={L.heading} onChange={(text) => onChange({ ...b, text })} />;
    case "paragraph": return (<div className="grid gap-3">
      <TextField label="Parágrafo" rows={4} value={b.text} max={L.paragraph} onChange={(text) => onChange({ ...b, text })} />
      <label className="flex min-h-11 items-center gap-2.5 text-sm"><input type="checkbox" checked={!!b.muted} onChange={(e) => onChange({ ...b, muted: e.target.checked })} className="h-5 w-5 accent-[var(--ad-accent)]" />Texto menor (observação)</label>
    </div>);
    case "list": return (<div className="grid gap-3">
      <Field label="Tipo de lista"><Select value={b.ordered ? "num" : "pontos"} onChange={(e) => onChange({ ...b, ordered: e.target.value === "num" })}><option value="num">Numerada</option><option value="pontos">Com pontos</option></Select></Field>
      <Items label="Item" items={b.items} max={L.items} maxLen={L.item} onChange={(items) => onChange({ ...b, items })} />
    </div>);
    case "table": return <TableFields b={b} onChange={onChange} />;
    case "notice": return (<div className="grid gap-3">
      <Field label="Cor do aviso"><Select value={b.tone} onChange={(e) => onChange({ ...b, tone: e.target.value as "warn" | "info" })}><option value="warn">Atenção</option><option value="info">Informação</option></Select></Field>
      <TextField label="Título do aviso" value={b.title} max={L.heading} onChange={(title) => onChange({ ...b, title })} />
      <TextField label="Texto (opcional)" rows={3} value={b.text ?? ""} max={L.noticeText} onChange={(text) => onChange({ ...b, text: text || undefined })} />
      <Items label="Item do aviso" items={b.items ?? []} max={L.noticeItems} maxLen={L.item} onChange={(items) => onChange({ ...b, items: items.length ? items : undefined })} />
      <label className="flex min-h-11 items-center gap-2.5 text-sm"><input type="checkbox" checked={!!b.button} onChange={(e) => onChange({ ...b, button: e.target.checked ? { label: "", target: { type: "maintenance" } } : undefined })} className="h-5 w-5 accent-[var(--ad-accent)]" />Com botão</label>
      {b.button && <ButtonFields value={b.button} ctx={ctx} onChange={(button) => onChange({ ...b, button })} />}
    </div>);
    case "cta": return (<div className="grid gap-3">
      <TextField label="Título" value={b.title} max={L.heading} onChange={(title) => onChange({ ...b, title })} />
      <TextField label="Texto" rows={3} value={b.text} max={L.noticeText} onChange={(text) => onChange({ ...b, text })} />
      <ButtonFields value={b.button} ctx={ctx} onChange={(button) => onChange({ ...b, button })} />
    </div>);
    case "links": {
      const set = (i: number, v: ButtonValue) => onChange({ ...b, items: b.items.map((x, k) => (k === i ? v : x)) });
      return (<div className="grid gap-3">
        <TextField label="Título da lista" value={b.title} max={L.heading} onChange={(title) => onChange({ ...b, title })} />
        <ol className="grid gap-2">{b.items.map((l, i) => (
          <li key={i} className="grid gap-2 rounded-lg border border-ad-line p-2">
            <div className="flex items-start gap-2"><div className="min-w-0 flex-1"><TargetSelect label={`Link ${i + 1} leva para`} targets={ctx.targets} self={ctx.self} value={l.target} onChange={(target) => set(i, { ...l, target })} /></div>
              <Arrows i={i} n={b.items.length} label={`link ${i + 1}`} onMove={(d) => onChange({ ...b, items: move(b.items, i, d) })} onRemove={() => onChange({ ...b, items: b.items.filter((_, k) => k !== i) })} /></div>
            <Input aria-label={`Texto do link ${i + 1}`} placeholder="Texto do link" value={l.label} maxLength={L.buttonLabel} onChange={(e) => set(i, { ...l, label: e.target.value })} />
          </li>))}</ol>
        {b.items.length < L.links && <div><Button type="button" variant="secondary" size="sm" onClick={() => onChange({ ...b, items: [...b.items, { label: "", target: NO_TARGET }] })}><Plus className="h-4 w-4" aria-hidden />Escolher categoria, produto ou guia</Button></div>}
      </div>);
    }
    case "dots": return (<div className="grid gap-3">
      <TextField label="Legenda do desenho" value={b.caption} max={L.caption} onChange={(caption) => onChange({ ...b, caption })} />
      {b.figures.map((f, i) => (<div key={i} className="grid gap-2 sm:grid-cols-2">
        <Field label={`Quadro ${i + 1}: nome`}><Input value={f.label} maxLength={L.figureLabel} onChange={(e) => onChange({ ...b, figures: b.figures.map((x, k) => (k === i ? { ...x, label: e.target.value } : x)) })} /></Field>
        <Field label={`Quadro ${i + 1}: pontos`}><Select value={f.spacing} onChange={(e) => onChange({ ...b, figures: b.figures.map((x, k) => (k === i ? { ...x, spacing: e.target.value as "close" | "wide" } : x)) })}><option value="close">Juntos</option><option value="wide">Afastados</option></Select></Field>
      </div>))}
    </div>);
  }
}

export function BlocksEditor({ blocks, onChange, targets, self }: Ctx & { blocks: EditorBlock[]; onChange: (v: EditorBlock[]) => void }) {
  const [open, setOpen] = useState<ReadonlySet<number>>(new Set());
  const toggle = (key: number) => setOpen((s) => { const n = new Set(s); if (!n.delete(key)) n.add(key); return n; });
  const add = (type: GuideBlock["type"]) => {
    const key = blocks.reduce((m, b) => Math.max(m, b.key), 0) + 1;
    onChange([...blocks, { key, block: EMPTY[type]() }]);
    setOpen((s) => new Set(s).add(key));
  };
  return (<div className="grid grid-cols-1 gap-3">
    <ol className="grid grid-cols-1 gap-3">{blocks.map(({ key, block }, i) => {
      const name = block.type === "links" ? "Lista de links" : block.type === "list" && block.ordered ? "Lista numerada" : BLOCK_NAMES[block.type]; const isOpen = open.has(key);
      return (<li key={key} data-testid={`bloco-${block.type}`} className="grid grid-cols-1 gap-3 rounded-xl border border-ad-line-strong p-3">
        <div className="flex flex-wrap items-center gap-2">
          <button type="button" aria-expanded={isOpen} onClick={() => toggle(key)} className="min-h-11 min-w-0 flex-1 basis-40 text-left">
            <span className="block text-xs font-semibold uppercase tracking-wider text-ad-muted">{name}</span>
            <span className="block truncate text-sm">{summary(block) || "Toque para escrever"}</span>
          </button>
          <Arrows i={i} n={blocks.length} label={`bloco ${i + 1}, ${name}`} onMove={(d) => onChange(move(blocks, i, d))}
            onRemove={() => { if (window.confirm(`Tirar o bloco ${i + 1} (${name})? Ele só sai da loja quando você publicar.`)) onChange(blocks.filter((b) => b.key !== key)); }} />
        </div>
        {isOpen && <Fields b={block} ctx={{ targets, self }} onChange={(next) => onChange(blocks.map((b) => (b.key === key ? { key, block: next } : b)))} />}
      </li>);
    })}</ol>
    {blocks.length < L.blocks && <div className="grid gap-2 rounded-xl border border-dashed border-ad-line-strong p-3">
      <p className="text-sm font-medium">Adicionar bloco</p>
      <div className="flex flex-wrap gap-2">{(Object.keys(EMPTY) as GuideBlock["type"][]).map((t) => <Button key={t} type="button" variant="secondary" size="sm" onClick={() => add(t)}>{BLOCK_NAMES[t]}</Button>)}</div>
    </div>}
  </div>);
}
