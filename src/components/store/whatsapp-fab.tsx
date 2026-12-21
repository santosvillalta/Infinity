"use client";
import { useEffect, useState } from "react";
import { usePathname } from "next/navigation";
import { X } from "lucide-react";
import { WhatsAppIcon } from "@/components/store/whatsapp-icon";
import { BULK_PURCHASE as BULK } from "@config/bulk-purchase";

/**
 * Botão flutuante do WhatsApp (só quando há número configurado). Fica fora das páginas que já oferecem o WhatsApp no
 * próprio conteúdo — orçamento e manutenção: lá ele cobria títulos, campos, erros e ações no celular, e o atalho já está
 * na entrada, na ajuda do fluxo e na confirmação. Lote L1 (docs/03-funcionalidades/UIUX_L1_BOTOES_FLUTUANTES.md): fica fora também
 * do carrinho e do checkout, onde cobria "Continuar para o checkout" no celular (a ajuda continua na própria página).
 *
 * BALÃO DE COMPRA EM QUANTIDADE (docs/03-funcionalidades/COMPRA_EM_QUANTIDADE.md, pedido do dono de 06/12/2026): ao lado do botão, sempre
 * visível (sem hover; igual no celular e no computador). É um elemento À PARTE do botão, que continua redondo e com o mesmo nome — o
 * botão abre a conversa sem texto; o balão abre com a mensagem pronta "Quero comprar em quantidade". SAI do ícone com uma animação curta
 * (uma vez, alguns segundos depois de a página abrir; sem animação com movimento reduzido; globals.css `.st-wa-note`), tem destaque RGB ao redor
 * (`st-rgb-border`) e, entre 640 e 800 px, some enquanto a faixa de estatística/cookies está aberta (não fica por baixo dela). Dá para fechar (X), e a escolha vale
 * até o fim da visita (sessionStorage; nada pessoal). Na página do produto (/p/...) ele NÃO abre, em nenhum tamanho de tela: o cartão de quantidade está colado
 * no botão de comprar e o balão cobriria a compra (celular: barra de compra; notebook 1366×768: "Adicionar ao carrinho" da caixa fixa). O botão redondo continua lá.
 */
const HIDDEN_ON = ["/orcamento", "/manutencao", "/carrinho", "/checkout", "/institucional/contato"];   // Contato: o cartão já tem o WhatsApp (revisão do #119)
export const fabHiddenOn = (path: string | null) => !!path && HIDDEN_ON.some((p) => path === p || path.startsWith(`${p}/`));
/** produto: o balão NÃO abre em tela nenhuma (o cartão de quantidade já está junto do botão de comprar; no notebook 1366×768 o balão cobria o "Adicionar ao carrinho" da caixa fixa). O botão redondo continua. Arq 48, dono 08/12/2026. */
export const noteHiddenOn = (path: string | null) => !!path && (path === "/p" || path.startsWith("/p/"));
export const NOTE_STORAGE_KEY = "infinity.wa-note";

export function WhatsAppFab({ href, bulkHref }: { href: string; bulkHref?: string }) {
  const path = usePathname();
  const [noteOpen, setNoteOpen] = useState(true);
  useEffect(() => { try { if (sessionStorage.getItem(NOTE_STORAGE_KEY) === "closed") setNoteOpen(false); } catch { /* sem armazenamento: o balão segue aberto */ } }, []);
  if (fabHiddenOn(path)) return null;
  const onProduct = noteHiddenOn(path);
  const closeNote = () => { setNoteOpen(false); try { sessionStorage.setItem(NOTE_STORAGE_KEY, "closed"); } catch { /* ignora */ } };
  // `st-wa`: no celular, sobe acima da faixa de estatística e da barra de compra fixa do produto (globals.css, lote L1); `st-wa-note` acompanha.
  // Redondo, só com o ícone; o nome "Falar no WhatsApp" vai para o leitor de tela. Verde #0d7f3f: ícone branco 5,1:1 e ≥ 3:1 nos dois fundos.
  return (<>
    {bulkHref && noteOpen && !onProduct && <aside aria-label="Atalho de compra em grande volume" data-testid="balao-quantidade"
      className="st-wa-note st-rgb-border [--st-rgb-fill:var(--st-surface)] fixed bottom-5 right-[4.75rem] z-30 flex h-14 max-w-[min(15rem,calc(100vw-6.5rem))] items-center rounded-2xl text-st-ink shadow-lg">
      <a href={bulkHref} target="_blank" rel="noopener noreferrer" className="flex h-full min-w-0 items-center rounded-2xl py-1.5 pl-3.5 pr-3 text-left text-[0.8125rem] leading-tight">
        <span><strong className="block font-semibold">{BULK.title}</strong><span className="text-st-muted">{BULK.noteText}</span></span></a>
      {/* cantinho do balão apontando para o botão */}
      <span aria-hidden className="pointer-events-none absolute -right-1.5 top-1/2 h-3 w-3 -translate-y-1/2 rotate-45 border-r-2 border-t-2 border-[var(--st-b)] bg-st-surface" />
      <button type="button" onClick={closeNote} aria-label="Fechar o aviso de compra em grande volume"
        className="absolute -left-2 -top-2 grid h-6 w-6 place-items-center rounded-full border border-st-line-strong bg-st-surface text-st-muted shadow before:absolute before:-inset-2.5 before:content-[''] hover:text-st-ink">
        <X className="h-3.5 w-3.5" aria-hidden /></button>
    </aside>}
    <a href={href} target="_blank" rel="noopener noreferrer" aria-label="Falar no WhatsApp" title="Falar no WhatsApp"
      // Arq 49 (dono, 21/12): na página do produto, no computador, o botão vai para o canto ESQUERDO: à direita ele encostava na caixa de compra. `st-wa-left`: sobe acima do aviso de estatística/cookies, que é um cartão no mesmo canto (globals.css; r252 P-1)
      className={`st-wa fixed bottom-5 right-5 ${onProduct ? "st-wa-left md:left-5 md:right-auto" : ""} z-30 inline-flex h-14 w-14 items-center justify-center rounded-full bg-[#0d7f3f] text-white shadow-lg transition-transform hover:-translate-y-0.5`}>
      <WhatsAppIcon className="h-7 w-7" /></a>
  </>);
}
