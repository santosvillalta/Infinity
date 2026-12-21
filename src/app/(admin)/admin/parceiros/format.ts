/** Formatação da tela Parceiros. Puro, sem banco — reaproveita o da central de promoções e o período dos indicadores. */
import type { PartnerFormValues } from "@/components/admin/partner-form";
import { DEFAULT_LOGO_OPTIONS, DEFAULT_POSITIONS, storedDisplay, type LogoOptions, type PartnerPositions, type PartnerTexts } from "@/modules/partners/partner-display";
import { lookFormValues } from "@/components/admin/partner-look-editor";
import type { BannerColor } from "@/modules/partners/partner-color";
import { partnersConfig as P } from "@config/partners";
import { brl, fmtDateTime, spLocalInput } from "../promocoes/format";

export { brl, fmtDateTime };

export const EMPTY_PARTNER_FORM: PartnerFormValues = { name: "", slug: "", percent: "10", cookieDays: String(P.defaultCookieDays), startsAt: "", endsAt: "",
  notifyEnabled: true, notifyEmail: "", positions: { ...DEFAULT_POSITIONS }, look: lookFormValues({ ...storedDisplay({}), logoOptions: DEFAULT_LOGO_OPTIONS }) };

export function partnerToForm(p: { name: string; slug: string; percent: number; cookieDays: number; startsAt: Date | null; endsAt: Date | null;
  notifyEnabled: boolean; notifyEmail: string | null; positions: PartnerPositions; texts: PartnerTexts; color: BannerColor | null; logoOptions: LogoOptions }): PartnerFormValues {
  return { name: p.name, slug: p.slug, percent: String(p.percent), cookieDays: String(p.cookieDays), startsAt: p.startsAt ? spLocalInput(p.startsAt) : "",
    endsAt: p.endsAt ? spLocalInput(p.endsAt) : "", notifyEnabled: p.notifyEnabled, notifyEmail: p.notifyEmail ?? "", positions: { ...p.positions }, look: lookFormValues(p) };
}
