/** Formatação da tela Parceiros. Puro, sem banco — reaproveita o da central de promoções e o período dos indicadores. */
import type { PartnerFormValues } from "@/components/admin/partner-form";
import { DEFAULT_POSITIONS, type PartnerPositions } from "@/modules/partners/partner-display";
import { partnersConfig as P } from "@config/partners";
import { brl, fmtDateTime, spLocalInput } from "../promocoes/format";

export { brl, fmtDateTime };

export const EMPTY_PARTNER_FORM: PartnerFormValues = { name: "", slug: "", percent: "10", cookieDays: String(P.defaultCookieDays), startsAt: "", endsAt: "",
  notifyEnabled: true, notifyEmail: "", positions: { ...DEFAULT_POSITIONS } };

export function partnerToForm(p: { name: string; slug: string; percent: number; cookieDays: number; startsAt: Date | null; endsAt: Date | null;
  notifyEnabled: boolean; notifyEmail: string | null; positions: PartnerPositions }): PartnerFormValues {
  return { name: p.name, slug: p.slug, percent: String(p.percent), cookieDays: String(p.cookieDays), startsAt: p.startsAt ? spLocalInput(p.startsAt) : "",
    endsAt: p.endsAt ? spLocalInput(p.endsAt) : "", notifyEnabled: p.notifyEnabled, notifyEmail: p.notifyEmail ?? "", positions: { ...p.positions } };
}
