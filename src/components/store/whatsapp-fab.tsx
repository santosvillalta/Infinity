"use client";
import { usePathname } from "next/navigation";
import { MessageCircle } from "lucide-react";

/**
 * Botão flutuante do WhatsApp (só quando há número configurado). Fica fora das páginas que já oferecem o WhatsApp no
 * próprio conteúdo — orçamento e manutenção: lá ele cobria títulos, campos, erros e ações no celular, e o atalho já está
 * na entrada, na ajuda do fluxo e na confirmação. Lote L1 (docs/03-funcionalidades/UIUX_L1_BOTOES_FLUTUANTES.md): fica fora também
 * do carrinho e do checkout, onde cobria "Continuar para o checkout" no celular (a ajuda continua na própria página).
 */
const HIDDEN_ON = ["/orcamento", "/manutencao", "/carrinho", "/checkout", "/institucional/contato"];   // Contato: o cartão já tem o WhatsApp (revisão do #119)
export const fabHiddenOn = (path: string | null) => !!path && HIDDEN_ON.some((p) => path === p || path.startsWith(`${p}/`));

export function WhatsAppFab({ href }: { href: string }) {
  const path = usePathname();
  if (fabHiddenOn(path)) return null;
  // `st-wa`: no celular, sobe acima da faixa de estatística e da barra de compra fixa do produto (globals.css, lote L1).
  // Redondo, só com o ícone; o nome "Falar no WhatsApp" vai para o leitor de tela. Verde #0d7f3f: ícone branco 5,1:1 e ≥ 3:1 nos dois fundos.
  return (<a href={href} target="_blank" rel="noopener noreferrer" aria-label="Falar no WhatsApp" title="Falar no WhatsApp"
    className="st-wa fixed bottom-5 right-5 z-30 inline-flex h-14 w-14 items-center justify-center rounded-full bg-[#0d7f3f] text-white shadow-lg transition-transform hover:-translate-y-0.5">
    <MessageCircle className="h-7 w-7" aria-hidden /></a>);
}
