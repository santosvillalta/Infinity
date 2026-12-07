import Link from "next/link";
import { WhatsAppIcon } from "@/components/store/whatsapp-icon";
import { BULK_PURCHASE as T, bulkWhatsappHref } from "@config/bulk-purchase";

/**
 * Aviso destacado de COMPRA EM QUANTIDADE (docs/03-funcionalidades/COMPRA_EM_QUANTIDADE.md). Sem estado, sem hover: o texto e o botão estão
 * sempre à vista, no celular e no computador. Com WhatsApp configurado o botão abre a conversa com a mensagem pronta (na página do
 * produto, com o nome dele); sem WhatsApp, o caminho é o orçamento. Só convida a negociar: nunca promete desconto, preço nem quantidade mínima.
 *  - `card`: cartão do produto, do carrinho, do catálogo e do início, com destaque RGB ao redor (`st-rgb-border`, o degradê da marca)
 *  - `strip`: faixa do rodapé, em todas as páginas da loja, entre duas linhas RGB (`st-rgb-line`)
 */
type Props = { variant: "card" | "strip"; whatsappUrl: string | null; productName?: string | null; quoteHref?: string; className?: string };

const GREEN = "bg-[#0d7f3f] text-white hover:bg-[#0b6d36]";   // o mesmo verde do botão flutuante (L1): branco 5,1:1
const BTN = `st-btn min-h-11 w-full justify-center px-5 text-sm font-semibold sm:w-auto ${GREEN}`;

export function BulkBuyNotice({ variant, whatsappUrl, productName, quoteHref = "/orcamento", className = "" }: Props) {
  const wa = whatsappUrl ? bulkWhatsappHref(whatsappUrl, productName) : null;
  const text = wa ? T.text : T.quoteText;
  const action = wa
    ? <a href={wa} target="_blank" rel="noopener noreferrer" className={BTN}><WhatsAppIcon className="h-4 w-4" />{T.button}</a>
    : <Link href={quoteHref} className={BTN}>{T.quoteButton}</Link>;

  if (variant === "strip") {
    return (<section aria-label="Compra em grande volume (rodapé)" data-testid="aviso-quantidade-rodape" className={`bg-st-soft ${className}`}>
      <div aria-hidden className="st-rgb-line" />
      <div className="mx-auto flex max-w-7xl flex-col gap-3 px-4 py-5 md:flex-row md:items-center md:justify-between md:gap-6 md:px-6 lg:px-8">
        <p className="flex items-start gap-3 text-base md:items-center">
          <span aria-hidden className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-[#0d7f3f] text-white"><WhatsAppIcon className="h-5 w-5" /></span>
          <span><strong className="font-semibold">{T.title}</strong> <span className="text-st-muted">{text}</span></span>
        </p>
        <div className="md:shrink-0">{action}</div>
      </div>
      <div aria-hidden className="st-rgb-line" />
    </section>);
  }

  return (<section aria-label="Compra em grande volume" data-testid="aviso-quantidade"
    className={`st-rgb-border rounded-2xl p-4 ${className}`}>
    <div className="flex items-start gap-3">
      <span aria-hidden className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-[#0d7f3f] text-white"><WhatsAppIcon className="h-5 w-5" /></span>
      <div className="min-w-0">
        <p className="font-semibold leading-snug">{T.title}</p>
        <p className="mt-0.5 text-sm text-st-muted">{text}</p>
      </div>
    </div>
    <div className="mt-3 flex flex-col gap-2 sm:flex-row sm:items-center sm:gap-4">
      {action}
      {wa && <Link href={quoteHref} className="ui-link inline-flex min-h-11 items-center justify-center text-sm sm:justify-start">{T.orElseQuote}</Link>}
    </div>
  </section>);
}
