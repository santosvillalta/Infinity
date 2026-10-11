import { ButtonLink, Card } from "@/components/admin/ui";
import { currentUser } from "@/lib/auth";
import { hasPermission } from "@/modules/auth/rbac";

export const metadata = { title: "Não encontrado" };

/** Pedido, produto ou outro registro inexistente (`notFound()` no painel): aviso dentro do próprio painel, com saída.
 *  Só mostra os atalhos que o papel da pessoa abre (o servidor continua conferindo cada rota). */
export default async function AdminNotFound() {
  const user = await currentUser();
  const can = (p: "orders.read" | "products.read") => hasPermission(user, p);
  return (
    <Card className="mx-auto mt-4 max-w-xl p-6">
      <p className="text-xs font-semibold uppercase tracking-[0.12em] text-ad-muted">Não encontrado</p>
      <h1 className="mt-1 text-xl font-semibold tracking-tight">Este registro não existe ou foi removido.</h1>
      <p className="mt-2 text-sm text-ad-muted">Confira o link ou procure pela lista{can("orders.read") || can("products.read") ? ": " : "."}
        {[can("orders.read") && "pedidos por número", can("products.read") && "produtos por nome ou código"].filter(Boolean).join(", ")}{can("orders.read") || can("products.read") ? "." : ""}</p>
      <div className="mt-5 flex flex-wrap gap-2">
        {can("orders.read") && <ButtonLink href="/admin/pedidos">Pedidos</ButtonLink>}
        {can("products.read") && <ButtonLink href="/admin/produtos" variant={can("orders.read") ? "secondary" : "primary"}>Produtos</ButtonLink>}
        <ButtonLink href="/admin" variant={can("orders.read") || can("products.read") ? "ghost" : "primary"}>Visão geral</ButtonLink>
      </div>
    </Card>
  );
}
