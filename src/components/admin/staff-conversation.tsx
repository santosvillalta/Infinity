import Link from "next/link";
import { MessageSquare } from "lucide-react";
import type { SessionUser } from "@/modules/auth/rbac";
import { hasPermission } from "@/modules/auth/rbac";
import { getStaffConversation, type ConversationEntity } from "@/modules/support/support.service";
import { SUPPORT_STATUS_ADMIN, supportConfig } from "@config/support";
import { staffConversationAction } from "@/app/(admin)/admin/atendimento/actions";
import { Badge, Section } from "./ui";
import { ImpactPanel } from "./impact-panel";
import { StaffConversationForm } from "./support-forms";

const fmt = (d: Date) => d.toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo", dateStyle: "short", timeStyle: "short" });
/** B-2 (revisão do PR #62): o job só tenta de novo falha do provedor ou e-mail não configurado, até o limite de tentativas. */
const RETRIED = new Set(["send_failed", "not_configured"]);
const NOT_RETRIED: Record<string, string> = { no_recipient: "sem destinatário", no_public_url: "endereço do site não configurado", entity_missing: "vínculo inexistente" };
function failedText(n: { lastError: string | null; attempts: number }) {
  if (n.lastError && RETRIED.has(n.lastError) && n.attempts < supportConfig.emailRetry.maxAttempts)
    return `O último aviso por e-mail falhou — o sistema tenta de novo (tentativa ${n.attempts} de ${supportConfig.emailRetry.maxAttempts}).`;
  return `O último aviso por e-mail falhou e não será reenviado sozinho (${NOT_RETRIED[n.lastError ?? ""] ?? "tentativas esgotadas"}). Reenvie pelo Atendimento.`;
}

/**
 * "Falar com o cliente" — UM componente para todas as telas com cliente (parte 1: orçamento e pedido). Mostra só a conversa
 * DESTA entidade, o destino do aviso antes de enviar (C1) e o impacto da ação. Quem decide tudo é o serviço do Atendimento.
 */
export async function StaffConversationPanel({ user, entity }: { user: SessionUser; entity: ConversationEntity }) {
  if (!hasPermission(user, "support.read")) return null;
  const v = await getStaffConversation(user, entity);
  const where = entity.kind === "quote" ? "orçamento" : "pedido";       // pós-venda: abre pela página do PEDIDO da solicitação
  const how = v.inAccount ? "pela conta dele (Minha conta → Atendimento)" : `pela página do ${where}, com um código enviado a esse e-mail`;
  const composer = (<div className="grid gap-3">
    {/* C1 (R-111/R-120): o destino à vista antes de enviar */}
    <p className="rounded-lg bg-ad-subtle px-3 py-2 text-sm" data-testid="conversa-destino">O aviso vai para <b className="break-all font-semibold">{v.recipient}</b> — confira com o cliente.
      <span className="mt-1 block text-xs text-ad-muted">O e-mail não leva o texto da mensagem: o cliente lê e responde {how}.</span></p>
    {!v.case && <ImpactPanel action="support.staff_message" />}
    <StaffConversationForm action={staffConversationAction} kind={entity.kind} entityId={entity.id} first={!v.case} max={supportConfig.messageMax} />
  </div>);
  return (
    <Section title="Conversa com o cliente" anchorId="conversa" description={entity.kind === "after_sales" ? "Só a conversa desta solicitação. Nada aqui muda a solicitação, a devolução, o estorno ou o estoque." : `Só a conversa deste ${where}. Nada aqui muda o ${where}, o pagamento ou o estoque.`}
      actions={v.case && <Link href={`/admin/atendimento/${v.case.number}`} className="inline-flex min-h-11 items-center text-sm underline sm:min-h-8">Abrir no Atendimento #{v.case.number}</Link>}>
      <div className="grid gap-3" data-testid="conversa-cliente">
        {v.case && <p className="flex flex-wrap items-center gap-1.5 text-sm"><Badge tone="info">Iniciada pela loja</Badge><Badge tone={SUPPORT_STATUS_ADMIN[v.case.status].tone}>{SUPPORT_STATUS_ADMIN[v.case.status].label}</Badge>
          {v.notice && <span className={v.notice.status === "failed" ? "text-ad-danger" : "text-ad-muted"}>
            {v.notice.status === "sent" && v.notice.sentAt ? `Último aviso por e-mail: ${fmt(v.notice.sentAt)}.` : v.notice.status === "failed" ? failedText(v.notice) : "Aviso por e-mail na fila."}</span>}</p>}
        {v.messages.length > 0 && <ol className="grid gap-2" aria-label="Mensagens">{v.messages.map((m) => (
          <li key={m.id} className={`rounded-lg border px-3 py-2 text-sm ${m.author === "customer" ? "border-ad-info/30 bg-ad-info-bg/40" : m.author === "system" ? "border-dashed border-ad-line text-ad-muted" : "border-ad-line bg-ad-subtle"}`}>
            <p className="text-xs text-ad-muted"><span className="font-medium text-ad-ink">{m.author === "customer" ? `Cliente — ${m.authorLabel}` : m.authorLabel}</span> · {fmt(m.at)}</p>
            <p className="mt-1 whitespace-pre-wrap break-words">{m.body}</p></li>))}</ol>}
        {v.hasOlder && v.case && <p className="text-xs text-ad-muted">Mensagens mais antigas no <Link className="underline" href={`/admin/atendimento/${v.case.number}`}>Atendimento #{v.case.number}</Link>.</p>}
        {v.blocked ? <p className="rounded-lg border border-ad-warning/30 bg-ad-warning-bg px-3 py-2 text-sm" data-testid="conversa-bloqueada">{v.blocked}</p>
          : !v.canWrite ? (!v.case && <p className="text-sm text-ad-muted">Nenhuma conversa com o cliente sobre este {where}.</p>)
          : v.case ? composer
          : <details className="group">
            <summary className="inline-flex min-h-11 cursor-pointer list-none items-center gap-2 rounded-lg border border-ad-line px-4 text-sm font-medium hover:bg-ad-subtle sm:min-h-9" data-testid="falar-com-cliente">
              <MessageSquare className="h-4 w-4" aria-hidden />Falar com o cliente</summary>
            <div className="mt-3">{composer}</div>
          </details>}
      </div>
    </Section>
  );
}
