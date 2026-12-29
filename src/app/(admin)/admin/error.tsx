"use client";
import { AdminError } from "@/components/errors/admin-error";

/** R-234 parte A (docs/03-funcionalidades/PAGINA_DE_ERRO.md): erro ao montar uma tela do PAINEL — o menu lateral continua. */
export default function AdminSegmentError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return <AdminError error={error} reset={reset} />;
}
