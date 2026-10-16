import { redirect } from "next/navigation";
import { currentUser } from "@/lib/auth";
import { LoginForm } from "@/components/admin/login-form";
import { LoginShell } from "@/components/admin/login-shell";

export const metadata = { title: "Entrar no painel" };

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ callbackUrl?: string; senha?: string; sessao?: string }> }) {
  if (await currentUser()) redirect("/admin");
  const { callbackUrl, senha, sessao } = await searchParams;
  // prévia UI/UX: mesma identidade da loja (marca ∞ RGB) e do painel (cartão, tokens `ad-*`)
  return (
    <LoginShell title="Entrar no painel" subtitle="Acesso restrito à equipe da loja.">
      {senha === "trocada" && <p role="status" className="mb-4 rounded-lg border border-ad-success/25 bg-ad-success-bg px-3 py-2 text-sm text-ad-success">Senha definida. Entre com a nova senha.</p>}
      {/* B1 (R-02): sessão do servidor vencida (30 min parada / 8 h) ou encerrada (sair, troca de senha, outra tela) */}
      {sessao === "encerrada" && senha !== "trocada" && <p role="status" className="mb-4 rounded-lg border border-ad-info/25 bg-ad-info-bg px-3 py-2 text-sm text-ad-info">Sua sessão terminou (30 minutos sem uso, 8 horas no total ou encerrada). Entre de novo.</p>}
      <LoginForm callbackUrl={callbackUrl ?? "/admin"} />
    </LoginShell>
  );
}
