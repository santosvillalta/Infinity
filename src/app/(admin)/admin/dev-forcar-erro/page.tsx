import { notFound } from "next/navigation";
import { requireCurrentUser } from "@/lib/auth";
import { requirePermission } from "@/modules/auth/rbac";
import { isProductionRuntime } from "@/lib/runtime-guard";

export const dynamic = "force-dynamic";
export const metadata = { title: "Erro forçado (teste)" };

/** SÓ teste/desenvolvimento (R-234 parte A): força um erro ao montar a tela para o teste de ponta a ponta ver a tela de erro do painel. Em produção: 404; exige sessão do painel. */
export default async function ForcarErroPainel() {
  if (isProductionRuntime()) notFound();
  requirePermission(await requireCurrentUser(), "users.write");   // a mesma permissão do mapa de rotas (config/admin-menu.ts)
  throw new Error("ERRO-DE-TESTE-SEGREDO-NAO-MOSTRAR (R-234)");
}
