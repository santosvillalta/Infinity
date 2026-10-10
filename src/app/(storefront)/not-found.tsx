import Link from "next/link";
import { ArrowRight, MessageCircle, Package, Wrench } from "lucide-react";
import { SearchCombobox } from "@/components/store/search-combobox";

export const metadata = { title: "Página não encontrada" };

/**
 * Prévia UI/UX — 404 da loja (antes: página padrão do Next, em inglês e sem cabeçalho/rodapé).
 * Vale para `notFound()` nas páginas da loja (produto, categoria, pedido…): o cliente continua no layout da loja,
 * com busca e os caminhos principais — ninguém fica num beco sem saída.
 */
export default function StoreNotFound() {
  const paths = [
    { href: "/c", label: "Ver todos os produtos", hint: "Pixels, módulos, placas e componentes", icon: Package },
    { href: "/manutencao", label: "Manutenção de painéis", hint: "Descreva o problema e receba a avaliação", icon: Wrench },
    { href: "/institucional/contato", label: "Falar com o atendimento", hint: "Tire dúvidas antes de comprar", icon: MessageCircle },
  ];
  return (
    <div className="mx-auto max-w-2xl py-10 sm:py-16">
      <p className="text-sm font-semibold uppercase tracking-[0.14em] text-st-muted">Erro 404</p>
      <h1 className="mt-2 text-3xl font-semibold tracking-tight sm:text-4xl">Não encontramos esta página.</h1>
      <p className="mt-3 text-st-muted">O endereço pode ter mudado ou o produto saiu do catálogo. Busque pelo nome ou pelo código impresso na peça:</p>
      <SearchCombobox inputId="busca-404" className="mt-5 max-w-lg" />
      <ul className="mt-8 grid gap-3">
        {paths.map((p) => { const I = p.icon; return (<li key={p.href}>
          <Link href={p.href} className="st-tile"><span className="st-tile-icon grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-st-soft"><I className="h-5 w-5" aria-hidden /></span>
            <span className="min-w-0 flex-1"><span className="block font-medium">{p.label}</span><span className="block text-sm text-st-muted">{p.hint}</span></span>
            <ArrowRight className="st-shift h-4 w-4 text-st-muted" aria-hidden /></Link></li>); })}
      </ul>
      <p className="mt-8 text-sm"><Link href="/" className="font-medium underline underline-offset-4">Voltar para a página inicial</Link></p>
    </div>
  );
}
