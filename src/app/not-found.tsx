import Link from "next/link";
import { BrandMark, BrandName } from "@/components/store/brand";
import { storeDefaults } from "@config/store";

export const metadata = { title: "Página não encontrada" };

/** Prévia UI/UX — 404 de endereço inexistente (fora de qualquer seção): mesma identidade da loja, em português. */
export default function NotFound() {
  return (
    <div className="store flex min-h-screen flex-col">
      <header className="border-b border-st-line bg-st-surface">
        <div className="mx-auto flex h-16 max-w-7xl items-center px-4 md:px-6 lg:px-8">
          <Link href="/" className="flex min-h-11 items-center gap-2.5" aria-label={`${storeDefaults.name} — início`}><BrandMark id="marca-404" /><BrandName name={storeDefaults.name} /></Link>
        </div>
        <div className="st-rgb-line opacity-70" aria-hidden />
      </header>
      <main id="conteudo" className="mx-auto w-full max-w-2xl flex-1 px-4 py-12 sm:py-20">
        <p className="text-sm font-semibold uppercase tracking-[0.14em] text-st-muted">Erro 404</p>
        <h1 className="mt-2 text-3xl font-semibold tracking-tight sm:text-4xl">Não encontramos esta página.</h1>
        <p className="mt-3 text-st-muted">Confira o endereço ou siga por um destes caminhos:</p>
        <div className="mt-6 flex flex-wrap gap-3">
          <Link href="/" className="st-btn st-btn-primary">Ir para a loja</Link>
          <Link href="/c" className="st-btn st-btn-secondary">Ver produtos</Link>
          <Link href="/institucional/contato" className="st-btn st-btn-secondary">Atendimento</Link>
        </div>
      </main>
    </div>
  );
}
