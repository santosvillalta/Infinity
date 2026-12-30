import { currentUser } from "@/lib/auth";
import { redirect } from "next/navigation";
import { headers } from "next/headers";
import { hasPermission } from "@/modules/auth/rbac";
import { visibleNav } from "@config/admin-menu";
import { storeDefaults } from "@config/store";
import { AdminShell } from "@/components/admin/shell";
import { AccountActions } from "@/components/admin/account-actions";
import { getNavBadges } from "@/modules/insights/insights.service";
import { Suspense } from "react";
import { DraftLifecycle, DraftScope } from "@/components/admin/draft-guard";
import { signOutAction } from "./actions";

export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  const user = await currentUser();
  if (!user) {
    // sem sessão do servidor (B1): só as telas de entrada chegam aqui — o middleware manda as rotas protegidas para o login
    // (sessão vencida, revogada ou de usuário desativado), e cada página protegida usa `requireCurrentUser`
    // quem chegou aqui saiu ou foi desconectado: nenhum rascunho fica no navegador (R-234 B)
    return <div className="adm min-h-screen bg-ad-base text-ad-ink">{children}</div>; // /admin/login (mesmo tema do painel)
  }
  // senha provisória: nada do painel antes da troca (os services também barram — isto é só a experiência)
  if (user.mustChangePassword) {
    const path = (await headers()).get("x-admin-pathname") ?? "";
    if (path !== "/admin/trocar-senha") redirect("/admin/trocar-senha");
    return <main id="conteudo" className="adm min-h-screen bg-ad-base p-4 text-ad-ink"><div className="mx-auto max-w-md pt-10">{children}</div></main>;
  }
  // B1 (R-02): administrador sem verificação em duas etapas — nada do painel antes de ativar (permissões já vêm vazias do servidor)
  if (user.mustEnrollMfa) {
    const path = (await headers()).get("x-admin-pathname") ?? "";
    if (path !== "/admin/seguranca/ativar") redirect("/admin/seguranca/ativar");
    return <main id="conteudo" className="adm min-h-screen bg-ad-base p-4 text-ad-ink"><div className="mx-auto max-w-xl pt-6">{children}</div></main>;
  }
  const nav = visibleNav((p) => hasPermission(user, p));
  const badges = await getNavBadges(user).catch(() => ({}));
  // B1: a própria segurança (2 etapas, códigos, sessões) + sair, para qualquer papel. Dois nós do MESMO componente e da MESMA ação: o texto (expandido e gaveta)
  // e só os ícones (menu recolhido, onde o texto não cabia: UIUX_MENU_E_LINKS.md §9). `key`: o shell renderiza o nó ao lado do ícone (lista de filhos); sem ela o React avisa em modo dev
  const sair = <AccountActions key="conta" signOutAction={signOutAction} />;
  const sairCompacto = <AccountActions key="conta-compacta" compact signOutAction={signOutAction} />;
  // rascunho local (R-234 B): a PESSOA da sessão do servidor é a dona do rascunho; o "Sair" apaga todos
  return <DraftScope userId={user.id}><Suspense fallback={null}><DraftLifecycle /></Suspense><AdminShell nav={nav} user={{ name: user.name, roles: user.roles }} storeName={storeDefaults.name} signOut={sair} signOutCompact={sairCompacto} badges={badges}>{children}</AdminShell></DraftScope>;
}
