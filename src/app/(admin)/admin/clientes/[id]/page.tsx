import Link from "next/link";
import { notFound } from "next/navigation";
import { requireCurrentUser } from "@/lib/auth";
import { NotFoundError } from "@/lib/errors";
import { formatBRL } from "@/lib/money";
import { formatPhone, whatsappDigits } from "@/lib/phone";
import { plural } from "@/lib/pt-format";
import { hasPermission } from "@/modules/auth/rbac";
import { openCustomerProfile, type CustomerProfile, type TimelineEvent } from "@/modules/customers/customer-profile.service";
import { customerSituationLabels, labelFor, orderStatusLabels } from "@config/labels";
import { Badge, Card, EmptyState, PageHeader, StatCard, StatusBadge, buttonVariants } from "@/components/admin/ui";
import { BackToList } from "@/components/admin/customer-list-return";
import { CopyButton } from "@/components/admin/shared-cart-share";

export const dynamic = "force-dynamic";
export const metadata = { title: "Ficha do cliente" }; // sem o nome: o título vai para o histórico do navegador

/**
 * FICHA DO CLIENTE, PR B (docs/05-seguranca/R-223_TELA_CLIENTES.md §9). Só leitura, só a Administração (`customers.overview`); cada
 * abertura fica no histórico do painel. Nada depende de hover; textos sem o nome da loja (recurso vendável a outras lojas).
 */
const dt = (d: Date) => d.toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo" });
const ago = (d: Date, now: Date) => { const days = Math.floor((now.getTime() - d.getTime()) / 86_400_000); return days <= 0 ? "hoje" : `há ${plural(days, "dia", "dias")}`; };
const BY_EMAIL = "pelo e-mail digitado";
const WITHOUT_ACCOUNT = "feito sem entrar na conta";

function eventText(e: TimelineEvent, hasAccount: boolean): string {
  switch (e.kind) {
    case "account": return hasAccount ? "Criou a conta" : "Primeiro contato";
    case "verified": return "Confirmou o e-mail";
    case "lastSeen": return "Último acesso à conta";
    case "order": return `Pedido ${e.number}: ${labelFor(orderStatusLabels, e.status).label.toLowerCase()}, ${formatBRL(e.cents ?? 0)}${e.unproven ? ` (${WITHOUT_ACCOUNT})` : ""}`;
    case "quote": return `Pediu orçamento ${e.unproven ? `(${BY_EMAIL})` : "(lançado pela equipe)"}`;
    case "support": return e.byStore ? `A loja abriu o atendimento ${e.number}` : `Abriu o atendimento ${e.number}`;
    case "question": return "Fez pergunta em produto";
    case "review": return "Avaliou uma compra";
    case "afterSales": return "Pediu troca, devolução ou cancelamento";
  }
}

function Block({ title, children }: { title: string; children: React.ReactNode }) {
  const id = `ficha-${title.toLowerCase().replace(/\s+/g, "-")}`; // id sem espaço: `aria-labelledby` separa nomes por espaço
  return (<Card as="section" className="p-4" aria-labelledby={id}><h2 id={id} className="text-sm font-semibold text-ad-ink">{title}</h2><div className="mt-3">{children}</div></Card>);
}
function Rows({ rows }: { rows: [string, React.ReactNode][] }) {
  return (<dl className="grid gap-2 text-sm">{rows.map(([k, v]) => (<div key={k} className="grid grid-cols-[6.5rem_1fr] gap-2 sm:grid-cols-[8.5rem_1fr]">
    <dt className="text-ad-muted">{k}</dt><dd className="min-w-0 break-words text-ad-ink">{v}</dd></div>))}</dl>);
}
const Note = ({ children }: { children: React.ReactNode }) => <span className="block text-xs text-ad-muted">{children}</span>;

