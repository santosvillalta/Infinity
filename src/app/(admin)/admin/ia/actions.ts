"use server";
import { runAdminAction } from "@/lib/admin-action";
import { backWith } from "@/lib/admin-feedback";
import { getSetting, updateSetting } from "@/modules/settings/settings.service";
import { ValidationError } from "@/lib/errors";
import { policyOf } from "@/modules/ai/actions/policy";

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
/**
 * AI-05: interruptor OPERACIONAL da EXECUÇÃO confirmada (settings.write; auditado). Desligar impede novas execuções na
 * hora; execuções em andamento terminam ou são reconciliadas pelo job. Nada já executado é desfeito.
 */
export async function toggleAiActionsAction(fd: FormData) {
  const enable = fd.get("enable") === "1";
  const r = await runAdminAction(async (u) => { await updateSetting(u, "ai.actions.enabled", enable); });
  backWith("/admin/ia", r, enable ? "Execução de propostas confirmadas reativada." : "Execução de propostas pausada para toda a equipe.");
}

/** AI-05: pausa/reativa UMA ação (lista `ai.actions.paused`). Só nomes da política são aceitos. */
export async function toggleAiActionPausedAction(fd: FormData) {
  const tool = String(fd.get("tool") ?? ""); const pause = fd.get("pause") === "1";
  const r = await runAdminAction(async (u) => {
    if (!policyOf(tool)?.executable) throw new ValidationError("Ação desconhecida.", "tool");
    const cur = await getSetting<unknown>("ai.actions.paused", []);
    const list = new Set(Array.isArray(cur) ? cur.filter((x): x is string => typeof x === "string") : []);
    if (pause) list.add(tool); else list.delete(tool);
    await updateSetting(u, "ai.actions.paused", [...list].sort());
  });
  backWith("/admin/ia", r, pause ? "Ação pausada." : "Ação reativada.");
}

export async function toggleAiProposalsAction(fd: FormData) {
  const enable = fd.get("enable") === "1";
  const r = await runAdminAction(async (u) => { await updateSetting(u, "ai.proposals.enabled", enable); });
  backWith("/admin/ia", r, enable ? "Preparação de propostas reativada." : "Preparação de propostas pausada para toda a equipe.");
}
