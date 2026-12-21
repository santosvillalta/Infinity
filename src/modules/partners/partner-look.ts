/**
 * A APARÊNCIA do parceiro que vai ao navegador (Arq 51, PR 2 — LINK_PARCEIRO.md §14): os textos que valem em cada posição da loja, a cor da
 * faixa e a logo (com a versão leve da fábrica de fotos). Puro e sem Node: o servidor monta para a loja, e a prévia do painel monta igual a
 * partir do que está no formulário. Nada interno (código do cupom, e-mail de aviso) entra aqui.
 */
import { photoVariants } from "@config/photo-variants";
import { partnersConfig } from "@config/partners";
import { localPartnerLogoRel } from "@/modules/photo-variants/photo-url";
import { effectiveTemplate } from "./partner-text";
import type { BannerColor } from "./partner-color";
import type { LogoOptions, LogoPlate, LogoSpot, PartnerLogo, PartnerTexts } from "./partner-display";

export type LookLogo = { src: string; srcSet: string | null; plate: LogoPlate; show: Record<LogoSpot, boolean> };
export type PartnerLook = { untilLabel: string; texts: { topo: string; produto: string; carrinho: string; checkout: string }; color: BannerColor | null; logo: LookLogo | null };

/** Logo → o que a tela usa: o original no `src` (reserva) e a versão leve no `srcSet` (só no armazenamento local; S3/CDN = só o original). */
export function lookLogo(logo: PartnerLogo | null, o: LogoOptions): LookLogo | null {
  if (!logo) return null;
  const rel = photoVariants.enabled ? localPartnerLogoRel(logo.url) : null;
  const w = partnersConfig.logoVariantWidth;
  return { src: logo.url, srcSet: rel ? `/fotos/${photoVariants.version}/${w}/${rel} ${w}w` : null, plate: o.plate, show: { ...o.show } };
}

export function partnerLook(d: { texts: PartnerTexts; color: BannerColor | null; logo: PartnerLogo | null; logoOptions: LogoOptions }, untilLabel: string): PartnerLook {
  return {
    untilLabel,
    texts: { topo: effectiveTemplate("topo", d.texts.topo), produto: effectiveTemplate("produto", d.texts.produto),
      carrinho: effectiveTemplate("carrinho", d.texts.carrinho), checkout: effectiveTemplate("checkout", d.texts.checkout) },
    color: d.color,
    logo: lookLogo(d.logo, d.logoOptions),
  };
}
