"use server";
import { runAdminAction } from "@/lib/admin-action";
import { backWith } from "@/lib/admin-feedback";
import { generateInterpretation } from "@/modules/ai/ai-insights.service";

const FILTROS = ["periodo", "de", "ate", "canal", "produto", "categoria", "severidade", "tipo"] as const;

/** Gera/atualiza a análise de UM insight. Só recomenda; nada na loja é alterado. */
export async function generateAiAction(fd: FormData) {
  const filtros = Object.fromEntries(FILTROS.map((k) => [k, fd.get(k) ? String(fd.get(k)) : undefined]));
  const insightId = String(fd.get("insightId") ?? "");
  let msg = "";
  const r = await runAdminAction(async (u) => {
    const res = await generateInterpretation(u, { insightId, regenerate: fd.get("regenerate") === "1" }, filtros);
    if (res.status !== "ready") return { error: res.message };
    msg = res.cached ? "Análise reaproveitada: os dados não mudaram desde a última geração." : "Análise gerada.";
  });
  const qs = new URLSearchParams(Object.entries(filtros).filter(([, v]) => v) as [string, string][]).toString();
  backWith(`/admin/insights${qs ? `?${qs}` : ""}`, r, msg);
}
