import Link from "next/link";
import { requireCurrentUser } from "@/lib/auth";
import { db } from "@/lib/db";
import { formatBRL } from "@/lib/money";
import { getShippingSettings } from "@/modules/shipping/shipping-admin.service";
import { PageHeader, Section, Input, Textarea, FieldLabel, Button, Badge, EmptyState, DataTable, THead, TH, TBody, TR, TD, Feedback } from "@/components/admin/ui";
import { ImpactPanel } from "@/components/admin/impact-panel";
import { PageFeedback } from "@/components/admin/page-feedback";
import { ConfirmButton } from "@/components/admin/confirm-button";
import { StepUpField } from "@/components/admin/step-up-field";
import { stepUpView } from "@/modules/auth/step-up";
import { ShippingTest } from "@/components/admin/shipping-test";
import { saveOriginAction, addRuleAction, removeRuleAction, saveTableOptionsAction, testQuoteAction } from "./actions";

export const dynamic = "force-dynamic";
const cep = (z: string) => `${z.slice(0, 5)}-${z.slice(5)}`;

export default async function ShippingPage({ searchParams }: { searchParams: Promise<{ msg?: string; erro?: string }> }) {
  const user = await requireCurrentUser();
  const su = stepUpView(user);   // B1 (revisão do #69, P-2/P-11): frete, frete grátis e retirada pedem o código
  const sp = await searchParams;
  const s = await getShippingSettings(user);
  const offers = await db.productOffer.findMany({ where: { isActive: true, product: { deletedAt: null, status: { in: ["active", "draft"] } } }, include: { product: { select: { name: true } } }, orderBy: [{ product: { name: "asc" } }, { packQty: "asc" }] });
  const ME: Record<string, readonly [string, "neutral" | "warning" | "success"]> = { nao_configurado: ["Não configurado", "neutral"], sandbox: ["Configurado (teste)", "warning"], producao: ["Configurado", "success"] };
  return (<div>
    <PageHeader title="Frete" description="De onde você envia, retirada na loja e sua tabela de valores. Se nenhuma opção cobrir o CEP do cliente, a compra fica bloqueada — nunca vira frete grátis." />
    <PageFeedback sp={sp} />

    <Section title="Origem e retirada">
      <form action={saveOriginAction} className="grid gap-4 md:grid-cols-2">
        <div className="md:col-span-2"><ImpactPanel action="shipping.origin" /></div>
        <FieldLabel label="CEP de onde os pedidos saem" hint={s.originZip ? undefined : "Pendente — sem ele o Melhor Envio não cota."}><Input name="originZip" defaultValue={s.originZip ?? ""} inputMode="numeric" placeholder="00000-000" /></FieldLabel>
        <FieldLabel label="Endereço para retirada na loja" hint="Deixe vazio para não oferecer retirada." className="md:col-span-2"><Textarea name="pickupAddress" rows={2} defaultValue={s.pickupAddress} /></FieldLabel>
        <div className="md:col-span-2"><StepUpField stepUp={su} id="su-origem" /></div>
        <div className="md:col-span-2"><Button type="submit">Salvar</Button></div>
      </form>
    </Section>

    <Section title="Tabela própria de frete" description="Valor por faixa de CEP e peso. A faixa mais barata que cobre o CEP e o peso é a oferecida." actions={<Badge tone={s.table.isActive && s.table.rules.length ? "success" : "neutral"}>{s.table.isActive && s.table.rules.length ? "Em uso" : "Desligada"}</Badge>}>
      <div id="tabela" />
      <form action={saveTableOptionsAction} className="mb-4 grid gap-3 md:grid-cols-3">
        <div className="md:col-span-3"><ImpactPanel action="shipping.free_above" /></div>
        <FieldLabel label="Nome mostrado ao cliente"><Input name="displayName" defaultValue={s.table.displayName} required /></FieldLabel>
        <FieldLabel label="Frete grátis acima de (R$)" hint="Vazio = sem frete grátis. Só vale se preenchido."><Input name="freeAbove" inputMode="decimal" defaultValue={s.table.freeAboveCents ? (s.table.freeAboveCents / 100).toFixed(2).replace(".", ",") : ""} /></FieldLabel>
        <label className="flex items-center gap-2 self-end pb-2 text-sm"><input type="checkbox" name="isActive" defaultChecked={s.table.isActive} className="h-4 w-4" /> Usar esta tabela no checkout</label>
        <div className="md:col-span-3"><StepUpField stepUp={su} id="su-tabela" /></div>
        <div className="md:col-span-3"><Button type="submit" variant="secondary">Salvar opções</Button></div>
      </form>
      <DataTable caption="Faixas de frete">
        <THead><TH>CEP inicial</TH><TH>CEP final</TH><TH>Peso até</TH><TH>Valor</TH><TH>Prazo</TH><TH><span className="sr-only">Ações</span></TH></THead>
        <TBody>{s.table.rules.map((r, i) => (<TR key={`${r.zipFrom}-${r.zipTo}-${r.maxWeightGrams}`}>
          <TD label="CEP inicial">{cep(r.zipFrom)}</TD><TD label="CEP final">{cep(r.zipTo)}</TD>
          <TD label="Peso até">{(r.maxWeightGrams / 1000).toLocaleString("pt-BR")} kg</TD>
          <TD label="Valor">{r.priceCents === 0 ? <Badge tone="info">Grátis nesta faixa</Badge> : formatBRL(r.priceCents)}</TD>
          <TD label="Prazo">{r.etaDays != null ? `${r.etaDays} dia(s) úteis` : "—"}</TD>
          <TD label="Ações"><form action={removeRuleAction} className="flex items-center gap-1"><input type="hidden" name="index" value={i} /><StepUpField stepUp={su} id={`su-faixa-${i}`} compact /><ConfirmButton message={`Remover a faixa ${cep(r.zipFrom)} a ${cep(r.zipTo)}?`}>Remover</ConfirmButton></form></TD>
        </TR>))}</TBody>
      </DataTable>
      {s.table.rules.length === 0 && <EmptyState title="Nenhuma faixa cadastrada" description="Cadastre ao menos uma faixa para oferecer entrega com sua tabela." />}
      <form action={addRuleAction} className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
        <div className="sm:col-span-2 lg:col-span-5"><ImpactPanel action="shipping.table" compact /></div>
        <FieldLabel label="CEP inicial"><Input name="zipFrom" required inputMode="numeric" placeholder="01000-000" /></FieldLabel>
        <FieldLabel label="CEP final"><Input name="zipTo" required inputMode="numeric" placeholder="09999-999" /></FieldLabel>
        <FieldLabel label="Peso até (kg)"><Input name="maxWeightKg" required inputMode="decimal" /></FieldLabel>
        <FieldLabel label="Valor (R$)" hint="0 = grátis nesta faixa, de propósito."><Input name="price" required inputMode="decimal" /></FieldLabel>
        <FieldLabel label="Prazo (dias úteis)"><Input name="etaDays" type="number" min={0} /></FieldLabel>
        <div className="sm:col-span-2 lg:col-span-5"><StepUpField stepUp={su} id="su-nova-faixa" /></div>
        <div className="sm:col-span-2 lg:col-span-5"><Button type="submit" variant="secondary">Adicionar faixa</Button></div>
      </form>
    </Section>

    <Section title="Melhor Envio" actions={<Badge tone={ME[s.melhorEnvio][1]}>{ME[s.melhorEnvio][0]}</Badge>}>
      <p className="text-sm text-slate-600 dark:text-slate-400">Cotação automática com transportadoras. A conexão é configuração técnica (credencial no servidor) — o painel só mostra a situação.</p>
    </Section>

    <Section title="Testar frete" description="Mostra exatamente as opções que o checkout ofereceria.">
      <div id="testar" />
      {s.activeProductsWithoutDimensions.length > 0 && <Feedback kind="warning">{s.activeProductsWithoutDimensions.length} produto(s) publicado(s) sem medidas: <Link href="/admin/produtos" className="underline">revisar</Link>.</Feedback>}
      <ShippingTest action={testQuoteAction} offers={offers.map((o) => ({ id: o.id, label: `${o.product.name} — ${o.label}` }))} />
    </Section>
  </div>);
}
