import { ButtonLink, Card } from "@/components/admin/ui";

export const metadata = { title: "Não encontrado" };

/** Pedido, produto ou outro registro inexistente (`notFound()` no painel): aviso dentro do próprio painel, com saída. */
export default function AdminNotFound() {
  return (
    <Card className="mx-auto mt-4 max-w-xl p-6">
      <p className="text-xs font-semibold uppercase tracking-[0.12em] text-ad-muted">Não encontrado</p>
      <h1 className="mt-1 text-xl font-semibold tracking-tight">Este registro não existe ou foi removido.</h1>
      <p className="mt-2 text-sm text-ad-muted">Confira o link ou procure pela lista: pedidos por número, produtos por nome ou código.</p>
      <div className="mt-5 flex flex-wrap gap-2">
        <ButtonLink href="/admin/pedidos">Pedidos</ButtonLink>
        <ButtonLink href="/admin/produtos" variant="secondary">Produtos</ButtonLink>
        <ButtonLink href="/admin" variant="ghost">Visão geral</ButtonLink>
      </div>
    </Card>
  );
}
