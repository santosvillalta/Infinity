import Link from "next/link";
import { BrandLogo } from "@/components/store/brand";
import { storeDefaults } from "@config/store";
import StoreNotFound from "./(storefront)/not-found";

export const metadata = { title: "Página não encontrada" };

/** Destinos do cabeçalho e do rodapé deste 404 (os mesmos da loja; lista fixa, sem consultar o banco). */
const NAV = [{ href: "/c", label: "Produtos" }, { href: "/manutencao", label: "Manutenção" }, { href: "/trabalhos", label: "Projetos" }, { href: "/orcamento", label: "Orçamento" }];
const RODAPE = [{ href: "/institucional/trocas", label: "Trocas e devoluções" }, { href: "/institucional/privacidade", label: "Privacidade" },
  { href: "/institucional/termos", label: "Termos de uso" }, { href: "/institucional/contato", label: "Atendimento" }];

/**
 * Prévia UI/UX — 404 de endereço inexistente (fora de qualquer seção): mesma identidade da loja, em português. Lote L5
 * (docs/03-funcionalidades/UIUX_L5_INSTITUCIONAIS_E_ERROS.md): o corpo é o MESMO do 404 da loja (busca e caminhos), com os links
 * principais e um rodapé simples. Continua sem o layout completo da loja: endereço inexistente chega muito de robô, e o layout
 * consulta o banco a cada acesso.
 */
export default function NotFound() {
  return (
    <div className="store flex min-h-screen flex-col">
      <header className="border-b border-st-line bg-st-surface">
        <div className="mx-auto flex min-h-16 max-w-7xl flex-wrap items-center gap-x-6 gap-y-1 px-4 py-2 md:px-6 lg:px-8">
          <Link href="/" className="flex min-h-11 items-center" aria-label={`${storeDefaults.name} — início`}><BrandLogo variant="compacta" className="h-7 w-auto md:h-8" /></Link>
          <nav aria-label="Principal" className="flex flex-wrap gap-x-5">
            {NAV.map((l) => <Link key={l.href} href={l.href} className="inline-flex min-h-11 items-center text-[0.95rem] font-medium text-st-muted hover:text-st-ink"><span className="st-link py-0.5">{l.label}</span></Link>)}
          </nav>
        </div>
        <div className="st-rgb-line opacity-70" aria-hidden />
      </header>
      <main id="conteudo" className="w-full flex-1 px-4"><StoreNotFound /></main>
      <footer className="border-t border-st-line text-xs text-st-muted">
        <nav aria-label="Rodapé" className="mx-auto flex max-w-3xl flex-wrap items-center justify-center gap-x-5 gap-y-2 px-4 py-6">
          {RODAPE.map((l) => <Link key={l.href} href={l.href} className="ui-link inline-flex min-h-10 items-center">{l.label}</Link>)}
        </nav>
      </footer>
    </div>
  );
}
