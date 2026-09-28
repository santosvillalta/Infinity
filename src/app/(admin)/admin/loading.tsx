import { Skeleton } from "@/components/admin/ui";

/** Carregamento progressivo do painel (26A.6): esqueleto com a forma da página enquanto o servidor responde. */
export default function AdminLoading() {
  return (<div role="status" aria-label="Carregando" className="grid gap-5">
    <span className="sr-only">Carregando…</span>
    <div className="grid gap-2"><Skeleton className="h-7 w-56" /><Skeleton className="h-4 w-80 max-w-full" /></div>
    <div className="grid grid-cols-2 gap-3 md:grid-cols-4">{Array.from({ length: 4 }, (_, i) => <Skeleton key={i} className="h-24 rounded-xl" />)}</div>
    <Skeleton className="h-64 rounded-xl" />
    <div className="grid gap-3 md:grid-cols-2"><Skeleton className="h-40 rounded-xl" /><Skeleton className="h-40 rounded-xl" /></div>
  </div>);
}
