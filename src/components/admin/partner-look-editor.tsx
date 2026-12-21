"use client";
import { useId, useState } from "react";
import { PartnerWelcome } from "@/components/store/partner/partner-welcome";
import { BANNER_PRESETS, TEXT_COLORS, checkContrast, contrastLabel, normalizeHex, presetOf, type BannerColor, type TextTone } from "@/modules/partners/partner-color";
import { LOGO_SPOTS, LOGO_SPOT_LABELS, PARTNER_POSITIONS, POSITION_LABELS, type LogoOptions, type PartnerLogo, type PartnerPosition } from "@/modules/partners/partner-display";
import { lookLogo, type PartnerLook } from "@/modules/partners/partner-look";
import { TEXT_SPECS, VAR_HINTS, effectiveTemplate, parseTemplate } from "@/modules/partners/partner-text";
import { Button, Field, Input, Textarea } from "./ui";

/**
 * Aparência do parceiro no formulário (Arq 51, PR 2 — docs/03-funcionalidades/LINK_PARCEIRO.md §14): textos de cada posição (com variáveis,
 * limite e o erro na hora), cor da faixa (cores da marca ou livre, com o contraste calculado ao vivo), opções da logo e a PRÉVIA da faixa no
 * celular e no computador, com o MESMO componente da loja. A tela só ajuda: o SERVIDOR confere tudo de novo e recusa o que não pode ir à loja.
 * Sem hover; cada controle tem rótulo.
 */
export type LookFormValues = { texts: Record<PartnerPosition, string>; color: string; colorBg: string; colorFg: TextTone; logo: LogoOptions };

export function lookFormValues(d: { texts: Record<PartnerPosition, string | null>; color: BannerColor | null; logoOptions: LogoOptions }): LookFormValues {
  const preset = presetOf(d.color);
  return { texts: Object.fromEntries(PARTNER_POSITIONS.map((p) => [p, effectiveTemplate(p, d.texts[p])])) as Record<PartnerPosition, string>,
    color: !d.color ? "padrao" : preset ?? "livre", colorBg: d.color?.bg ?? "#1f6feb", colorFg: d.color?.fg === TEXT_COLORS.escuro ? "escuro" : "claro",
    logo: { plate: d.logoOptions.plate, show: { ...d.logoOptions.show } } };
}

/** A cor escolhida na tela (null = a da loja). Cor livre ainda inválida (texto incompleto) = null, só para a prévia. */
function chosenColor(v: LookFormValues): BannerColor | null {
  if (v.color === "padrao") return null;
  const preset = BANNER_PRESETS.find((p) => p.id === v.color);
  if (preset) return { bg: preset.bg, fg: preset.fg };
  const bg = normalizeHex(v.colorBg);
  return bg ? { bg, fg: TEXT_COLORS[v.colorFg] } : null;
}

const textError = (pos: PartnerPosition, t: string) => { try { parseTemplate(pos, t); return null; } catch (e) { return (e as Error).message; } };

