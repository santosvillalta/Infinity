import { ArrowDown, ArrowUp } from "lucide-react";
import { requireCurrentUser } from "@/lib/auth";
import { hasPermission } from "@/modules/auth/rbac";
import { listKindsForAdmin } from "@/modules/portfolio/portfolio-kinds.service";
import { BackLink, Badge, Button, Card, EmptyState, Field, Input, PageHeader } from "@/components/admin/ui";
import { ConfirmButton } from "@/components/admin/confirm-button";
import { PageFeedback } from "@/components/admin/page-feedback";
import { PORTFOLIO_DEFAULT_KIND, portfolioKindLimits } from "@config/portfolio";
import { createKindAction, deleteKindAction, moveKindAction, setKindActiveAction, updateKindAction } from "./actions";

export const dynamic = "force-dynamic";
export const metadata = { title: "Tipos de serviço" };

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
const MAINT_SHORT = "É manutenção (aparece em Manutenção e não em Projetos, com “Problema” e “Solução”)";
const MAINT = "É manutenção: aparece na página Manutenção e não na página Projetos, e os textos ficam “Problema encontrado” e “Solução aplicada”. Sem marcar: aparece em Projetos, com “O que o cliente precisava” e “O que foi feito”.";

/**
 * TIPOS DE SERVIÇO dos Trabalhos (TRABALHOS_E_MANUTENCAO.md §12; pedido do dono: "deixa eu poder escrever novos tipos ou modificar os
 * existentes por nome"): criar, renomear, marcar como manutenção, ordenar (↑ ↓), desativar e excluir o que não está em uso. Tudo por botão,
 * no celular também. O endereço de cada tipo na loja não muda ao renomear. Só `portfolio.write` (Administrador).
 */
