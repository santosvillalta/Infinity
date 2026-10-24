import { requireCurrentUser } from "@/lib/auth";
import { plural } from "@/lib/pt-format";
import { getCompany, getOwnerNoticeSettings } from "@/modules/store-settings/store-settings.service";
import { PageHeader, Section, Input, Textarea, FieldLabel, Button, Badge } from "@/components/admin/ui";
import { ImpactPanel } from "@/components/admin/impact-panel";
import { PageFeedback } from "@/components/admin/page-feedback";
import { StepUpField } from "@/components/admin/step-up-field";
import { stepUpView } from "@/modules/auth/step-up";
import { getAlertSettings } from "@/modules/security-alerts/alerts-settings.service";
import { alertsDestination } from "@/modules/security-alerts/alerts.service";
import { saveAlertsEmailAction, saveCompanyAction, saveOwnerNoticesAction } from "./actions";

export const dynamic = "force-dynamic";

export default async function CompanyPage({ searchParams }: { searchParams: Promise<{ msg?: string; erro?: string }> }) {
  const user = await requireCurrentUser();
  const sp = await searchParams;
  const [fields, owner, alerts, effective] = await Promise.all([getCompany(user), getOwnerNoticeSettings(user), getAlertSettings(user), alertsDestination()]);
  const pendentes = fields.filter((f) => f.pending).length;
  return (<div>
    <PageHeader title="Dados da empresa" description="Aparecem no rodapé, na página de contato e nos dados estruturados da loja. Campo vazio fica pendente — nada é preenchido automaticamente." />
    <PageFeedback sp={sp} />
    <Section title="Identificação e contato" actions={pendentes ? <Badge tone="warning">{plural(pendentes, "pendente", "pendentes")}</Badge> : <Badge tone="success">Completo</Badge>}>
      <form action={saveCompanyAction} className="grid gap-4 md:grid-cols-2">
        <div className="md:col-span-2"><ImpactPanel action="store.company" compact /></div>
        {fields.map((f) => (
          <FieldLabel key={f.key} label={`${f.label}${f.pending ? " — pendente" : ""}`} hint={f.hint} className={f.key === "store.address" ? "md:col-span-2" : undefined}>
            {f.key === "store.address"
              ? <Textarea name={f.key} rows={2} defaultValue={f.value} />
              : <Input name={f.key} defaultValue={f.value} type={f.key === "store.email" ? "email" : "text"} inputMode={f.key === "store.cnpj" || f.key === "store.whatsapp_number" ? "numeric" : undefined} />}
          </FieldLabel>))}
        <div className="md:col-span-2"><StepUpField stepUp={stepUpView(user)} id="su-empresa" /></div>
        <div className="md:col-span-2"><Button type="submit">Salvar dados</Button></div>
      </form>
    </Section>
    {/* aviso de venda e de novo pedido de orçamento para a LOJA (docs/03-funcionalidades/AVISO_DE_VENDA.md) */}
    <Section title="Avisos por e-mail para a loja" description="A cada venda paga, um e-mail “Nova venda nº … — prepare o pacote e despache até …”, com fotos, itens, total, frete e só a cidade do cliente. Nada vai ao cliente."
      actions={owner.email ? <Badge tone="success">Ligado</Badge> : <Badge tone="warning">Sem e-mail — nenhum aviso sai</Badge>}>
      <form action={saveOwnerNoticesAction} className="grid gap-4 md:grid-cols-2" data-testid="avisos-loja">
        <FieldLabel label="E-mail para avisos de venda" hint="Vazio = não envia. Pode ser o seu e-mail ou o da equipe que despacha. Este e-mail também recebe os alertas de segurança enquanto o campo de alertas estiver vazio — por isso só dá para esvaziá-lo se o campo de alertas estiver preenchido.">
          <Input name="email" type="email" defaultValue={owner.email} placeholder="ex.: vendas@suaempresa.com.br" /></FieldLabel>
        <label className="flex min-h-11 items-start gap-3 self-end text-sm md:pb-2">
          <input type="checkbox" name="quoteRequests" defaultChecked={owner.quoteRequests} className="mt-0.5 h-5 w-5 shrink-0" />
          <span><span className="font-medium">Avisar também novos pedidos de orçamento e manutenção</span><span className="block text-xs text-ad-muted">“Novo pedido de orçamento nº …”, com o resumo (sem os dados do cliente).</span></span></label>
        <div className="md:col-span-2"><ImpactPanel action="store.owner_notices" compact /></div>
        <div className="md:col-span-2"><StepUpField stepUp={stepUpView(user)} id="su-avisos" /></div>
        <div className="md:col-span-2"><Button type="submit">Salvar avisos</Button></div>
      </form>
    </Section>
    {/* alertas de segurança por e-mail (R-23): docs/05-seguranca/ALERTAS_SEGURANCA_EMAIL.md */}
    <Section title="Alertas de segurança por e-mail" description="Um e-mail curto quando algo pede atenção: login errado no painel, login novo, estorno alto ou em sequência pedido pelo painel da Infinity (o estorno feito direto no painel do Mercado Pago ainda não gera alerta), dinheiro em dúvida (pagamento, cobrança retida, disputa), mudança de papel, ativação ou desativação de usuário, segundo fator (2FA) e mudança dos dados da empresa. Nada de senha, código ou dado de cliente vai no e-mail; no máximo um por tipo a cada poucos minutos."
      actions={effective ? <Badge tone="success">Ligado</Badge> : <Badge tone="warning">Sem e-mail — nenhum alerta sai</Badge>}>
      <form action={saveAlertsEmailAction} className="grid gap-4 md:grid-cols-2" data-testid="alertas-seguranca">
        <FieldLabel label="E-mail para alertas de segurança" hint="Vazio = usa o e-mail para avisos de venda (e só dá para esvaziar se ele estiver preenchido). Use um e-mail que só você lê com atenção; se mudar este campo, o aviso vai também ao e-mail que recebia antes.">
          <Input name="email" type="email" defaultValue={alerts.email} placeholder="ex.: seguranca@suaempresa.com.br" /></FieldLabel>
        <div className="md:col-span-2"><ImpactPanel action="store.security_alerts" compact /></div>
        <div className="md:col-span-2"><StepUpField stepUp={stepUpView(user)} id="su-alertas" /></div>
        <div className="md:col-span-2"><Button type="submit">Salvar alertas</Button></div>
      </form>
    </Section>
    <p className="mt-4 text-xs text-slate-500">O CNPJ é conferido pelos dígitos verificadores (sem consulta à Receita). Domínio, e-mail de envio e credenciais de pagamento são configuração técnica — veja <a className="underline" href="/admin/status">Status da loja</a>.</p>
  </div>);
}
