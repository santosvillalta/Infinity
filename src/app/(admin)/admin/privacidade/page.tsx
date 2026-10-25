import { requireCurrentUser } from "@/lib/auth";
import { plural } from "@/lib/pt-format";
import { hasPermission } from "@/modules/auth/rbac";
import { stepUpView } from "@/modules/auth/step-up";
import { Badge, Card, EmptyState, FilterTabs, PageHeader, StatCard } from "@/components/admin/ui";
import { ImpactPanel } from "@/components/admin/impact-panel";
import { PrivacyRequestStatusForm, RegisterPrivacyRequestForm } from "@/components/admin/privacy-requests-forms";
import { REQUEST_CHANNEL_LABEL, REQUEST_KINDS, REQUEST_KIND_LABEL, REQUEST_NEXT, REQUEST_STATUS_LABEL, listPrivacyRequests, requestLabel,
  type RequestStatus } from "@/modules/privacy/privacy-requests.service";
import { changeRequestStatusAction, registerRequestAction } from "./actions";

export const dynamic = "force-dynamic";
export const metadata = { title: "Pedidos de privacidade" };

const TONE: Record<RequestStatus, "neutral" | "info" | "success" | "warning" | "danger"> = { open: "warning", in_progress: "info", done: "success", refused: "neutral", cancelled: "neutral" };
const day = (d: Date) => d.toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo" });
/** "hoje" no horário de Brasília, no formato do campo de data */
const todayIso = () => new Date(Date.now() - 3 * 3_600_000).toISOString().slice(0, 10);

/**
 * LGPD, PR-L4 — registro dos pedidos do titular (docs/05-seguranca/R-08_L4_GUARDA_E_REGISTRO.md §3): quem pediu (e-mail MASCARADO), o quê,
 * quando, prazo (15 dias) e situação. Só `privacy.manage` (o papel Administrador — D-8: o dono atende); registrar e mudar a situação pedem o
 * código do celular de novo. Nada aqui apaga ou exporta dados: isso é dos comandos no servidor (`ops:privacy-export`, `ops:privacy-anonymize`).
 */
