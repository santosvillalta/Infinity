/**
 * Manutenção guiada — lógica do fluxo (sem JSX, testável). A interface guarda o estado; o SERVIDOR valida tudo.
 * Rótulos vêm da taxonomia única (config/maintenance.ts); aqui só se trabalha com CÓDIGOS.
 */
import { AFFECTED_MODULES, issueByCode, MAINTENANCE_GROUPS, PANEL_ENVIRONMENTS, UNKNOWN_ISSUE_CODE } from "@config/maintenance";

export type Panel = { model: string; brand: string; pitch: string; environment: string; affectedModules: string };
export type Contact = { name: string; phone: string; email: string };
export type WizardState = { issues: string[]; details: string; panel: Panel; contact: Contact; photoCount: number };
export const STEPS = [{ n: 1, label: "O problema" }, { n: 2, label: "Seu painel" }, { n: 3, label: "Fotos" }, { n: 4, label: "Contato" }] as const;
export const emptyPanel: Panel = { model: "", brand: "", pitch: "", environment: "", affectedModules: "" };

/** Marca/desmarca um sintoma (código conhecido). Ordem de seleção preservada. */
export function toggleIssue(selected: string[], code: string): string[] {
  if (!issueByCode(code)) return selected;
  return selected.includes(code) ? selected.filter((c) => c !== code) : [...selected, code];
}
export const selectUnknown = (selected: string[]) => (selected.includes(UNKNOWN_ISSUE_CODE) ? selected : [...selected, UNKNOWN_ISSUE_CODE]);

/** Quantos sintomas marcados em cada grupo (para o selo no cartão da categoria). */
export function countByGroup(selected: string[]): Record<string, number> {
  const out: Record<string, number> = {};
  for (const c of selected) { const g = issueByCode(c)?.group; if (g) out[g] = (out[g] ?? 0) + 1; }
  return out;
}

/** Corpo enviado ao servidor: SÓ campos do schema, sem vazios (o servidor é `.strict()`). */
export function buildPayload(s: WizardState, idempotencyKey: string) {
  const panel = Object.fromEntries(Object.entries(s.panel).map(([k, v]) => [k, v.trim()]).filter(([, v]) => v !== "")) as Partial<Panel>;
  return {
    issues: s.issues,
    ...(s.details.trim() ? { details: s.details.trim() } : {}),
    panel,
    contact: { name: s.contact.name.trim(), phone: s.contact.phone.trim(), email: s.contact.email.trim() },
    idempotencyKey,
  };
}

/** Resumo em linguagem simples para a revisão antes do envio. */
export function summarize(s: WizardState) {
  const labelOf = (list: readonly { code: string; label: string }[], code: string) => list.find((x) => x.code === code)?.label ?? null;
  const panel = [
    s.panel.model.trim() && `Modelo: ${s.panel.model.trim()}`, s.panel.brand.trim() && `Marca: ${s.panel.brand.trim()}`, s.panel.pitch.trim() && `Pitch: ${s.panel.pitch.trim()}`,
    s.panel.environment && s.panel.environment !== "unknown" && labelOf(PANEL_ENVIRONMENTS, s.panel.environment),
    s.panel.affectedModules && s.panel.affectedModules !== "unknown" && `Módulos afetados: ${labelOf(AFFECTED_MODULES, s.panel.affectedModules)}`,
  ].filter(Boolean) as string[];
  return {
    issues: s.issues.map((c) => issueByCode(c)?.label ?? c),
    details: s.details.trim() || null,
    panel: panel.length ? panel : ["Não informado"],
    photos: s.photoCount === 0 ? "Nenhuma foto" : s.photoCount === 1 ? "1 foto" : `${s.photoCount} fotos`,
    contact: [s.contact.name.trim(), s.contact.phone.trim(), s.contact.email.trim()].filter(Boolean),
  };
}

/** Para onde levar o cliente quando o servidor aponta um erro. */
export function stepForField(field: string | null | undefined): 1 | 2 | 3 | 4 {
  if (field === "issues" || field === "details") return 1;
  if (field === "panel") return 2;
  if (field === "photos") return 3;
  return 4;
}

/** Ajuda local (o servidor valida de novo). */
export function contactErrors(c: Contact): Partial<Record<keyof Contact, string>> {
  const e: Partial<Record<keyof Contact, string>> = {};
  if (c.name.trim().length < 2) e.name = "Informe seu nome.";
  const digits = c.phone.replace(/\D/g, "");
  if (digits.length < 10 || digits.length > 13) e.phone = "Informe um telefone/WhatsApp com DDD.";
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(c.email.trim())) e.email = "Informe um e-mail válido.";
  return e;
}

/** Mensagem para o WhatsApp (se houver número real): SÓ número da solicitação e sintomas — sem nome/telefone/e-mail. */
export function whatsappText(quoteNumber: string, issues: string[]) {
  const labels = issues.map((c) => issueByCode(c)?.label).filter(Boolean).slice(0, 6);
  return `Olá! Enviei a solicitação de manutenção #${quoteNumber} pelo site.${labels.length ? ` Sintomas: ${labels.join("; ")}.` : ""}`;
}

export const primaryGroups = MAINTENANCE_GROUPS.filter((g) => !g.secondary);
export const secondaryGroups = MAINTENANCE_GROUPS.filter((g) => g.secondary);
