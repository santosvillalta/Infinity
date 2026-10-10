"use client";
import { usePathname } from "next/navigation";

/** Prévia UI/UX — no checkout ("modo foco") mostra `focus` no lugar de `children` (ex.: rodapé mínimo em vez do completo).
 *  Os dois vêm prontos do servidor; aqui só se escolhe qual exibir pela rota. */
export function FocusAware({ children, focus }: { children: React.ReactNode; focus: React.ReactNode }) {
  const pathname = usePathname() ?? "/";
  return <>{pathname.startsWith("/checkout") ? focus : children}</>;
}
