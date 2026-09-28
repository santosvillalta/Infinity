/**
 * Decisão de acesso a uma rota do painel (Correção 26A). Usada pelo middleware com o usuário relido do BANCO
 * (`loadSessionUser`) — a mesma fonte do menu (`visibleNav` + `hasPermission` no layout) e dos serviços.
 * Nada de bypass por papel: só a permissão explícita da rota (`config/admin-menu.ts: routePermissions`).
 */
import { permissionForAdminPath } from "@config/admin-menu";
import { hasPermission, type SessionUser } from "./rbac";

export type AdminRouteDecision = "public" | "login" | "allow" | "forbidden";

export function adminRouteDecision(pathname: string, authenticated: boolean, user: Pick<SessionUser, "permissions"> | null): AdminRouteDecision {
  if (!pathname.startsWith("/admin") || pathname.startsWith("/admin/login")) return "public";
  if (!authenticated) return "login";
  const required = permissionForAdminPath(pathname);
  if (!required) return "allow"; // ex.: /admin (Visão geral), /admin/trocar-senha — o layout e os serviços cuidam
  return hasPermission(user, required) ? "allow" : "forbidden";
}
