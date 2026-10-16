import { requireCurrentUser } from "@/lib/auth";
import { getCompany } from "@/modules/store-settings/store-settings.service";
import { PageHeader, Section, Input, Textarea, FieldLabel, Button, Badge } from "@/components/admin/ui";
import { ImpactPanel } from "@/components/admin/impact-panel";
import { PageFeedback } from "@/components/admin/page-feedback";
import { StepUpField } from "@/components/admin/step-up-field";
import { stepUpView } from "@/modules/auth/step-up";
import { saveCompanyAction } from "./actions";

export const dynamic = "force-dynamic";

export default async function CompanyPage({ searchParams }: { searchParams: Promise<{ msg?: string; erro?: string }> }) {
  const user = await requireCurrentUser();
  const sp = await searchParams;
  const fields = await getCompany(user);
  const pendentes = fields.filter((f) => f.pending).length;
  return (<div>
    <PageHeader title="Dados da empresa" description="Aparecem no rodapé, na página de contato e nos dados estruturados da loja. Campo vazio fica pendente — nada é preenchido automaticamente." />
    <PageFeedback sp={sp} />
    <Section title="Identificação e contato" actions={pendentes ? <Badge tone="warning">{pendentes} pendente(s)</Badge> : <Badge tone="success">Completo</Badge>}>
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
    <p className="mt-4 text-xs text-slate-500">O CNPJ é conferido pelos dígitos verificadores (sem consulta à Receita). Domínio, e-mail de envio e credenciais de pagamento são configuração técnica — veja <a className="underline" href="/admin/status">Status da loja</a>.</p>
  </div>);
}
