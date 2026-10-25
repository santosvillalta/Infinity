import { requireCurrentUser } from "@/lib/auth";
import { plural } from "@/lib/pt-format";
import { requirePermission } from "@/modules/auth/rbac";
import { runReadiness, type Check } from "@/modules/ops/readiness";
import { readinessStatusLabels } from "@config/labels";
import { PageHeader, Section, StatusBadge, Card, Feedback, ButtonLink, DataTable, THead, TH, TBody, TR, TD } from "@/components/admin/ui";

export const dynamic = "force-dynamic";
const ORDEM = { BLOCKED: 0, WARNING: 1, READY: 2 } as const;

function Tabela({ itens, caption }: { itens: Check[]; caption: string }) {
  return (
    <DataTable caption={caption}>
      <THead><TH className="w-1/3">Item</TH><TH className="w-36">Situação</TH><TH>Detalhe</TH><TH className="w-48"><span className="sr-only">Ação</span></TH></THead>
      <TBody>{[...itens].sort((a, b) => ORDEM[a.status] - ORDEM[b.status]).map((c) => (
        <TR key={c.id}>
          <TD label="Item"><span className="font-medium">{c.label}</span></TD>
          <TD label="Situação"><StatusBadge value={c.status} dict={readinessStatusLabels} /></TD>
          <TD label="Detalhe"><span className="text-slate-600 dark:text-slate-400">{c.detail}</span></TD>
          <TD label="Ação">{c.action && c.status !== "READY" ? <ButtonLink href={c.action.href} size="sm" variant="secondary">{c.action.label}</ButtonLink> : null}</TD>
        </TR>))}</TBody>
    </DataTable>
  );
}

/** O que falta para vender, separado entre o que o lojista resolve no painel e o que depende de infraestrutura. */
export default async function StatusPage() {
  const user = await requireCurrentUser();
  requirePermission(user, "settings.write");
  const r = await runReadiness();
  const comercial = r.checks.filter((c) => c.scope === "comercial");
  const tecnica = r.checks.filter((c) => c.scope !== "comercial");
  const cont = (xs: Check[], s: Check["status"]) => xs.filter((c) => c.status === s).length;
  return (<div>
    <PageHeader title="Status da loja" description="O que ainda falta para a loja vender de verdade. Atualiza a cada visita." />
    {r.status === "BLOCKED"
      ? <Feedback kind="warning">{plural(cont(r.checks, "BLOCKED"), "item impede", "itens impedem")} a loja de receber pedidos reais: {cont(comercial, "BLOCKED")} você resolve aqui no painel; {cont(tecnica, "BLOCKED")} dependem de configuração técnica.</Feedback>
      : <Feedback kind="success">Nenhum impedimento para vender.</Feedback>}
    <div className="grid gap-3 sm:grid-cols-3">
      {([["Falta configurar", "BLOCKED"], ["Atenção", "WARNING"], ["Pronto", "READY"]] as const).map(([l, s]) => (
        <Card key={s} className="p-4"><p className="text-xs text-slate-500 dark:text-slate-400">{l}</p><p className="mt-1 text-2xl font-semibold">{cont(r.checks, s)}</p></Card>))}
    </div>
    <Section title="Configuração comercial" description="Você resolve pelo painel — cada pendência tem um atalho.">
      <Tabela itens={comercial} caption="Pendências comerciais" />
    </Section>
    <Section title="Configuração técnica" description="Domínio, credenciais, e-mail de envio, hospedagem e segredos. Exige acesso ao servidor ou ao provedor — os valores nunca aparecem aqui.">
      <Tabela itens={tecnica} caption="Pendências técnicas" />
    </Section>
  </div>);
}
