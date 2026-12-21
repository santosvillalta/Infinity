/**
 * A APARÊNCIA do parceiro que vai ao navegador (Arq 51, PR 2 — LINK_PARCEIRO.md §14): os textos que valem em cada posição da loja, a cor da
 * faixa e a logo (com a versão leve da fábrica de fotos). Puro e sem Node: o servidor monta para a loja, e a prévia do painel monta igual a
 * partir do que está no formulário. Nada interno (código do cupom, e-mail de aviso) entra aqui.
 */
import { photoVariants } from "@config/photo-variants";
import { partnersConfig } from "@config/partners";
import { localPartnerLogoRel } from "@/modules/photo-variants/photo-url";
import { TOPO_WITHOUT_PRICES, effectiveTemplate } from "./partner-text";
import { TEXT_COLORS, presetOf, type BannerColor, type TextTone } from "./partner-color";
import { PARTNER_POSITIONS, type LogoOptions, type LogoPlate, type LogoSpot, type PartnerLogo, type PartnerPosition, type PartnerPositions, type PartnerTexts } from "./partner-display";

export type LookLogo = { src: string; srcSet: string | null; plate: LogoPlate };
export type PartnerLook = { untilLabel: string; texts: { topo: string; cartoes: string; produto: string; carrinho: string; checkout: string }; color: BannerColor | null; logo: LookLogo | null;
  /** onde o selo da parceria aparece (PR 3, §17); vale também sem logo enviada (o selo mostra o nome) */
  seal: Record<LogoSpot, boolean> };

/** Logo → o que a tela usa: o original no `src` (reserva) e a versão leve no `srcSet` (só no armazenamento local; S3/CDN = só o original). */
export function lookLogo(logo: PartnerLogo | null, o: LogoOptions): LookLogo | null {
  if (!logo) return null;
  const rel = photoVariants.enabled ? localPartnerLogoRel(logo.url) : null;
  const w = partnersConfig.logoVariantWidth;
  return { src: logo.url, srcSet: rel ? `/fotos/${photoVariants.version}/${w}/${rel} ${w}w` : null, plate: o.plate };
}

export function partnerLook(d: { texts: PartnerTexts; color: BannerColor | null; logo: PartnerLogo | null; logoOptions: LogoOptions; positions?: PartnerPositions }, untilLabel: string): PartnerLook {
  const pricesOff = !!d.positions && !(d.positions.cartoes && d.positions.produto);
  return {
    untilLabel,
    texts: { topo: !d.texts.topo && pricesOff ? TOPO_WITHOUT_PRICES : effectiveTemplate("topo", d.texts.topo), cartoes: effectiveTemplate("cartoes", d.texts.cartoes), produto: effectiveTemplate("produto", d.texts.produto),
      carrinho: effectiveTemplate("carrinho", d.texts.carrinho), checkout: effectiveTemplate("checkout", d.texts.checkout) },
    color: d.color,
    logo: lookLogo(d.logo, d.logoOptions),
    seal: { ...d.logoOptions.show },
  };
}

/** O que o editor do painel mostra ao abrir. Mora aqui (e não no componente do navegador) porque quem monta é a página, no SERVIDOR. */
export type LookFormValues = { texts: Record<PartnerPosition, string>; color: string; colorBg: string; colorFg: TextTone; logo: LogoOptions };

export function lookFormValues(d: { texts: Record<PartnerPosition, string | null>; color: BannerColor | null; logoOptions: LogoOptions }): LookFormValues {
  const preset = presetOf(d.color);
  return { texts: Object.fromEntries(PARTNER_POSITIONS.map((p) => [p, effectiveTemplate(p, d.texts[p])])) as Record<PartnerPosition, string>,
    color: !d.color ? "padrao" : preset ?? "livre", colorBg: d.color?.bg ?? "#1f6feb", colorFg: d.color?.fg === TEXT_COLORS.escuro ? "escuro" : "claro",
    logo: { plate: d.logoOptions.plate, show: { ...d.logoOptions.show } } };
}
