import Link from "next/link";
import { requireCurrentUser } from "@/lib/auth";
import { hasPermission } from "@/modules/auth/rbac";
import { openCustomersPanel, FILTER_KEYS, type CustomerListQuery, type CustomerSituation, type CustomerSort } from "@/modules/customers/customers-admin.service";
import { formatBRL } from "@/lib/money";
import { Badge, Button, ButtonLink, Card, DataTable, EmptyState, Input, PageHeader, Select, StatCard, TBody, TD, TH, THead, TR } from "@/components/admin/ui";

export const dynamic = "force-dynamic";
export const metadata = { title: "Clientes" };

/**
 * CLIENTES, PR A (docs/05-seguranca/R-223_TELA_CLIENTES.md): números, gráficos e lista com busca, filtros, ordenação e páginas feitos
 * no banco. Só a Administração (`customers.overview`). Formulário GET sem JavaScript (funciona igual no celular; nada depende de hover).
 * Abrir fica registrado no histórico do painel (sem o texto buscado). Textos sem o nome da loja (recurso vendável a outras lojas).
 */
const SIT: Record<CustomerSituation, { label: string; tone: "neutral" | "info" | "success" | "warning" }> = {
  sem_conta: { label: "Sem conta", tone: "info" }, falta_confirmar: { label: "Falta confirmar", tone: "warning" }, sumido: { label: "Sumido", tone: "warning" },
  recorrente: { label: "Recorrente", tone: "success" }, comprou: { label: "Comprou", tone: "success" }, nao_comprou: { label: "Ainda não comprou", tone: "neutral" },
};
const SELECTS: [keyof CustomerListQuery, string, [string, string][]][] = [
  ["tipo", "Tipo", [["", "Todos"], ["conta", "Com conta"], ["sem", "Comprou sem conta"]]],
  ["conta", "Conta", [["", "Todas"], ["entrou", "Já entrou"], ["nunca", "Nunca entrou"], ["confirmar", "Falta confirmar"]]],
  ["compra", "Compras", [["", "Todas"], ["sim", "Comprou"], ["nunca", "Nunca comprou"], ["recorrente", "Comprou de novo"], ["sumido", "Sumido"]]],
  ["pessoa", "Pessoa", [["", "Todas"], ["pf", "Pessoa física"], ["pj", "Empresa"]]],
  ["cadastro", "Cadastro", [["", "Qualquer data"], ["7", "7 dias"], ["30", "30 dias"], ["90", "90 dias"]]],
];
const UFS = "AC AL AM AP BA CE DF ES GO MA MG MS MT PA PB PE PI PR RJ RN RO RR RS SC SE SP TO".split(" ");
const CHECKS: [keyof CustomerListQuery, string][] = [["parceiro", "Veio por parceiro"], ["cupom", "Usou cupom"], ["carrinho", "Carrinho parado"], ["atendimento", "Atendimento aberto"]];
const COLS: [CustomerSort, string][] = [["name", "Cliente"], ["city", "Cidade"], ["situation", "Situação"], ["createdAt", "Cadastro"], ["lastSeen", "Último acesso"],
  ["paidOrders", "Pedidos pagos"], ["paidCents", "Total pago"], ["lastPaid", "Última compra"]];