export default async function PrivacyRequestsPage({ searchParams }: { searchParams: Promise<{ ver?: string }> }) {
  const user = await requireCurrentUser();
  const header = <PageHeader title="Pedidos de privacidade" breadcrumbs={[{ label: "Clientes" }, { label: "Pedidos de privacidade" }]}
    description="Quando alguém pede para ver, corrigir, receber uma cópia ou excluir os próprios dados (LGPD), registre aqui. A loja tem 15 dias para responder." />;
  if (!hasPermission(user, "privacy.manage"))
    return (<div>{header}<EmptyState title="Sem permissão" description="O registro dos pedidos de privacidade é só da Administração." /></div>);
  const sp = await searchParams;
  const filter = sp.ver === "todos" ? "all" : sp.ver === "conta" ? "account" : "open";
  const now = new Date();
  // a fila da equipe (contadores e aba "Em aberto") não inclui o que o sistema resolve sozinho pela Minha conta (revisão da junção do #102)
  const [rows, open, account] = await Promise.all([listPrivacyRequests(user, { filter }, now), filter !== "open" ? listPrivacyRequests(user, { filter: "open" }, now) : null,
    filter !== "account" ? listPrivacyRequests(user, { filter: "account" }, now) : null]);
  const openRows = open ?? rows;
  const accountCount = (account ?? rows).length;
  const overdue = openRows.filter((r) => r.overdue).length;
  const soon = openRows.filter((r) => !r.overdue && r.daysLeft <= 3).length;
  const su = stepUpView(user);
  const kinds = REQUEST_KINDS.map((k) => ({ value: k, label: REQUEST_KIND_LABEL[k] }));
  return (<div>
    {header}
    <div className="mb-5 grid grid-cols-1 gap-3 sm:grid-cols-3">
      <StatCard label="Em aberto" value={openRows.length} hint="recebidos ou em andamento" />
      <StatCard label="Atrasados" value={overdue} hint="passaram dos 15 dias" tone={overdue ? "danger" : undefined} />
      <StatCard label="Vencem em até 3 dias" value={soon} hint="responda primeiro estes" tone={soon ? "warning" : undefined} />
    </div>

    <div className="mb-6 grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,22rem)]">
      <Card className="p-4 sm:p-6">
        <h2 className="mb-1 text-base font-semibold">Registrar pedido</h2>
        <p className="mb-4 text-sm text-ad-muted">Responda só para o e-mail <strong>cadastrado</strong>. Se a pessoa escreveu de outro e-mail, mande antes um código para o cadastrado (R-08 §5).</p>
        <RegisterPrivacyRequestForm action={registerRequestAction} kinds={kinds} stepUp={su} today={todayIso()} />
      </Card>
      <ImpactPanel action="privacy.request_create" />
    </div>

    <FilterTabs current={filter === "all" ? "todos" : filter === "account" ? "conta" : ""} items={[{ label: "Em aberto", value: "", href: "/admin/privacidade", count: openRows.length },
      { label: "Minha conta (automático)", value: "conta", href: "/admin/privacidade?ver=conta", count: accountCount }, { label: "Todos", value: "todos", href: "/admin/privacidade?ver=todos" }]} />
    {filter === "account" && <p className="mb-3 text-sm text-ad-muted">Pedidos que o cliente fez pela Minha conta (exclusão, cópia, troca de e-mail). O sistema atualiza a situação sozinho; se um passar do prazo, ele volta para “Em aberto”.</p>}
    {rows.length === 0
      ? <EmptyState title={filter === "open" ? "Nenhum pedido em aberto" : filter === "account" ? "Nenhum pedido da Minha conta em andamento" : "Nenhum pedido registrado"}
          description={filter === "account" ? "Quando um cliente pedir pela Minha conta, aparece aqui até o sistema concluir." : "Quando alguém pedir os próprios dados, registre o pedido acima."} />
      : <ol className="grid gap-2" aria-label="Pedidos de privacidade">{rows.map((r) => {
        const next = REQUEST_NEXT[r.status];
        const prazo = r.status === "open" || r.status === "in_progress"
          ? r.overdue ? <Badge tone="danger">{`Atrasado ${plural(Math.abs(r.daysLeft), "dia", "dias")}`}</Badge> : <Badge tone={r.daysLeft <= 3 ? "warning" : "neutral"}>{r.daysLeft <= 0 ? "Vence hoje" : `Vence em ${plural(r.daysLeft, "dia", "dias")}`}</Badge>
          : null;
        return (<li key={r.id} className="rounded-xl border border-ad-line bg-ad-raised p-4 shadow-[var(--ad-shadow)]">
          <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2">
            <div className="min-w-0 flex-1">
              <div className="mb-1.5 flex flex-wrap items-center gap-1.5"><Badge tone={TONE[r.status]}>{REQUEST_STATUS_LABEL[r.status]}</Badge>{prazo}</div>
              <h2 className="text-[15px] font-semibold leading-snug">{requestLabel(r.number)} · {REQUEST_KIND_LABEL[r.kind]}</h2>
              <p className="mt-0.5 break-words text-sm text-ad-muted">{r.subjectMask} · {REQUEST_CHANNEL_LABEL[r.channel]}</p>
            </div>
            <dl className="grid shrink-0 grid-cols-2 gap-x-4 text-sm sm:text-right">
              <dt className="text-xs text-ad-muted">Recebido</dt><dt className="text-xs text-ad-muted">Prazo</dt>
              <dd className="tabular-nums">{day(r.receivedAt)}</dd><dd className="tabular-nums">{r.doneAt ? `atendido ${day(r.doneAt)}` : day(r.dueAt)}</dd>
            </dl>
          </div>
          {/* MÉDIA-1 da revisão da junção: o pedido da Minha conta é do sistema — sem "Mudar a situação" (o serviço também recusa) */}
          {r.channel === "account" && next.length > 0 && <p className="mt-3 rounded-lg border border-ad-line bg-ad-subtle px-3 py-2.5 text-sm text-ad-muted">
            Feito pela Minha conta: o sistema atualiza a situação sozinho (a pessoa cancela pela conta ou pelo link do e-mail).</p>}
          {r.channel !== "account" && next.length > 0 && <details className="mt-3 rounded-lg border border-ad-line bg-ad-subtle">
            <summary className="flex min-h-11 cursor-pointer items-center px-3 text-sm font-medium">Mudar a situação</summary>
            <div className="grid gap-3 border-t border-ad-line p-3">
              <ImpactPanel action="privacy.request_status" />
              <PrivacyRequestStatusForm action={changeRequestStatusAction} id={r.id} number={r.number} stepUp={su}
                options={next.map((s) => ({ value: s, label: REQUEST_STATUS_LABEL[s] }))} />
            </div>
          </details>}
        </li>);
      })}</ol>}
  </div>);
}
