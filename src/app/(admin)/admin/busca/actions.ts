"use server";
import { runAdminAction } from "@/lib/admin-action";
import { backWith } from "@/lib/admin-feedback";
import { executeConfirmedTool } from "@/modules/ai/tools";
import { addSearchAlias, deactivateSearchAlias } from "@/modules/search/search-aliases.service";
import { changeAttentionState } from "@/modules/attention/tracking.service";
import { generateInterpretation } from "@/modules/ai/ai-insights.service";
import { safeAdminPath } from "@/lib/admin-redirect";

const s = (fd: FormData, k: string) => (fd.get(k) == null ? undefined : String(fd.get(k)));
const back = (fd: FormData) => safeAdminPath(s(fd, "back"), "/admin/busca", { prefix: "/admin/busca" });

/** Adicionar termo (confirmação humana = este clique). Vindo de insight passa pela ferramenta tipada (auditada como tal). */
export async function addAliasAction(fd: FormData) {
  const [type, targetId] = (s(fd, "target") ?? "").split(":");
  const input = {
    term: s(fd, "term") ?? "", kind: s(fd, "kind") ?? "synonym",
    target: type === "product" ? { type, productId: targetId } : type === "category" ? { type, categoryId: targetId } : { type: "term", term: s(fd, "targetTerm") ?? "" },
    reason: s(fd, "reason") || undefined, insightId: s(fd, "insightId") || undefined, allowConflict: s(fd, "allowConflict") === "1",
  };
  let msg = "";
  const r = await runAdminAction(async (u) => {
    const res = (input.insightId ? await executeConfirmedTool(u, "addSearchAlias", input, { confirmedByHuman: true, insightId: input.insightId }) : await addSearchAlias(u, input)) as Awaited<ReturnType<typeof addSearchAlias>>;
    if (res.status === "duplicate") { msg = "Este termo já existe para esse destino — nada foi duplicado."; return; }
    if (res.status === "conflict") return { error: `“${input.term}” já aponta para ${res.conflicts.map((c) => c.target).join(", ")}. Confirme “manter os dois destinos” se for intencional.` };
    msg = res.verification.verified ? `Termo adicionado e verificado: ${res.verification.detail}.` : `Termo adicionado, mas a verificação não confirmou: ${res.verification.detail}.`;
  });
  backWith(back(fd), r, msg);
}

export async function deactivateAliasAction(fd: FormData) {
  const r = await runAdminAction(async (u) => { await deactivateSearchAlias(u, { id: s(fd, "id") ?? "", reason: s(fd, "reason") || undefined }); });
  backWith(back(fd), r, "Termo desativado. O histórico foi mantido e a busca volta a funcionar como antes.");
}

const MOTIVOS: Record<string, string> = { irrelevante: "irrelevante", conhecido: "já conhecido", falso_positivo: "falso positivo", dados_insuficientes: "dados insuficientes", outro: "outro" };

/** Descartar com motivo simples (vira nota no Centro de Atenção; guardado como sinal, não muda regra nem modelo). */
export async function discardAction(fd: FormData) {
  const motivo = MOTIVOS[s(fd, "motivo") ?? ""] ?? "outro";
  const r = await runAdminAction(async (u) => {
    await changeAttentionState(u, { attentionId: s(fd, "attentionId") ?? "", to: "ignorado", version: Number(s(fd, "version") ?? "0"), note: `Motivo: ${motivo}` });
  });
  backWith(back(fd), r, `Descartado (${motivo}). Se voltar com evidência nova, ele reaparece.`);
}

export async function generateSearchAiAction(fd: FormData) {
  let msg = "";
  const r = await runAdminAction(async (u) => {
    const res = await generateInterpretation(u, { insightId: s(fd, "insightId") ?? "", regenerate: s(fd, "regenerate") === "1" }, { periodo: s(fd, "periodo") ?? "30d" });
    if (res.status !== "ready") return { error: res.message };
    msg = res.cached ? "Análise reaproveitada: os dados não mudaram." : "Análise gerada.";
  });
  backWith(back(fd), r, msg);
}
