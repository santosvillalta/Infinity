"use server";
import { runAdminAction } from "@/lib/admin-action";
import { backWith } from "@/lib/admin-feedback";
import { updateSetting } from "@/modules/settings/settings.service";

/**
 * Interruptor OPERACIONAL do Infinity AI (settings.write; auditado em `setting.updated`). Desligar bloqueia novas consultas
 * no SERVIDOR na hora, sem deploy. Ligar aqui não basta: a flag de deploy AI_CHAT_ENABLED também precisa estar ligada.
 */
export async function toggleAiChatAction(fd: FormData) {
  const enable = fd.get("enable") === "1";
  const r = await runAdminAction(async (u) => { await updateSetting(u, "ai.chat.enabled", enable); });
  backWith("/admin/ia", r, enable ? "Consultas por IA reativadas." : "Consultas por IA pausadas para toda a equipe.");
}

/**
 * Bloco 1: interruptor OPERACIONAL da preparação de propostas (settings.write; auditado em `setting.updated`). Desligar
 * impede NOVAS propostas na hora; as já preparadas continuam visíveis/canceláveis até expirar. Não há execução a desligar.
 */
export async function toggleAiProposalsAction(fd: FormData) {
  const enable = fd.get("enable") === "1";
  const r = await runAdminAction(async (u) => { await updateSetting(u, "ai.proposals.enabled", enable); });
  backWith("/admin/ia", r, enable ? "Preparação de propostas reativada." : "Preparação de propostas pausada para toda a equipe.");
}
