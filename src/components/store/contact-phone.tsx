/**
 * Telefone da loja por extenso, como link `tel:` (transparência para o Merchant, 18/11/2026). Usado no rodapé e no Contato; o texto e o link vêm de
 * `storeContact()` (número do painel, via `formatBrPhone`). Sem número válido não desenha nada. Alvo de toque de 44 px (min-h-11).
 */
export function ContactPhone({ display, tel, label = "Telefone", className }: { display: string | null | undefined; tel: string | null | undefined; label?: string; className?: string }) {
  if (!display || !tel) return null;
  return (<p className={className}>{label}: <a href={tel} className="ui-link inline-flex min-h-11 items-center font-medium text-st-ink">{display}</a></p>);
}
