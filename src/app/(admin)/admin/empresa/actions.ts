"use server";
import { revalidatePath } from "next/cache";
import { runAdminAction, formToObject } from "@/lib/admin-action";
import { backWith } from "@/lib/admin-feedback";
import { requireStepUp } from "@/modules/auth/step-up";
import { updateCompany, updateOwnerNoticeSettings, updatePolicy } from "@/modules/store-settings/store-settings.service";
import { updateAlertSettings } from "@/modules/security-alerts/alerts-settings.service";

export async function saveCompanyAction(fd: FormData) {
  let changed: string[] = [];
  // B1: dados da empresa (inclui o WhatsApp da loja) = ação crítica; o campo do código não entra nos dados salvos
  const r = await runAdminAction(async (u) => { await requireStepUp(u, fd, "store.company"); const { stepUpCode: _c, ...data } = formToObject(fd); void _c; changed = (await updateCompany(u, data)).changed; });
  // aqui o layout RAIZ é o certo: nome, contato e WhatsApp aparecem em TODO o site (cabeçalho, rodapé, JSON-LD); só quando salvou (B-3 do #166)
  if (!r.error) revalidatePath("/", "layout");
  backWith("/admin/empresa", r, changed.length ? `Salvo: ${changed.join(", ")}.` : "Nada mudou — os dados já estavam assim.");
}
/** Seção "Avisos por e-mail para a loja" (aviso de venda e de novo pedido de orçamento/manutenção). */
export async function saveOwnerNoticesAction(fd: FormData) {
  let changed: string[] = [];
  // N-1 da revisão do #64: o e-mail dos avisos de venda recebe cada venda paga — quem o trocar lê os pedidos; pede o código do 2FA (B1)
  const r = await runAdminAction(async (u) => { await requireStepUp(u, fd, "store.owner_notices"); changed = (await updateOwnerNoticeSettings(u, { email: String(fd.get("email") ?? ""), quoteRequests: fd.get("quoteRequests") === "on" })).changed; });
  backWith("/admin/empresa", r, changed.length ? `Salvo: ${changed.join(", ")}.` : "Nada mudou — os avisos já estavam assim.");
}
/** Seção "Alertas de segurança por e-mail" (R-23): para onde vão o login errado, o estorno alto, os papéis e as mudanças de dados da empresa. */
export async function saveAlertsEmailAction(fd: FormData) {
  let changed: string[] = [];
  // M-7 da revisão do #70: o destino dos alertas é a ação que desliga a detecção — pede o código do 2FA (B1); o campo do código não entra nos dados
  const r = await runAdminAction(async (u) => { await requireStepUp(u, fd, "store.security_alerts"); changed = (await updateAlertSettings(u, { email: String(fd.get("email") ?? "") })).changed; });
  backWith("/admin/empresa", r, changed.length ? "Salvo: e-mail para alertas de segurança." : "Nada mudou — o e-mail já estava assim.");
}
export async function savePolicyAction(fd: FormData) {
  const key = String(fd.get("key")); const label = String(fd.get("$label") ?? "Política");
  let pending = false;
  // revisão do #69 (P-11): política publicada na loja ("pague por Pix na chave X") = golpe em nome da loja se for sessão roubada
  const r = await runAdminAction(async (u) => { await requireStepUp(u, fd, "store.policy"); pending = (await updatePolicy(u, key, fd.get("text"))).pending; });
  revalidatePath("/institucional", "layout");
  backWith(`/admin/politicas?p=${encodeURIComponent(key)}`, r, pending ? `${label}: texto apagado — a política voltou a ficar pendente.` : `${label} publicada na loja.`);
}