export default async function CustomerProfilePage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requireCurrentUser();
  const { id } = await params;
  if (!hasPermission(user, "customers.overview")) return (<div><PageHeader title="Ficha do cliente" /><EmptyState title="Sem permissão" description="A ficha do cliente é só da Administração." /></div>);
  const now = new Date();
  let c: CustomerProfile;
  try { c = await openCustomerProfile(user, id, now); } catch (e) { if (e instanceof NotFoundError) notFound(); throw e; }

  const title = c.companyName || c.name;
  const wa = whatsappDigits(c.phone);
  const t = c.totals;
  const r = c.relationship;

  return (<div>
    <div className="mb-4"><BackToList /></div>
    <PageHeader title={title} breadcrumbs={[{ label: "Clientes" }, { label: "Lista de clientes", href: "/admin/clientes" }, { label: "Ficha" }]}
      meta={<span className="flex flex-wrap items-center gap-2"><StatusBadge value={c.situation} dict={customerSituationLabels} />{c.company && <Badge>Empresa</Badge>}{c.companyName && <span className="text-sm text-ad-muted">{c.name}</span>}</span>}
      actions={<div className="flex flex-wrap gap-2">
        <CopyButton link={c.email} label="Copiar e-mail" done="E-mail copiado" size="md" />
        {wa && <a className={buttonVariants({ variant: "primary" })} href={`https://wa.me/${wa}`} target="_blank" rel="noopener noreferrer">Abrir WhatsApp</a>}
      </div>} />

    <section aria-label="Totais do cliente" className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-5">
      <StatCard label="Total pago" value={formatBRL(t.paidCents)} hint="sem estornos" />
      <StatCard label="Pedidos pagos" value={t.paidOrders} hint={plural(t.orders, "pedido feito", "pedidos feitos")} />
      <StatCard label="Gasto médio" value={t.avgCents === null ? "—" : formatBRL(t.avgCents)} hint="por pedido" />
      <StatCard label="Última compra" value={t.lastPaidAt ? ago(t.lastPaidAt, now) : "—"} hint={t.firstPaidAt ? `primeira em ${dt(t.firstPaidAt)}` : "ainda não comprou"} />
      <StatCard label="Compra a cada" value={t.everyDays === null ? "—" : plural(t.everyDays, "dia", "dias")} hint={t.everyDays === null ? "precisa de 2 compras" : "em média"} />
    </section>

    <div className="mt-4 grid items-start gap-4 lg:grid-cols-[3fr_2fr]">
      <div className="grid min-w-0 gap-4">
        <Block title="Pedidos">
          {c.orders.length === 0 ? <p className="text-sm text-ad-muted">Nenhum pedido ainda.</p> : (<>
            <ul className="divide-y divide-ad-line">{c.orders.map((o) => (<li key={o.id} className="relative py-3 first:pt-0 last:pb-0">
              <p className="flex items-baseline justify-between gap-3 text-sm">
                <span><Link href={`/admin/pedidos/${o.id}`} prefetch={false} className="ui-link font-semibold text-ad-ink after:absolute after:inset-0">Pedido {o.number}</Link> <span className="text-ad-muted">{dt(o.placedAt)}</span></span>
                <span className="font-semibold tabular-nums">{formatBRL(o.totalCents)}</span>
              </p>
              <ul className="mt-1 text-sm text-ad-ink-2">{o.items.map((i, k) => <li key={k}>{i.quantity} × {i.name}{i.offer ? ` (${i.offer})` : ""}</li>)}</ul>
              {o.moreItems > 0 && <Note>e mais {plural(o.moreItems, "item", "itens")}</Note>}
              <p className="mt-2 flex flex-wrap items-center gap-2"><StatusBadge value={o.status} dict={orderStatusLabels} />{o.withoutAccount && <span className="text-xs text-ad-muted">{WITHOUT_ACCOUNT}</span>}</p>
            </li>))}</ul>
            {t.orders > c.orders.length && <p className="mt-3 text-xs text-ad-muted">Mostrando os {c.orders.length} mais recentes de {t.orders}.</p>}
          </>)}
        </Block>
        <Block title="Produtos que mais comprou">
          {c.topProducts.length === 0 ? <p className="text-sm text-ad-muted">Nenhuma compra paga ainda.</p> : (
            <ol className="space-y-2 text-sm">{c.topProducts.map((p, k) => (<li key={k} className="flex justify-between gap-3"><span className="min-w-0 break-words">{p.name}</span><span className="shrink-0 tabular-nums text-ad-muted">{plural(p.units, "unidade", "unidades")}</span></li>))}</ol>)}
        </Block>
        <Block title="Linha do tempo">
          <ol className="space-y-3 border-l border-ad-line pl-4 text-sm">{c.timeline.map((e, k) => (<li key={k} className="relative">
            <span aria-hidden="true" className="absolute -left-[1.3rem] top-1.5 h-2 w-2 rounded-full bg-ad-accent" />
            <span className="block text-ad-ink">{eventText(e, c.hasAccount)}</span>
            <span className="block text-xs text-ad-muted">{dt(e.at)}</span>
          </li>))}</ol>
        </Block>
      </div>

      <div className="grid min-w-0 gap-4">
        <Block title="Contato">
          <Rows rows={[
            ["E-mail", <span key="e" className="[overflow-wrap:anywhere]">{c.email}</span>],
            ["Telefone", c.phone ? (<>{formatPhone(c.phone)}{!c.hasAccount && <Note>{BY_EMAIL}</Note>}</>) : "sem telefone"],
            [c.documentKind === "cnpj" ? "CNPJ" : c.documentKind === "cpf" ? "CPF" : "CPF/CNPJ", c.document ? (<>{c.document}{!c.hasAccount && <Note>{BY_EMAIL}</Note>}</>) : "não informado"],
            ["Endereço", c.address ? (<>{c.address.street}, {c.address.number}<span className="block">{c.address.city} / {c.address.uf}</span>{c.address.fromOrder && <Note>da entrega do último pedido pago</Note>}{c.address.unproven && <Note>{BY_EMAIL}</Note>}</>) : "sem endereço"],
          ]} />
          {!c.hasAccount && <p className="mt-3 text-xs text-ad-muted">Comprou sem conta: o nome e o telefone são os digitados por quem comprou.</p>}
        </Block>
        <Block title="Interesse">
          <Rows rows={[
            ["Carrinho agora", c.interest.cart.length === 0 ? "vazio" : <ul key="c">{c.interest.cart.map((i, k) => <li key={k}>{i.quantity} × {i.name}</li>)}</ul>],
            ["Orçamentos", c.interest.quotes.count === 0 ? "nenhum" : (<>{c.interest.quotes.count}, o último em {dt(c.interest.quotes.lastAt!)}
              {c.interest.quotes.typedEmail > 0 && <Note>{plural(c.interest.quotes.typedEmail, "pedido pelo site, juntado", "pedidos pelo site, juntados")} {BY_EMAIL}: não prova quem pediu.</Note>}</>)],
            ["Equipamento informado", c.interest.equipment ? (<>{c.interest.equipment}{c.interest.equipmentTypedEmail && <Note>{BY_EMAIL}</Note>}</>) : "nenhum"],
          ]} />
        </Block>
        <Block title="Relacionamento">
          <Rows rows={[
            ["Atendimentos", r.supportCases === 0 ? "nenhum" : `${r.supportCases}, ${r.openSupportCases ? plural(r.openSupportCases, "aberto", "abertos") : "nenhum aberto"}`],
            ["Perguntas", r.questions || "nenhuma"],
            ["Avaliações", r.reviews === 0 ? "nenhuma" : `${r.reviews}, nota ${r.avgRating!.toLocaleString("pt-BR", { maximumFractionDigits: 1 })}`],
            ["Trocas e devoluções", r.afterSales || "nenhuma"],
            ["Pedidos estornados", r.refunds || "nenhum"],
          ]} />
        </Block>
        <Block title="Como chegou">
          <Rows rows={[["Parceiro", c.arrived.partners.join(", ") || "nenhum"], ["Cupom usado", c.arrived.coupons.join(", ") || "nenhum"]]} />
        </Block>
        <Block title="Conta">
          <Rows rows={c.hasAccount ? [
            ["Cadastro", dt(c.account.createdAt)],
            ["E-mail confirmado", c.account.emailVerifiedAt ? dt(c.account.emailVerifiedAt) : "ainda não"],
            ["Último acesso", c.account.lastSeenAt ? dt(c.account.lastSeenAt) : "nunca entrou"],
            ["Pedido de exclusão", c.account.deletionRequestedAt ? `pedido em ${dt(c.account.deletionRequestedAt)}` : "não"],
          ] : [["Conta", "sem conta"], ["Primeiro contato", dt(c.account.createdAt)], ["Pedido de exclusão", c.account.deletionRequestedAt ? `pedido em ${dt(c.account.deletionRequestedAt)}` : "não"]]} />
        </Block>
      </div>
    </div>
    <p className="mt-4 rounded-lg bg-ad-neutral-bg p-3 text-xs text-ad-muted">Você abriu esta ficha agora: isso fica no histórico do painel.</p>
  </div>);
}
