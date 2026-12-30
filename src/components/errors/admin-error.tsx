"use client";
import { usePathname, useRouter } from "next/navigation";
import { startTransition, useEffect } from "react";
import { Button, ButtonLink, Card } from "@/components/admin/ui";
import { clearPending } from "@/lib/draft-store";
import { ERROR_TEXT, adminSectionFor } from "@/lib/error-screen";
import { useOnline } from "./use-online";

/**
 * R-234 parte A: corpo da tela de erro do PAINEL (usado por `(admin)/admin/error.tsx` e por `app/error.tsx`). Sem banco, serviços nem sessão.
 * Mostra só o `digest` (código curto do Next que casa com o registro do servidor), nunca a mensagem do erro. A promessa de guardar o que a
 * pessoa digitou (12 horas, textos longos) é a da parte B e vale porque `draft-guard.tsx` existe de verdade (testes: rascunho-local.test.ts).
 * `offline`: só para teste (força a variante "internet caiu"); sem ele, acompanha `navigator.onLine`.
 */
export function AdminError({ error, reset, offline }: { error: Error & { digest?: string }; reset: () => void; offline?: boolean }) {
  const pathname = usePathname() ?? "/admin";
  const router = useRouter();
  const online = useOnline();
  const T = ERROR_TEXT.admin;
  const section = adminSectionFor(pathname);
  const sem = offline ?? !online;
  // a tela de erro é a resposta ao envio que acabou de sair: o texto continua guardado e a resposta de OUTRA tela não pode apagá-lo (r286 M1)
  useEffect(() => { try { clearPending(window.sessionStorage); } catch { /* sem armazenamento da aba: nada a limpar */ } }, []);
  return (
    <Card className="mx-auto mt-4 max-w-xl p-6">
      <div role="alert" data-testid="erro-painel">
        <p className="text-xs font-semibold uppercase tracking-[0.12em] text-ad-muted">{T.eyebrow}</p>
        <h1 className="mt-1 text-xl font-semibold tracking-tight">{T.title}</h1>
        <p className="mt-2 text-sm text-ad-muted">{sem ? T.offline : T.body}</p>
        <div className="mt-5 flex flex-wrap gap-2">
          <Button type="button" onClick={() => startTransition(() => { router.refresh(); reset(); })}>{T.retry}</Button>
          {section
            ? <ButtonLink href={section.href} variant="secondary">Voltar para {section.label}</ButtonLink>
            : <ButtonLink href="/admin" variant="secondary">{T.overview}</ButtonLink>}
        </div>
        {error.digest && <p className="mt-4 text-xs text-ad-muted">{T.code}: {error.digest}</p>}
      </div>
    </Card>
  );
}