export default async function PortfolioKindsPage({ searchParams }: { searchParams: Promise<{ msg?: string; erro?: string }> }) {
  const user = await requireCurrentUser();
  const header = <PageHeader title="Tipos de serviço" breadcrumbs={[{ label: "Projetos", href: "/admin/trabalhos" }, { label: "Tipos de serviço" }]}
    description="Os tipos aparecem no cadastro de cada trabalho, no selo do card e, se não forem manutenção, nos filtros da página Projetos da loja. Mudar o nome não muda o endereço: links antigos continuam funcionando." />;
  if (!hasPermission(user, "portfolio.write")) return (<div>{header}<EmptyState title="Sem permissão" description="A tela Projetos é só da Administração." /></div>);
  const [sp, kinds] = await Promise.all([searchParams, listKindsForAdmin(user)]);
  const activeCount = kinds.filter((k) => k.active).length;

  return (<div className="max-w-3xl">
    <BackLink href="/admin/trabalhos">Voltar para Projetos</BackLink>
    {header}
    <PageFeedback sp={sp} />

    <Card as="section" className="mb-5 p-4 sm:p-6" aria-labelledby="t-novo">
      <h2 id="t-novo" className="mb-3 text-base font-semibold">Novo tipo</h2>
      <form action={createKindAction} className="grid gap-3">
        <Field label="Nome" htmlFor="k-novo" hint={`Ex.: Instalação, Reforma de painel, Locação para evento. Até ${portfolioKindLimits.nameMax} caracteres.`}>
          <Input id="k-novo" name="name" maxLength={portfolioKindLimits.nameMax} required autoComplete="off" />
        </Field>
        <label className="flex items-start gap-3 text-sm leading-relaxed">
          <input type="checkbox" name="maintenance" className="mt-1 h-5 w-5 shrink-0 accent-[var(--ad-accent)]" /><span>{MAINT}</span>
        </label>
        <div><Button type="submit">Criar tipo</Button></div>
      </form>
    </Card>

    <h2 className="mb-3 text-base font-semibold">Tipos ({kinds.length})</h2>
    <ol className="grid gap-3" aria-label="Tipos de serviço, na ordem dos filtros da loja">{kinds.map((k, i) => (
      <li key={k.code}><Card className="grid gap-3 p-4">
        <div className="flex flex-wrap items-center gap-2">
          <p className="text-base font-semibold">{k.name}</p>
          {k.maintenance && <Badge tone="info">Manutenção</Badge>}
          {!k.active && <Badge tone="warning">Desativado</Badge>}
          <span className="text-sm text-ad-muted">{k.cases ? `${plural(k.cases, "trabalho", "trabalhos")} (${plural(k.published, "publicado", "publicados")})` : "Nenhum trabalho"}</span>
        </div>
        <form action={updateKindAction} className="grid gap-3">
          <input type="hidden" name="$code" value={k.code} />
          <div className="flex flex-wrap items-end gap-2">
            <Field label="Nome" htmlFor={`k-${k.code}`} className="min-w-0 flex-1 basis-56">
              <Input id={`k-${k.code}`} name="name" defaultValue={k.name} maxLength={portfolioKindLimits.nameMax} required autoComplete="off" />
            </Field>
            <Button type="submit" variant="secondary" aria-label={`Salvar o tipo ${k.name}`}>Salvar</Button>
          </div>
          <label className="flex items-start gap-3 text-sm leading-relaxed">
            <input type="checkbox" name="maintenance" defaultChecked={k.maintenance} aria-describedby={k.published ? `k-aviso-${k.code}` : undefined}
              className="mt-1 h-5 w-5 shrink-0 accent-[var(--ad-accent)]" /><span>{MAINT_SHORT}</span>
          </label>
          {k.published > 0 && <p id={`k-aviso-${k.code}`} className="rounded-lg bg-ad-warning-bg px-3 py-2 text-xs text-ad-warning">
            Atenção: {plural(k.published, "trabalho publicado usa", "trabalhos publicados usam")} este tipo. Mudar “É manutenção” muda na hora, na loja,
            os textos dos cards ({k.maintenance ? "de “Problema / Solução” para “Necessidade / O que foi feito”" : "de “Necessidade / O que foi feito” para “Problema / Solução”"})
            e {k.maintenance ? "leva esses trabalhos da página Manutenção para a página Projetos" : "leva esses trabalhos da página Projetos para a página Manutenção"}.</p>}
        </form>
        <div className="flex flex-wrap items-center gap-2 border-t border-ad-line pt-3">
          {(["up", "down"] as const).map((d) => (
            <form key={d} action={moveKindAction}>
              <input type="hidden" name="$code" value={k.code} /><input type="hidden" name="dir" value={d} />
              <Button type="submit" variant="secondary" className="w-11 p-0" disabled={d === "up" ? i === 0 : i === kinds.length - 1}
                aria-label={`${d === "up" ? "Subir" : "Descer"} ${k.name} na ordem`}>{d === "up" ? <ArrowUp className="h-4 w-4" aria-hidden /> : <ArrowDown className="h-4 w-4" aria-hidden />}</Button>
            </form>))}
          <form action={setKindActiveAction}>
            <input type="hidden" name="$code" value={k.code} />{!k.active && <input type="hidden" name="active" value="on" />}
            <Button type="submit" variant="secondary" disabled={k.active && activeCount <= 1}>{k.active ? "Desativar" : "Ativar"}</Button>
          </form>
          {k.code === PORTFOLIO_DEFAULT_KIND
            ? <p className="text-xs text-ad-muted">Tipo padrão do sistema: dá para renomear ou desativar, mas não excluir.</p>
            : k.cases === 0
            ? <form action={deleteKindAction}>
                <input type="hidden" name="$code" value={k.code} />
                <ConfirmButton size="md" message={`Excluir o tipo “${k.name}”? Nenhum trabalho usa este tipo.`}>Excluir</ConfirmButton>
              </form>
            : <p className="text-xs text-ad-muted">Em uso: para excluir, mude o tipo {k.cases === 1 ? "do trabalho" : `dos ${k.cases} trabalhos`} — ou só desative.</p>}
        </div>
      </Card></li>))}
    </ol>
    <p className="mt-3 text-xs text-ad-muted">Desativado: some do cadastro de trabalhos novos e dos filtros da loja; os trabalhos dele continuam publicados como estão.</p>
  </div>);
}
