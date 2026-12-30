import Link from "next/link";
import { ArrowLeft, CheckCircle2, Package, RotateCcw, ShieldCheck } from "lucide-react";
import { requireCustomer } from "@/lib/customer-session";
import { getCustomerCase, markCustomerRead } from "@/modules/support/support.service";
import { STAFF_CONVERSATION_SAFETY_NOTE } from "@/modules/support/support-model";
import { StatusBadge, dateBR } from "@/components/store/account/order-ui";
import { SupportThread } from "@/components/store/account/support-thread";
import { ReplyToCase } from "@/components/store/account/support-ui";
import { NotAccessible } from "@/components/store/account/not-accessible";
import { ItemThumb } from "@/components/store/account/item-thumb";
import { AutoRefresh } from "@/components/auto-refresh";
import { supportConfig } from "@config/support";
import { brand } from "@config/brand-text";

export const dynamic = "force-dynamic";
export const metadata = { title: `Conversa ${brand.with}`, robots: { index: false } };

/**
 * Conversa do PRÓPRIO cliente com a Infinity (26A.2): situação em linguagem humana, contexto (links), mensagens em ordem
 * e o campo de resposta logo abaixo. Resolvida → "responda para reabrir". Abrir = marcar como lido.
 */
export default async function SupportCasePage({ params, searchParams }: { params: Promise<{ numero: string }>; searchParams: Promise<{ enviado?: string; todas?: string }> }) {
  const [{ numero }, sp] = await Promise.all([params, searchParams]);
  const me = await requireCustomer("/minha-conta/suporte");
  const c = await getCustomerCase(me.id, numero, { all: sp.todas === "1" });
  if (!c) return <NotAccessible title="Não foi possível acessar este atendimento." hint="Confira o número ou veja a lista das suas conversas." backHref="/minha-conta/suporte" backLabel="Minhas conversas" me={me} />;
  if (c.unread) await markCustomerRead(me.id, c.id);
  const resolved = c.status === "resolved";
  return (<div className="grid grid-cols-[minmax(0,1fr)] max-w-3xl gap-6">
    <Link href="/minha-conta/suporte" className="-mb-2 inline-flex min-h-10 w-fit items-center gap-1 text-sm text-st-muted hover:text-st-ink"><ArrowLeft className="h-4 w-4" aria-hidden />Atendimento</Link>
    {sp.enviado === "1" && <p role="status" className="flex items-start gap-2 rounded-2xl bg-st-soft p-4 text-sm"><CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />Conversa iniciada. Recebemos sua mensagem — a equipe {brand.name} vai responder aqui e você também recebe um aviso por e-mail.</p>}
    <header className="grid gap-2">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0"><h1 className="break-words text-2xl font-semibold tracking-tight sm:text-3xl">{c.subject}</h1>
          <p className="text-sm text-st-muted">{[c.intentLabel, `Conversa #${c.number}`, `iniciada em ${dateBR(c.createdAt, true)}`].filter(Boolean).join(" · ")}</p></div>
        <StatusBadge label={c.statusLabel} tone={c.statusTone} />
      </div>
      <p className="text-sm">{resolved ? "Este atendimento foi marcado como resolvido." : c.statusHint}</p>
      <AutoRefresh marker={c.messages.filter((m) => m.author === "staff").at(-1)?.id ?? "-"} message={`A equipe ${brand.name} respondeu`} />
      {c.orderNumber && <p className="flex flex-wrap gap-2 text-sm">
        <Link href={`/minha-conta/pedidos/${c.orderNumber}`} className="st-btn st-btn-secondary min-h-11"><Package className="h-4 w-4" aria-hidden />Ver pedido #{c.orderNumber}</Link>
        {c.aboutReturn && <Link href={`/minha-conta/pedidos/${c.orderNumber}#pos-venda`} className="st-btn st-btn-secondary min-h-11"><RotateCcw className="h-4 w-4" aria-hidden />Ver devolução</Link>}</p>}
      {/* "Tire sua dúvida sobre este produto": o produto da conversa; link para a loja só enquanto ele estiver publicado */}
      {c.product && <div className="flex items-center gap-3.5 rounded-2xl border border-st-line bg-st-surface p-3" data-testid="produto-da-duvida">
        <ItemThumb thumb={c.product.thumb} size="md" />
        <div className="min-w-0"><p className="font-semibold [overflow-wrap:anywhere]">{c.product.name}</p>
          <p className="text-sm text-st-muted">Código {c.product.sku}</p>
          {c.product.slug ? <Link href={`/p/${c.product.slug}`} className="inline-flex min-h-10 items-center text-sm"><span className="ui-link">Ver o produto</span></Link>
            : <p className="text-sm text-st-muted">Este produto não está mais à venda na loja.</p>}</div>
      </div>}
    </header>

    <section aria-labelledby="conversa-t" className="rounded-2xl border border-st-line bg-st-bg p-3 sm:p-5">
      <h2 id="conversa-t" className="sr-only">Conversa</h2>
      <p className="mb-2 text-center text-xs text-st-muted">Este é um canal de conversa com a equipe {brand.name}. As respostas chegam aqui e por e-mail.</p>
      {/* M-3 (revisão do PR #62): aviso fixo de segurança, o mesmo do bloco do pedido/orçamento */}
      <p role="note" className="mx-auto mb-4 flex max-w-xl items-start gap-2 rounded-xl border border-st-line bg-st-surface px-3 py-2 text-xs" data-testid="conversa-seguranca"><ShieldCheck className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />{STAFF_CONVERSATION_SAFETY_NOTE}</p>
      {c.hasOlder && <p className="mb-3 text-sm"><Link href={`/minha-conta/suporte/${c.number}?todas=1`} className="ui-link">Ver mensagens anteriores</Link></p>}
      <SupportThread messages={c.messages} fileHref={(id) => `/minha-conta/suporte/anexos/${id}`} />
    </section>

    <section aria-labelledby="responder-t" className="rounded-2xl border border-st-line bg-st-surface p-4 sm:p-6">
      <h2 id="responder-t" className="mb-1 text-lg font-semibold">{resolved ? "Ainda precisa de ajuda?" : "Responder"}</h2>
      <p className="mb-3 text-sm text-st-muted">{resolved ? `Responda para reabrir a conversa — a equipe ${brand.name} volta a acompanhar.` : "Escreva quando quiser: a equipe responde aqui."}</p>
      <ReplyToCase caseNumber={c.number} resolved={resolved} limits={{ maxFiles: supportConfig.attachments.maxPerMessage, maxBytes: supportConfig.attachments.maxBytes, maxChars: supportConfig.messageMax }} />
    </section>
    <p className="text-xs text-st-muted">Mensagens não alteram pedido, pagamento ou devolução sozinhas: quando for preciso, a equipe faz isso pelas ferramentas próprias e você vê o resultado na página do pedido.</p>
  </div>);
}
