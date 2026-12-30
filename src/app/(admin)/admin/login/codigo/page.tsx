import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { currentUser } from "@/lib/auth";
import { safeAdminPath } from "@/lib/admin-redirect";
import { adminSecurity as C } from "@config/admin-security";
import { LoginShell } from "@/components/admin/login-shell";
import { LoginCodeForm } from "@/components/admin/login-code-form";
import { brand } from "@config/brand-text";

export const metadata = { title: "Código de verificação" };
export const dynamic = "force-dynamic";

/** 2º passo do login (B1 — R-02): a senha já foi conferida; falta o código do aplicativo autenticador (ou um de recuperação). */
export default async function LoginCodePage({ searchParams }: { searchParams: Promise<{ callbackUrl?: string }> }) {
  if (await currentUser()) redirect("/admin");
  if (!(await cookies()).get(C.cookies.challenge)) redirect("/admin/login");             // sem desafio aberto: começa pela senha
  const { callbackUrl } = await searchParams;
  return (
    <LoginShell title="Digite o código do celular" subtitle={`Abra o aplicativo autenticador do seu celular e digite o código de 6 dígitos ${brand.of}.`}>
      <LoginCodeForm callbackUrl={safeAdminPath(callbackUrl ?? "/admin")} />
    </LoginShell>
  );
}
