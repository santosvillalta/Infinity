import Link from "next/link";
import type { ReactNode } from "react";
import { FileText, History, PackageCheck, Truck } from "lucide-react";

const BENEFITS = [
  { Icon: PackageCheck, title: "Acompanhe seus pedidos", text: "Pagamento, preparação e envio num só lugar." },
  { Icon: History, title: "Histórico completo", text: "O que você comprou, quantidades e valores." },
  { Icon: Truck, title: "Entrega", text: "Transportadora e código de rastreio quando disponíveis." },
  { Icon: FileText, title: "Documentos", text: "Nota fiscal do pedido quando for emitida." },
];

/** Moldura das telas de entrar/criar conta: formulário + vantagens (a conta é vantagem, não barreira para comprar). */
export function AuthShell({ title, lead, children, benefits = true }: { title: string; lead: string; children: ReactNode; benefits?: boolean }) {
  const form = (<section aria-labelledby="conta-t" className="lg:order-2">
    <h1 id="conta-t" className="text-2xl font-semibold tracking-tight sm:text-3xl">{title}</h1>
    <p className="mt-2 text-st-muted">{lead}</p>
    <div className="mt-6">{children}</div>
    <p className="mt-4 text-sm text-st-muted">Prefere não criar conta? Você pode <Link href="/c" className="underline">comprar como visitante</Link> ou{" "}
      <Link href="/meus-pedidos" className="underline">consultar um pedido sem entrar</Link>.</p>
  </section>);
  if (!benefits) return <div className="mx-auto max-w-md py-4 lg:py-8">{form}</div>;
  return (<div className="mx-auto grid max-w-5xl gap-10 py-4 lg:grid-cols-[minmax(0,1fr)_24rem] lg:items-start lg:py-8">
    {form}
    <aside aria-label="Vantagens da conta" className="lg:order-1 lg:pt-16">
      <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-1">
        {BENEFITS.map(({ Icon, title, text }) => (<li key={title} className="flex gap-3 rounded-2xl bg-st-soft p-4">
          <span aria-hidden className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-st-surface"><Icon className="h-5 w-5" /></span>
          <span><span className="block font-medium">{title}</span><span className="block text-sm text-st-muted">{text}</span></span></li>))}
      </ul>
    </aside>
  </div>);
}
