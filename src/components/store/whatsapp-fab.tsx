"use client";
import { usePathname } from "next/navigation";

/**
 * Botão flutuante do WhatsApp (só quando há número configurado). Fica fora das páginas que já oferecem o WhatsApp no
 * próprio conteúdo — orçamento e manutenção: lá ele cobria títulos, campos, erros e ações no celular, e o atalho já está
 * na entrada, na ajuda do fluxo e na confirmação. Nas demais páginas, o comportamento é o mesmo de antes.
 */
const HIDDEN_ON = ["/orcamento", "/manutencao"];
export const fabHiddenOn = (path: string | null) => !!path && HIDDEN_ON.some((p) => path === p || path.startsWith(`${p}/`));

export function WhatsAppFab({ href }: { href: string }) {
  const path = usePathname();
  if (fabHiddenOn(path)) return null;
  // `st-wa`: no celular, sobe acima da barra de compra fixa da página de produto (globals.css)
  return (<a href={href} target="_blank" rel="noopener noreferrer" aria-label="Falar no WhatsApp"
    className="st-wa fixed bottom-5 right-5 z-30 rounded-full bg-green-600 px-4 py-3 text-sm font-medium text-white shadow-lg transition-transform hover:-translate-y-0.5">WhatsApp</a>);
}