export function PartnerLookEditor({ initial, name, percent, cookieDays, logo, serverError }: {
  initial: LookFormValues; name: string; percent: string; cookieDays: string; logo: PartnerLogo | null; serverError: (field: string) => string | undefined;
}) {
  const [v, setV] = useState(initial);
  const uid = useId();
  const color = chosenColor(v);
  const contrast = v.color === "livre" && color ? checkContrast(color) : null;
  const days = Math.min(90, Math.max(1, Number(cookieDays) || 7));
  const until = new Date(Date.now() + days * 86_400_000).toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo", day: "2-digit", month: "2-digit" });
  const look: PartnerLook = { untilLabel: until, color: contrast && !contrast.ok ? null : color, logo: lookLogo(logo, v.logo),
    texts: { topo: v.texts.topo, produto: v.texts.produto, carrinho: v.texts.carrinho, checkout: v.texts.checkout } };
  const pct = /^\d+$/.test(percent) ? Number(percent) : 10;
  const banner = (key: string) => (<PartnerWelcome key={key} name={name.trim() || "Parceiro"} percent={pct} look={{ ...look, texts: { ...look.texts, topo: textError("topo", v.texts.topo) ? TEXT_SPECS.topo.def : v.texts.topo } }}
    overriddenBy={null} storageKey={`previa-${key}`} preview />);
  const setText = (pos: PartnerPosition, t: string) => setV((o) => ({ ...o, texts: { ...o.texts, [pos]: t } }));

  return (<div className="grid gap-5">
    <fieldset className="grid gap-4 rounded-xl border border-ad-line-strong p-3">
      <legend className="px-1 text-sm font-medium">O que está escrito em cada posição</legend>
      <p className="text-xs text-ad-muted">Use as variáveis entre chaves: elas viram o valor certo para cada cliente. Para <strong>negrito</strong>, ponha entre asteriscos: <code>*assim*</code>. Sem código (HTML). Os avisos que explicam quando um cupom vale no lugar do desconto não mudam: eles dizem a regra.</p>
      {PARTNER_POSITIONS.map((pos) => {
        const spec = TEXT_SPECS[pos]; const t = v.texts[pos]; const err = serverError(`text_${pos}`) ?? textError(pos, t) ?? undefined; const id = `${uid}-t-${pos}`;
        return (<Field key={pos} label={`Texto: ${POSITION_LABELS[pos]}`} htmlFor={id} error={err}
          hint={`${t.length}/${spec.max} caracteres. Variáveis: ${spec.vars.map((x) => `{${x}} = ${VAR_HINTS[x]}`).join("; ")}.${spec.bold ? "" : " Sem negrito aqui."}`}>
          <div className="grid gap-1.5">
            <Textarea id={id} name={`text_${pos}`} value={t} rows={spec.max > 100 ? 3 : 2} maxLength={spec.max + 40} onChange={(e) => setText(pos, e.target.value)} aria-invalid={!!err} />
            {t !== spec.def && <div><Button type="button" variant="secondary" size="sm" onClick={() => setText(pos, spec.def)}>Voltar ao texto padrão</Button></div>}
          </div>
        </Field>);
      })}
    </fieldset>

    <fieldset className="grid gap-3 rounded-xl border border-ad-line-strong p-3">
      <legend className="px-1 text-sm font-medium">Cor da faixa do topo</legend>
      <div className="grid gap-2 sm:grid-cols-2">
        {[{ id: "padrao", label: "Cor da loja (escura no tema claro, clara no tema escuro)", bg: null as string | null, fg: null as string | null },
          ...BANNER_PRESETS.map((p) => ({ id: p.id, label: p.label, bg: p.bg as string | null, fg: p.fg as string | null })), { id: "livre", label: "Outra cor (escolher)", bg: null, fg: null }].map((o) => (
          <label key={o.id} className="flex min-h-11 items-center gap-3 rounded-lg border border-ad-line px-3 text-sm">
            <input type="radio" name="color" value={o.id} checked={v.color === o.id} onChange={() => setV((x) => ({ ...x, color: o.id }))} className="h-5 w-5 shrink-0 accent-[var(--ad-accent)]" />
            {o.bg ? <span aria-hidden className="inline-flex h-6 w-10 shrink-0 items-center justify-center rounded text-xs font-bold" style={{ backgroundColor: o.bg, color: o.fg ?? undefined }}>Aa</span>
              : o.id === "padrao" ? <span aria-hidden className="inline-flex h-6 w-10 shrink-0 overflow-hidden rounded ring-1 ring-ad-line"><span className="w-1/2 bg-[#16181d]" /><span className="w-1/2 bg-[#ededea]" /></span> : null}
            {o.label}
          </label>))}
      </div>
      {v.color === "livre" && <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Cor do fundo" htmlFor={`${uid}-bg`} error={serverError("colorBg")} hint="Formato #RRGGBB. Pode usar o seletor ao lado.">
          <div className="flex items-center gap-2">
            <input type="color" aria-label="Seletor de cor do fundo" value={normalizeHex(v.colorBg) ?? "#1f6feb"} onChange={(e) => setV((x) => ({ ...x, colorBg: e.target.value }))} className="h-11 w-14 shrink-0 cursor-pointer rounded border border-ad-line bg-transparent" />
            <Input id={`${uid}-bg`} name="colorBg" value={v.colorBg} onChange={(e) => setV((x) => ({ ...x, colorBg: e.target.value }))} maxLength={7} autoComplete="off" spellCheck={false} className="font-mono" />
          </div>
        </Field>
        <fieldset className="grid gap-1.5">
          <legend className="text-sm font-medium">Cor do texto</legend>
          {(["claro", "escuro"] as const).map((tone) => (<label key={tone} className="flex min-h-11 items-center gap-3 text-sm">
            <input type="radio" name="colorFg" value={tone} checked={v.colorFg === tone} onChange={() => setV((x) => ({ ...x, colorFg: tone }))} className="h-5 w-5 accent-[var(--ad-accent)]" />
            {tone === "claro" ? "Texto claro (branco)" : "Texto escuro (grafite)"}</label>))}
        </fieldset>
        <p role="status" className={`sm:col-span-2 rounded-lg px-3 py-2 text-sm ${!contrast ? "bg-ad-subtle" : contrast.ok ? "bg-green-50 text-green-900 dark:bg-green-950 dark:text-green-200" : "bg-red-50 text-red-900 dark:bg-red-950 dark:text-red-200"}`} data-testid="contraste">
          {!contrast ? "Digite a cor no formato #RRGGBB para ver o contraste."
            : contrast.ok ? `Legível: contraste ${contrastLabel(contrast.ratio)}:1 (o mínimo é 4,5:1).`
            : `Ilegível: contraste ${contrastLabel(contrast.ratio)}:1, abaixo do mínimo de 4,5:1. O painel não salva assim: troque a cor do texto ou escolha uma cor mais ${v.colorFg === "claro" ? "escura" : "clara"}.`}
        </p>
      </div>}
      {v.color !== "livre" && <><input type="hidden" name="colorBg" value={v.colorBg} /><input type="hidden" name="colorFg" value={v.colorFg} /></>}
    </fieldset>

    <fieldset className="grid gap-3 rounded-xl border border-ad-line-strong p-3">
      <legend className="px-1 text-sm font-medium">Logo do parceiro</legend>
      <p className="text-xs text-ad-muted">{logo ? "A logo enviada aparece no lugar do ícone de aperto de mão, numa plaquinha arredondada." : "Nenhuma logo enviada ainda: aparece o ícone de aperto de mão. Envie a logo na seção “Logo” desta página (depois de criar o parceiro)."} Só quem veio pelo link vê a logo; ela nunca vai para o Google.</p>
      <div className="grid gap-2 sm:grid-cols-3">{LOGO_SPOTS.map((s) => (
        <label key={s} className="flex min-h-11 items-center gap-3 rounded-lg border border-ad-line px-3 text-sm">
          <input type="checkbox" name={`logo_${s}`} checked={v.logo.show[s]} onChange={(e) => setV((x) => ({ ...x, logo: { ...x.logo, show: { ...x.logo.show, [s]: e.target.checked } } }))} className="h-5 w-5 shrink-0 accent-[var(--ad-accent)]" />
          {LOGO_SPOT_LABELS[s]}</label>))}</div>
      <fieldset className="grid gap-1.5">
        <legend className="text-sm font-medium">Plaquinha atrás da logo</legend>
        {(["escura", "clara"] as const).map((pl) => (<label key={pl} className="flex min-h-11 items-center gap-3 text-sm">
          <input type="radio" name="logoPlate" value={pl} checked={v.logo.plate === pl} onChange={() => setV((x) => ({ ...x, logo: { ...x.logo, plate: pl } }))} className="h-5 w-5 accent-[var(--ad-accent)]" />
          {pl === "escura" ? "Escura (para logo com fundo preto, como a da RGBTech)" : "Clara (para logo escura com fundo transparente)"}</label>))}
      </fieldset>
    </fieldset>

    <section aria-label="Prévia da faixa" className="grid gap-3 rounded-xl border border-ad-line-strong p-3">
      <h3 className="text-sm font-medium">Prévia da faixa (antes de salvar)</h3>
      <p className="text-xs text-ad-muted">É a faixa da loja, com o que está nesta tela. A validade mostrada é a de quem clicasse agora. A prévia segue o tema deste aparelho (claro ou escuro).</p>
      <figure className="grid gap-1">
        <figcaption className="text-xs font-semibold uppercase tracking-wide text-ad-muted">Celular</figcaption>
        <div className="store w-full max-w-[360px] overflow-hidden rounded-lg border border-ad-line" data-testid="previa-celular">{banner("celular")}</div>
      </figure>
      <figure className="grid gap-1">
        <figcaption className="text-xs font-semibold uppercase tracking-wide text-ad-muted">Computador</figcaption>
        <div className="overflow-x-auto rounded-lg border border-ad-line"><div className="store w-[960px]" data-testid="previa-computador">{banner("computador")}</div></div>
      </figure>
    </section>
  </div>);
}
