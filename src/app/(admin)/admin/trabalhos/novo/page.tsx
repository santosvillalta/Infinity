import { requireCurrentUser } from "@/lib/auth";
import { hasPermission } from "@/modules/auth/rbac";
import { Card, EmptyState, PageHeader } from "@/components/admin/ui";
import { PortfolioCaseForm } from "@/components/admin/portfolio-case-form";
import { listKinds } from "@/modules/portfolio/portfolio-kinds.service";
import { createCaseAction } from "../actions";

export const metadata = { title: "Cadastrar trabalho" };

/** Passo 1 do cadastro: o texto. As fotos e os vídeos vêm na tela do trabalho (precisam do id). Nada vai para a loja sem publicar. */
export default async function NewPortfolioCasePage() {
  const user = await requireCurrentUser();
  const header = <PageHeader title="Cadastrar trabalho" breadcrumbs={[{ label: "Trabalhos", href: "/admin/trabalhos" }, { label: "Cadastrar" }]}
    description="Primeiro o texto; depois você envia as fotos e os vídeos de antes e de depois. O trabalho só aparece na loja quando você publicar." />;
  if (!hasPermission(user, "portfolio.write")) return (<div>{header}<EmptyState title="Sem permissão" description="A tela Trabalhos é só da Administração." /></div>);
  return (<div>{header}<Card className="max-w-3xl p-4 sm:p-6"><h2 className="mb-4 text-base font-semibold">Sobre o serviço</h2><PortfolioCaseForm action={createCaseAction} kinds={(await listKinds()).filter((k) => k.active)} /></Card></div>);
}
