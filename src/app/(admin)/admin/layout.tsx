import { auth, currentUser } from "@/lib/auth";
import { redirect } from "next/navigation";
import { headers } from "next/headers";
import { hasPermission } from "@/modules/auth/rbac";
import { visibleNav } from "@config/admin-menu";
import { storeDefaults } from "@config/store";
import { env } from "@config/env";
import { AdminShell } from "@/components/admin/shell";
import { getNavBadges } from "@/modules/insights/insights.service";
import { signOutAction } from "./actions";

export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  const user = await currentUser();
  if (!user) {
    // sessão válida mas usuário desativado/removido: encerra o acesso já nesta requisição (Etapa 23B)
    if ((await auth())?.user) redirect("/api/auth/signout?callbackUrl=/admin/login");
    return <div className="adm min-h-screen bg-ad-base text-ad-ink">{children}</div>; // /admin/login (mesmo tema do painel)
  }
  // senha provisória: nada do painel antes da troca (os services também barram — isto é só a experiência)
  if (user.mustChangePassword) {
    const path = (await headers()).get("x-admin-pathname") ?? "";
    if (path !== "/admin/trocar-senha") redirect("/admin/trocar-senha");
    return <main id="conteudo" className="adm min-h-screen bg-ad-base p-4 text-ad-ink"><div className="mx-auto max-w-md pt-10">{children}</div></main>;
  }
  // Infinity AI desligada no deploy (padrão): sem item no menu — o painel fica igual ao de antes da IA
  const nav = visibleNav((p) => hasPermission(user, p), { hidden: env.AI_CHAT_ENABLED ? [] : ["/admin/ia"] });
  const badges = await getNavBadges(user).catch(() => ({}));
  const sair = (
    <form action={signOutAction}>
      <button type="submit" className="rounded text-slate-600 underline underline-offset-2 hover:text-slate-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-600 dark:text-slate-400 dark:hover:text-slate-100">Sair</button>
    </form>
  );
  return <AdminShell nav={nav} user={{ name: user.name, roles: user.roles }} storeName={storeDefaults.name} signOut={sair} badges={badges}>{children}</AdminShell>;
}