const dt = (d: Date | null) => (d ? d.toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo" }) : null);
/** telefone brasileiro legível: (DD) 9XXXX-XXXX ou (DD) XXXX-XXXX; outro formato fica como foi digitado */
const fone = (p: string) => { const d = p.replace(/\D/g, ""); return d.length === 11 ? `(${d.slice(0, 2)}) ${d.slice(2, 7)}-${d.slice(7)}` : d.length === 10 ? `(${d.slice(0, 2)}) ${d.slice(2, 6)}-${d.slice(6)}` : p; };
const brl0 = (c: number) => `R$ ${Math.round(c / 100).toLocaleString("pt-BR")}`;
const MES = (k: string) => new Date(`${k}-15T12:00:00Z`).toLocaleDateString("pt-BR", { month: "short", timeZone: "UTC" }).replace(".", "");

export default async function CustomersPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const user = await requireCurrentUser();
  const sp = await searchParams;
  const header = <PageHeader title="Clientes" breadcrumbs={[{ label: "Clientes" }, { label: "Lista de clientes" }]} description="Quem tem conta e quem comprou sem conta." />;
  if (!hasPermission(user, "customers.overview")) return (<div>{header}<EmptyState title="Sem permissão" description="A lista de clientes é só da Administração." /></div>);
  const { overview: o, list, filters: f } = await openCustomersPanel(user, sp);

  // endereço da própria tela com trocas (mantém busca e filtros; volta para a página 1 ao trocar filtro ou ordem)
  const href = (change: Partial<Record<keyof CustomerListQuery, string | number | undefined>>) => {
    const q = new URLSearchParams();
    const all = { q: f.q, ...Object.fromEntries(FILTER_KEYS.map((k) => [k, f[k]])), sort: f.sort, dir: f.dir, page: undefined, ...change } as Record<string, unknown>;
    for (const [k, v] of Object.entries(all)) if (v !== undefined && v !== "" && !(k === "sort" && v === "createdAt") && !(k === "dir" && v === "desc") && !(k === "page" && v === 1)) q.set(k, String(v));
    const s = q.toString();
    return s ? `/admin/clientes?${s}` : "/admin/clientes";
  };
  const only = (c: Partial<Record<keyof CustomerListQuery, string>>) => `/admin/clientes?${new URLSearchParams(c as Record<string, string>).toString()}`;
  const active = FILTER_KEYS.filter((k) => f[k] !== undefined).length;
  const dif = o.newAccounts30 - o.newAccountsPrev30;
  const maxMonth = Math.max(1, ...o.newAccountsByMonth.map((m) => m.count));
  const maxUf = Math.max(1, ...o.topStates.map((s) => s.paidCents));
  const pages = Math.max(1, Math.ceil(list.total / list.pageSize));
  const first = list.total ? (list.page - 1) * list.pageSize + 1 : 0;
  const last = Math.min(list.total, list.page * list.pageSize);

  return (<div>
    {header}
    <section aria-label="Números dos clientes" className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-5">
      <StatCard label="Criaram conta" value={o.accounts} hint="no total" href={only({ tipo: "conta" })} />
      <StatCard label="Já entraram" value={o.loggedIn} hint="fizeram login" href={only({ conta: "entrou" })} />
      <StatCard label="Contas novas" value={o.newAccounts30} hint={`em 30 dias; ${dif ? `${Math.abs(dif)} a ${dif > 0 ? "mais" : "menos"} que nos 30 antes` : "igual aos 30 antes"}`} href={only({ tipo: "conta", cadastro: "30" })} />
      <StatCard label="Falta confirmar" value={o.unconfirmed} hint="o e-mail" href={only({ conta: "confirmar" })} />
      <StatCard label="Sumidos" value={o.gone} hint="90 dias sem comprar" href={only({ compra: "sumido" })} />
      <StatCard label="Compraram" value={o.buyers} hint="com ou sem conta" href={only({ compra: "sim" })} />
      <StatCard label="Compraram de novo" value={o.repeatBuyers} hint="2 pedidos ou mais" href={only({ compra: "recorrente" })} />
      <StatCard label="Pedidos pagos" value={o.paidOrders} hint="de todos os clientes" />
      <StatCard label="Total pago" value={brl0(o.paidCents)} hint="clientes ativos, sem estornos" />
      <StatCard label="Gasto médio" value={o.avgOrderCents === null ? "—" : brl0(o.avgOrderCents)} hint="por pedido" />
    </section>

    <div className="mt-4 grid gap-4 lg:grid-cols-[3fr_2fr]">
      <Card className="p-4">
        <h2 className="text-sm font-semibold text-ad-ink">Contas novas por mês</h2>
        <ol className="mt-4 flex h-36 items-end gap-2" aria-label="Contas novas nos últimos 6 meses">
          {o.newAccountsByMonth.map((m) => (<li key={m.month} className="flex h-full flex-1 flex-col items-center justify-end gap-1 text-xs text-ad-muted">
            <span className="tabular-nums text-ad-ink">{m.count}</span>
            <span aria-hidden="true" className="w-full rounded-t bg-ad-accent" style={{ height: `${(m.count / maxMonth) * 70}%`, minHeight: m.count ? 4 : 1 }} />
            <span>{MES(m.month)}</span>
          </li>))}
        </ol>
      </Card>
      <Card className="p-4">
        <h2 className="text-sm font-semibold text-ad-ink">Estados que mais compram</h2>
        {o.topStates.length === 0 ? <p className="mt-3 text-sm text-ad-muted">Nenhuma compra paga ainda.</p> : (
          <ol className="mt-3 space-y-2">{o.topStates.map((s) => (<li key={s.uf} className="grid grid-cols-[2rem_1fr_auto] items-center gap-2 text-sm">
            <span className="text-ad-muted">{s.uf}</span>
            <span aria-hidden="true" className="h-2 rounded bg-ad-accent" style={{ width: `${(s.paidCents / maxUf) * 100}%`, minWidth: 4 }} />
            <span className="tabular-nums">{brl0(s.paidCents)}</span>
          </li>))}</ol>)}
      </Card>
    </div>

    <form method="get" action="/admin/clientes" className="mt-6 space-y-3">
      <label htmlFor="q" className="block text-sm font-medium text-ad-ink">Buscar por nome, empresa, e-mail ou telefone</label>
      <div className="flex gap-2">
        <Input id="q" name="q" type="search" defaultValue={f.q ?? ""} placeholder="ex.: marina" maxLength={120} autoComplete="off" />
        <Button type="submit">Buscar</Button>
      </div>
      <details open={active > 0} className="rounded-lg border border-ad-line p-3">
        <summary className="cursor-pointer text-sm font-medium text-ad-ink">{active ? `Filtros (${active})` : "Filtros"}</summary>
        <div className="mt-3 grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
          {SELECTS.map(([k, t, opts]) => (<label key={k} className="text-xs font-medium text-ad-muted">{t}
            <Select name={k} defaultValue={String(f[k] ?? "")} className="mt-1">{opts.map(([v, x]) => <option key={v} value={v}>{x}</option>)}</Select></label>))}
          <label className="text-xs font-medium text-ad-muted">Estado
            <Select name="uf" defaultValue={f.uf ?? ""} className="mt-1"><option value="">Todos</option>{UFS.map((u) => <option key={u} value={u}>{u}</option>)}</Select></label>
        </div>
        <div className="mt-3 flex flex-wrap gap-x-5 gap-y-2">
          {CHECKS.map(([k, t]) => (<label key={k} className="flex min-h-11 items-center gap-2 text-sm text-ad-ink sm:min-h-0">
            <input type="checkbox" name={k} value="1" defaultChecked={f[k] === "1"} className="h-4 w-4" />{t}</label>))}
        </div>
        <div className="mt-3 grid grid-cols-2 gap-3 md:hidden">
          <label className="text-xs font-medium text-ad-muted">Ordenar por
            <Select name="sort" defaultValue={f.sort} className="mt-1">{COLS.map(([k, t]) => <option key={k} value={k}>{t}</option>)}</Select></label>
          <label className="text-xs font-medium text-ad-muted">Ordem
            <Select name="dir" defaultValue={f.dir} className="mt-1"><option value="desc">Maior primeiro</option><option value="asc">Menor primeiro</option></Select></label>
        </div>
        <div className="mt-3 flex gap-2"><Button type="submit">Ver clientes</Button><ButtonLink href="/admin/clientes" variant="secondary">Limpar</ButtonLink></div>
      </details>
    </form>

    <div className="mt-4">
      {list.total === 0 ? <EmptyState title="Nenhum cliente com esses filtros" description="Mude ou limpe os filtros e a busca." action={<ButtonLink href="/admin/clientes" variant="secondary">Limpar</ButtonLink>} /> : (
        <DataTable caption="Clientes">
          <THead>{COLS.map(([k, t]) => {
            const on = f.sort === k;
            return (<TH key={k} className={["paidOrders", "paidCents", "lastPaid"].includes(k) ? "text-right" : undefined}>
              <Link href={href({ sort: k, dir: on && f.dir === "desc" ? "asc" : "desc" })} className="ui-link"
                aria-label={`Ordenar por ${t}${on ? (f.dir === "desc" ? ", agora do maior para o menor" : ", agora do menor para o maior") : ""}`}>
                {t}{on ? (f.dir === "desc" ? " ↓" : " ↑") : ""}</Link></TH>);
          })}</THead>
          <TBody>{list.rows.map((c) => (<TR key={c.id}>
            <TD m="title"><span className="block font-semibold text-ad-ink">{c.companyName || c.name}</span>
              <span className="block break-all text-xs text-ad-muted">{c.email}</span></TD>
            <TD label="Cidade">{c.city ? `${c.city} / ${c.uf ?? ""}` : "sem endereço"}<span className="block text-xs text-ad-muted">{c.phone ? fone(c.phone) : "sem telefone"}</span></TD>
            <TD m="badge"><Badge tone={SIT[c.situation].tone}>{SIT[c.situation].label}</Badge></TD>
            <TD label="Cadastro">{dt(c.createdAt)}</TD>
            <TD label="Último acesso">{!c.hasAccount ? "sem conta" : dt(c.lastSeenAt) ?? "nunca entrou"}</TD>
            <TD label="Pedidos pagos" className="tabular-nums md:text-right">{c.paidOrders}</TD>
            <TD label="Total pago" className="font-semibold tabular-nums md:text-right">{c.paidCents ? formatBRL(c.paidCents) : "—"}</TD>
            <TD label="Última compra" className="tabular-nums md:text-right">{dt(c.lastPaidAt) ?? "—"}</TD>
          </TR>))}</TBody>
        </DataTable>)}
      {list.total > 0 && (<nav aria-label="Páginas da lista" className="mt-3 flex items-center justify-between gap-3 text-sm text-ad-muted">
        <span>{first} a {last} de {list.total}</span>
        <span className="flex gap-2">
          {list.page > 1 ? <ButtonLink href={href({ page: list.page - 1 })} variant="secondary">Anterior</ButtonLink> : <Button variant="secondary" disabled>Anterior</Button>}
          {list.page < pages ? <ButtonLink href={href({ page: list.page + 1 })} variant="secondary">Próxima</ButtonLink> : <Button variant="secondary" disabled>Próxima</Button>}
        </span>
      </nav>)}
    </div>
    <p className="mt-4 rounded-lg bg-ad-neutral-bg p-3 text-xs text-ad-muted">Dados pessoais: só a Administração abre esta tela. Abrir a lista fica registrado no histórico do painel (sem o texto buscado). Total pago = pedidos pagos de clientes ativos (sem os que pediram exclusão), sem cancelados nem estornos confirmados.</p>
  </div>);
}
