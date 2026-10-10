import Link from "next/link";
import { redirect } from "next/navigation";
import { currentUser } from "@/lib/auth";
import { LoginForm } from "@/components/admin/login-form";
import { BrandMark } from "@/components/store/brand";
import { storeDefaults } from "@config/store";

export const metadata = { title: "Entrar no painel" };

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ callbackUrl?: string; senha?: string }> }) {
  if (await currentUser()) redirect("/admin");
  const { callbackUrl, senha } = await searchParams;
  // prévia UI/UX: mesma identidade da loja (marca ∞ RGB) e do painel (cartão, tokens `ad-*`)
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
            <h1 className="text-xl font-semibold tracking-tight">Entrar no painel</h1>
            <p className="mb-5 mt-1 text-sm text-ad-muted">Acesso restrito à equipe da loja.</p>
            {senha === "trocada" && <p role="status" className="mb-4 rounded-lg border border-ad-success/25 bg-ad-success-bg px-3 py-2 text-sm text-ad-success">Senha definida. Entre com a nova senha.</p>}
            <LoginForm callbackUrl={callbackUrl ?? "/admin"} />
          </div>
        </div>
        <p className="mt-5 text-center text-xs text-ad-muted"><Link href="/" className="underline underline-offset-2 hover:text-ad-ink">Voltar para a loja</Link></p>
      </div>
    </main>
  );
}
