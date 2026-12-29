"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { AdminError } from "@/components/errors/admin-error";
import { StoreError } from "@/components/errors/store-error";
import { isAdminPath } from "@/lib/error-screen";

/**
 * R-234 parte A (docs/03-funcionalidades/PAGINA_DE_ERRO.md): pega a falha do LAYOUT da loja ou do painel (o `error.tsx` de cada seção não
 * alcança o layout da própria seção). Sem banco e sem sessão: escolhe a variante pelo endereço. Sem o cabeçalho completo da loja
 * (ele depende do banco): só a marca. Nunca mostra a mensagem do erro.
 */
export default function RootError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  const pathname = usePathname() ?? "/";
  if (isAdminPath(pathname)) return <div className="adm min-h-screen bg-ad-base p-4 text-ad-ink"><AdminError error={error} reset={reset} /></div>;
  return (
    <div className="store flex min-h-screen flex-col">
      <header className="border-b border-st-line bg-st-surface"><div className="mx-auto flex min-h-16 max-w-7xl items-center px-4 md:px-6 lg:px-8"><Link href="/" className="flex min-h-11 items-center text-lg font-semibold">Infinity LED</Link></div></header>
      <main id="conteudo" className="w-full flex-1 px-4"><StoreError reset={reset} /></main>
    </div>
  );
}
