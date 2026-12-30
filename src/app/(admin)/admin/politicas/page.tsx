import Link from "next/link";
import { requireCurrentUser } from "@/lib/auth";
import { getPolicies } from "@/modules/store-settings/store-settings.service";
import { PageHeader, Section, Textarea, Button, Badge, Feedback } from "@/components/admin/ui";
import { ImpactPanel } from "@/components/admin/impact-panel";
import { StepUpField } from "@/components/admin/step-up-field";
import { stepUpView } from "@/modules/auth/step-up";
import { PageFeedback } from "@/components/admin/page-feedback";
import { FormDraftGuard } from "@/components/admin/draft-guard";
import { savePolicyAction } from "../empresa/actions";

export const dynamic = "force-dynamic";

export default async function PoliciesPage({ searchParams }: { searchParams: Promise<{ msg?: string; erro?: string; p?: string }> }) {
  const user = await requireCurrentUser();
  const su = stepUpView(user);   // B1 (revisão do #69, P-11): publicar política pede o código
  const sp = await searchParams;
  const policies = await getPolicies(user);
  const atual = policies.find((x) => x.key === sp.p) ?? policies[0];
  return (<div>
    <PageHeader title="Políticas" description="Textos institucionais exibidos na loja. Escreva em texto simples; deixe uma linha em branco entre parágrafos." />
    <PageFeedback sp={sp} />
    <Feedback kind="info">As políticas e os Termos de uso têm efeito jurídico (Código de Defesa do Consumidor e LGPD). O painel não gera nem sugere texto — use o conteúdo revisado pela empresa. O “Sobre a empresa” é um texto de apresentação, sem efeito jurídico, mas também vale na loja assim que for publicado.</Feedback>
    <div className="grid gap-4 md:grid-cols-[14rem_1fr]">
      <nav aria-label="Políticas" className="flex flex-row flex-wrap gap-1 md:flex-col">
        {policies.map((p) => (
          <Link key={p.key} href={`?p=${encodeURIComponent(p.key)}`} aria-current={p.key === atual.key ? "page" : undefined}
            className={`flex items-center justify-between gap-2 rounded-md px-3 py-2 text-sm ${p.key === atual.key ? "bg-sky-50 font-medium dark:bg-sky-950" : "hover:bg-slate-100 dark:hover:bg-slate-800"}`}>
            <span>{p.label}</span><Badge tone={p.pending ? "warning" : "success"}>{p.pending ? "Pendente" : "Publicada"}</Badge>
          </Link>))}
      </nav>
      <Section title={atual.label} className="mt-0" description={atual.pending ? (atual.slug === "sobre" ? "Ainda sem texto: a página pública mostra um aviso de que mais informações serão publicadas em breve." : "Ainda sem texto: a página pública informa que a política está em elaboração.") : `Publicada em /institucional/${atual.slug}`}>
        {/* `key` por política (bug relatado pelo dono, 25/10): trocar de política é navegação no navegador (mesma página, outro `?p=`);
            sem a chave o React reaproveitava a caixa, e o texto digitado numa política aparecia na outra — risco de publicar no lugar errado */}
        <form key={atual.key} action={savePolicyAction} className="space-y-3">
          <FormDraftGuard name={`politica-${atual.key}`} />
          <ImpactPanel action="store.policy" compact />
          <input type="hidden" name="key" value={atual.key} /><input type="hidden" name="$label" value={atual.label} />
          <label htmlFor="texto-politica" className="sr-only">Texto de {atual.label}</label>
          <Textarea id="texto-politica" name="text" rows={18} defaultValue={atual.value} placeholder="Cole aqui o texto definitivo." />
          <StepUpField stepUp={su} id="su-politica" />
          <div className="flex flex-wrap items-center gap-3"><Button type="submit">Salvar e publicar</Button>
            {!atual.pending && <Link href={`/institucional/${atual.slug}`} target="_blank" className="text-sm underline">Ver na loja</Link>}</div>
        </form>
      </Section>
    </div>
  </div>);
}
