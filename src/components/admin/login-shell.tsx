import Link from "next/link";
import { BrandMark } from "@/components/store/brand";
import { storeDefaults } from "@config/store";

/** Moldura das telas de entrada do painel (login e código do 2º passo): mesma identidade da loja e do painel. */
export function LoginShell({ title, subtitle, children }: { title: string; subtitle: string; children: React.ReactNode }) {
  return (
    <main className="flex min-h-screen flex-col items-center justify-center px-4 py-10">
      <div className="w-full max-w-sm">
        <div className="mb-6 flex items-center gap-2.5">
          <BrandMark id="marca-login-painel" className="h-8 w-8" />
          <span className="leading-tight"><span className="block text-base font-semibold">{storeDefaults.name}</span><span className="block text-xs text-ad-muted">Painel da loja</span></span>
        </div>
        <div className="overflow-hidden rounded-2xl border border-ad-line bg-ad-raised shadow-[var(--ad-shadow)]">
          <div aria-hidden="true" className="ad-rgb-line opacity-80" />
          <div className="p-6">
            <h1 className="text-xl font-semibold tracking-tight">{title}</h1>
            <p className="mb-5 mt-1 text-sm text-ad-muted">{subtitle}</p>
            {children}
          </div>
        </div>
        <p className="mt-5 text-center text-xs text-ad-muted"><Link href="/" className="underline underline-offset-2 hover:text-ad-ink">Voltar para a loja</Link></p>
      </div>
    </main>
  );
}
