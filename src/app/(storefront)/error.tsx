"use client";
import { StoreError } from "@/components/errors/store-error";

/**
 * R-234 parte A (docs/03-funcionalidades/PAGINA_DE_ERRO.md): erro ao montar uma página da LOJA. O cabeçalho e o rodapé continuam (o layout da loja
 * está acima desta tela). Não pega erro do próprio layout — para isso há `app/error.tsx`. Nunca mostra a mensagem do erro.
 */
export default function StorefrontError({ reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return <StoreError reset={reset} />;
}
