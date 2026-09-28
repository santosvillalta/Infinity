import { redirect } from "next/navigation";
import { currentUser } from "@/lib/auth";
import { LoginForm } from "@/components/admin/login-form";

export const metadata = { title: "Entrar no painel" };

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ callbackUrl?: string; senha?: string }> }) {
  if (await currentUser()) redirect("/admin");
  const { callbackUrl, senha } = await searchParams;
  return (
    <main className="mx-auto flex min-h-screen max-w-sm flex-col justify-center p-6">
      <h1 className="mb-6 text-xl font-semibold">Painel administrativo</h1>
      {senha === "trocada" && <p role="status" className="mb-4 rounded-md border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm text-emerald-900">Senha definida. Entre com a nova senha.</p>}
      <LoginForm callbackUrl={callbackUrl ?? "/admin"} />
    </main>
  );
}
