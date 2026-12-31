import Link from "next/link";
import { plural } from "@/lib/pt-format";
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
import { saveOriginAction, saveDispatchDaysAction, addRuleAction, removeRuleAction, saveTableOptionsAction, saveFreeShippingAction, testQuoteAction } from "./actions";
import { savePickupExpressAction } from "./actions";
import { pickupExpressSettings } from "@/modules/pickup-express";
import { pickupExpressConfig, pickupHoursLabel } from "@config/pickup-express";

export const dynamic = "force-dynamic";
const cep = (z: string) => `${z.slice(0, 5)}-${z.slice(5)}`;
const reais = (c: number) => (c / 100).toFixed(2).replace(".", ",");
const PRODUTOS_SEM_MEDIDAS_MOSTRADOS = 5;

/**
 * Frete, na ordem em que as coisas acontecem (docs/03-funcionalidades/UIUX_FRETE_MAIS_FACIL.md): 1 de onde sai e retirada →
 * 2 Melhor Envio (principal) → 3 tabela própria (opcional) → 4 testar. Só a apresentação mudou: as ações, os campos, a
 * cotação (Melhor Envio primeiro; a tabela só quando ele não está configurado ou não responde; a retirada sempre que
 * houver) e os painéis de impacto são os de antes.
 */
export default async function ShippingPage({ searchParams }: { searchParams: Promise<{ msg?: string; erro?: string }> }) {
  const user = await requireCurrentUser();
  const su = stepUpView(user);   // B1 (revisão do #69, P-2/P-11): frete, frete grátis e retirada pedem o código
  const sp = await searchParams;
  const s = await getShippingSettings(user);
  const pickupCfg = await pickupExpressSettings(user);
  const offers = await db.productOffer.findMany({ where: { isActive: true, product: { deletedAt: null, status: { in: ["active", "draft"] } } }, include: { product: { select: { name: true } } }, orderBy: [{ product: { name: "asc" } }, { packQty: "asc" }] });
  const ME: Record<string, readonly [string, "neutral" | "warning" | "success"]> = { nao_configurado: ["Não configurado", "neutral"], sandbox: ["Configurado (teste)", "warning"], producao: ["Configurado", "success"] };
  const ME_TEXTO: Record<string, string> = {
    nao_configurado: "Ainda não está conectado. A conexão é uma configuração técnica (a credencial fica no servidor, nunca no painel): peça ao suporte técnico. Enquanto não estiver conectado, quem calcula o frete é a tabela própria (passo 3), desde que o CEP de origem esteja preenchido.",
    sandbox: "Conectado ao ambiente de TESTE do Melhor Envio: os valores são de teste, não os reais.",
    producao: "Conectado: as cotações são reais, calculadas na hora para cada CEP.",
  };
  const semMedidas = s.activeProductsWithoutDimensions;
  return (<div>
    <PageHeader title="Frete" description="Como o cliente recebe o pedido: de onde você envia, se há retirada na loja e como o frete é calculado. Se nenhuma opção cobrir o CEP do cliente, a compra fica bloqueada — nunca vira frete grátis." />
    <PageFeedback sp={sp} />
    <p className="text-sm text-ad-muted">Siga na ordem: <b>1</b> diga de onde você envia; <b>2</b> use o Melhor Envio (o jeito mais simples) <b>ou</b> <b>3</b> cadastre a sua tabela; <b>4</b> teste para ver o que o cliente verá.</p>

    <Section title="1. De onde sai e retirada" description="O CEP de onde você despacha os pedidos e, se quiser, o endereço onde o cliente pode retirar.">
      {!s.originZip && <Feedback kind="warning">Falta o CEP de origem: nenhuma opção de frete (nem a tabela, nem a retirada) é calculada e a compra fica bloqueada.</Feedback>}
      <form action={saveOriginAction} className="grid gap-4 md:grid-cols-2">
        <div className="md:col-span-2"><ImpactPanel action="shipping.origin" /></div>
        <FieldLabel label="CEP de onde os pedidos saem" hint={s.originZip ? "Exemplo: 01001-000." : "Pendente — sem ele nenhuma opção de frete (nem a tabela, nem a retirada) é calculada. Exemplo: 01001-000."}><Input name="originZip" defaultValue={s.originZip ?? ""} inputMode="numeric" placeholder="01001-000" /></FieldLabel>
        <FieldLabel label="Endereço para retirada na loja" hint="O cliente pode escolher retirar aqui, sem pagar frete. Deixe vazio para não oferecer retirada." className="md:col-span-2"><Textarea name="pickupAddress" rows={2} defaultValue={s.pickupAddress} placeholder="Rua das Flores, 100 — Centro, São Paulo/SP (seg. a sex., 9h às 17h)" /></FieldLabel>
        <div className="md:col-span-2"><StepUpField stepUp={su} id="su-origem" /></div>
        <div className="md:col-span-2"><Button type="submit">Salvar</Button></div>
      </form>
    </Section>

    {/* retirada expressa (plano §4.4): desligada por padrão; horário e limites seguem os padrões aprovados pelo dono (config/pickup-express.ts) */}
    <div id="retirada-expressa" className="scroll-mt-20"><Section title="Retirada expressa por aplicativo" description="O cliente de São Paulo (capital) paga no site, chama o Uber, o 99 ou um motoboy, e você entrega a peça a quem disser o código.">
      {pickupCfg.pending > 0 && <Feedback kind="info">{pickupCfg.pending === 1 ? "Há 1 retirada paga esperando" : `Há ${pickupCfg.pending} retiradas pagas esperando`}. Não peça para trocar o segredo do código no servidor agora: os códigos desses clientes mudariam e a peça não sairia com o código antigo.</Feedback>}
      {pickupCfg.enabled && !pickupCfg.secretOk && <Feedback kind="warning">Está ligada, mas falta o segredo do código (PICKUP_CODE_SECRET) no servidor: a opção continua desligada para o cliente até ele existir.</Feedback>}
      {pickupCfg.enabled && !pickupCfg.addressOk && <Feedback kind="warning">Está ligada, mas falta o endereço para retirada na seção 1: a opção continua desligada para o cliente até ele ser preenchido.</Feedback>}
      <form action={savePickupExpressAction} className="grid gap-4 md:grid-cols-2">
        <div className="md:col-span-2"><ImpactPanel action="shipping.pickup_express" /></div>
        <label className="flex min-h-11 items-start gap-2.5 text-sm font-medium md:col-span-2"><input type="checkbox" name="enabled" defaultChecked={pickupCfg.enabled} className="mt-0.5 h-5 w-5 shrink-0" /><span>Oferecer a retirada expressa <span className="font-normal text-slate-500">(desligue num dia em que não estiver na loja)</span></span></label>
        <FieldLabel label="Região mostrada antes do pagamento" hint="Só o bairro, para o cliente estimar a corrida. O endereço completo aparece só depois do pagamento. Com outro artigo, escreva junto: da Vila Mariana." className="md:col-span-2"><Input name="region" required maxLength={60} defaultValue={pickupCfg.region} /></FieldLabel>
        <FieldLabel label="Instruções de chegada" hint="Aparece só na página do pedido pago. Exemplo: toque a campainha e aguarde na calçada."><Textarea name="arrivalNote" rows={3} maxLength={300} defaultValue={pickupCfg.arrivalNote} /></FieldLabel>
        <FieldLabel label="Dias fechados (feriados)" hint="Uma data por linha, no formato AAAA-MM-DD. Exemplo: 2026-12-25."><Textarea name="closedDates" rows={3} defaultValue={pickupCfg.closedDates.join("\n")} /></FieldLabel>
        <p className="text-sm text-slate-600 md:col-span-2 dark:text-slate-300">Horário: {pickupHoursLabel()}. Pronto em até {pickupExpressConfig.prepMinutes} min. Limites: {pickupExpressConfig.maxWeightGrams / 1000} kg e {pickupExpressConfig.maxSideMm / 10} cm no maior lado. Confirmação extra acima de R$ {pickupExpressConfig.highValueCents / 100}.</p>
        <div className="md:col-span-2"><StepUpField stepUp={su} id="su-retirada-expressa" /></div>
        <div className="md:col-span-2"><Button type="submit">Salvar</Button></div>
      </form>
    </Section></div>

    {/* pedido do dono (31/10): o prazo de despacho padrão editável aqui — docs/03-funcionalidades/PRAZO_DESPACHO_PAINEL.md */}
    <Section title="Prazo para despachar" description="Em quantos dias úteis, depois do pagamento, os pedidos saem da loja. O cliente vê esse prazo somado ao da transportadora.">
      <div id="despacho" />
      {s.defaultDispatchDays === null && <Feedback kind="warning">O prazo de despacho ainda não foi definido.</Feedback>}
      <form action={saveDispatchDaysAction} className="grid gap-4 md:grid-cols-2">
        <div className="md:col-span-2"><ImpactPanel action="shipping.dispatch_days" /></div>
        <FieldLabel label="Prazo de despacho padrão (dias úteis)" hint="0 = no mesmo dia: o cliente vê só o prazo da transportadora. Vale para os itens sem prazo próprio; o prazo de um item sob encomenda fica no cadastro dele (Frete e medidas).">
          <Input name="days" type="number" inputMode="numeric" min={0} max={60} step={1} required defaultValue={s.defaultDispatchDays ?? ""} placeholder="0" /></FieldLabel>
        <div className="md:col-span-2"><StepUpField stepUp={su} id="su-despacho" /></div>
        <div className="md:col-span-2"><Button type="submit">Salvar prazo</Button></div>
      </form>
    </Section>

    <Section title="2. Melhor Envio (principal)" description="O jeito mais simples: o frete é calculado sozinho, na hora, com as transportadoras do Melhor Envio." actions={<Badge tone={ME[s.melhorEnvio][1]}>{ME[s.melhorEnvio][0]}</Badge>}>
      <p className="text-sm">A cotação é automática: o cliente informa o CEP no checkout e o Melhor Envio devolve as opções e os valores. Você não precisa cadastrar preços.</p>
      <p className="mt-2 text-sm">Para calcular, ele precisa de duas coisas: o <b>CEP de onde os pedidos saem</b> (passo 1) e o <b>peso e as medidas de cada produto</b> (em Produtos → <i>Frete e medidas</i>).</p>
      <p className="mt-2 text-sm text-ad-muted">{ME_TEXTO[s.melhorEnvio]}</p>
      {semMedidas.length > 0 && <Feedback kind="warning" className="mt-3"><span><b>{plural(semMedidas.length, "produto publicado", "produtos publicados")} sem peso ou medidas</b> — sem isso o Melhor Envio não calcula o frete deles:{" "}
        {semMedidas.slice(0, PRODUTOS_SEM_MEDIDAS_MOSTRADOS).map((p, i) => <span key={p.id}>{i > 0 && ", "}<Link href={`/admin/produtos/${p.id}`} className="underline">{p.name}</Link></span>)}
        {semMedidas.length > PRODUTOS_SEM_MEDIDAS_MOSTRADOS && <> e mais {semMedidas.length - PRODUTOS_SEM_MEDIDAS_MOSTRADOS}. <Link href="/admin/produtos" className="underline">Ver produtos</Link></>}.</span></Feedback>}
    </Section>

    {/* R-190 (decisão do dono, 01/11): frete grátis com teto, para TODAS as opções cotadas — docs/03-funcionalidades/R-190_FRETE_GRATIS_ATE_TETO.md */}
    <Section title="Frete grátis" description="Nos pedidos a partir de um valor, a loja paga uma parte do frete. Vale para todas as opções do checkout (Melhor Envio e tabela); a retirada já é sem custo. Você escolhe se a ajuda vale em todas as entregas ou só na mais barata.">
      <div id="frete-gratis" />
      {s.freeShipping.freeAboveCents == null
        ? <Feedback kind="info">Frete grátis desligado: o cliente paga o frete inteiro em qualquer pedido.</Feedback>
        : s.freeShipping.capCents === 0
          ? <Feedback kind="warning">A loja paga R$ 0,00: nenhum frete fica mais barato. Informe um valor para oferecer frete grátis.</Feedback>
          : s.freeShippingMode === "cheapest"
            ? <p className="text-sm">Hoje: pedidos a partir de <b>{formatBRL(s.freeShipping.freeAboveCents)}</b> — a loja paga a <b>mesma ajuda em todas as entregas</b>: o preço da entrega mais barata, até <b>{formatBRL(s.freeShipping.capCents)}</b>. A mais barata sai <b>grátis</b> (se custar até esse valor); nas outras, o cliente paga a diferença.</p>
            : <p className="text-sm">Hoje: pedidos a partir de <b>{formatBRL(s.freeShipping.freeAboveCents)}</b> têm até <b>{formatBRL(s.freeShipping.capCents)}</b> do frete pagos pela loja, <b>em todas as entregas</b>. Frete até esse valor sai <b>grátis</b>; acima, o cliente paga só a diferença.</p>}
      <form action={saveFreeShippingAction} className="mt-3 grid gap-3 md:grid-cols-2">
        <div className="md:col-span-2"><ImpactPanel action="shipping.free_above" /></div>
        <FieldLabel label="Frete grátis a partir de (R$)" hint="Valor do carrinho, sem o frete. Vazio = sem frete grátis. Exemplo: 150,00 — pedidos de R$ 150,00 ou mais."><Input name="freeAbove" inputMode="decimal" defaultValue={s.freeShipping.freeAboveCents ? reais(s.freeShipping.freeAboveCents) : ""} placeholder="150,00" /></FieldLabel>
        <FieldLabel label="A loja paga até (R$)" hint="Quanto do frete a loja paga, no máximo, nesses pedidos. Exemplo: 30,00. Em “Em todas as entregas”, frete de R$ 25,00 sai grátis e frete de R$ 40,00 fica R$ 10,00 para o cliente. Em “Pela entrega mais barata”, a mesma ajuda sai de todas e só a mais barata fica grátis. 0 = a loja não paga nada."><Input name="cap" inputMode="decimal" required defaultValue={reais(s.freeShipping.capCents)} placeholder="30,00" /></FieldLabel>
        <fieldset className="grid gap-2 md:col-span-2"><legend className="mb-1 text-sm font-medium">Onde a loja ajuda</legend>
          {([["cheapest", "Pela entrega mais barata", "A mais barata sai grátis até o limite. Nas outras, o cliente paga a diferença."], ["all", "Em todas as entregas", "Como é hoje: cada uma perde até o limite."]] as const).map(([value, title, hint]) => (
            <label key={value} className="flex min-h-11 cursor-pointer items-start gap-3 rounded-lg border border-ad-line px-3 py-2 text-sm has-[:checked]:border-ad-ink has-[:checked]:bg-ad-subtle">
              <input type="radio" name="mode" value={value} required defaultChecked={s.freeShippingMode === value} className="mt-1 h-4 w-4 shrink-0" />
              <span><span className="block font-medium">{title}</span><span className="text-xs text-ad-muted">{hint}</span></span></label>))}</fieldset>
        <div className="md:col-span-2"><StepUpField stepUp={su} id="su-frete-gratis" /></div>
        <div className="md:col-span-2"><Button type="submit">Salvar frete grátis</Button></div>
      </form>
    </Section>

    <Section title="3. Tabela própria (opcional)" description="Você define os valores por faixa de CEP e peso. Serve para quem não usa o Melhor Envio, ou como reserva: ela só entra no checkout quando o Melhor Envio não está configurado, não responde ou não devolve opção para o CEP." actions={<Badge tone={s.table.isActive && s.table.rules.length ? "success" : "neutral"}>{s.table.isActive && s.table.rules.length ? "Em uso" : "Desligada"}</Badge>}>
      <div id="tabela" />
      <Feedback kind="info">Usa o Melhor Envio? Então não precisa desta tabela.</Feedback>
      <p className="mb-4 text-xs text-ad-muted">A tabela também usa o CEP de origem e o peso dos produtos (passos 1 e 2).</p>
      <form action={saveTableOptionsAction} className="mb-4 grid gap-3 md:grid-cols-2">
        <div className="md:col-span-2"><ImpactPanel action="shipping.table" compact /></div>
        <FieldLabel label="Nome mostrado ao cliente" hint="É o nome que o cliente vê no checkout. Exemplo: Motoboy SP."><Input name="displayName" defaultValue={s.table.displayName} required placeholder="Motoboy SP" /></FieldLabel>
        <label className="flex items-center gap-2 self-end pb-2 text-sm"><input type="checkbox" name="isActive" defaultChecked={s.table.isActive} className="h-4 w-4" /> Usar esta tabela no checkout</label>
        <p className="text-xs text-ad-muted md:col-span-2">O frete grátis vale também para a tabela: veja a seção <a href="#frete-gratis" className="underline">Frete grátis</a>.</p>
        <div className="md:col-span-2"><StepUpField stepUp={su} id="su-tabela" /></div>
        <div className="md:col-span-2"><Button type="submit" variant="secondary">Salvar opções</Button></div>
      </form>
      <DataTable caption="Faixas de frete">
        <THead><TH>CEP inicial</TH><TH>CEP final</TH><TH>Peso até</TH><TH>Valor</TH><TH>Prazo</TH><TH><span className="sr-only">Ações</span></TH></THead>
        <TBody>{s.table.rules.map((r, i) => (<TR key={`${r.zipFrom}-${r.zipTo}-${r.maxWeightGrams}`}>
          <TD label="CEP inicial">{cep(r.zipFrom)}</TD><TD label="CEP final">{cep(r.zipTo)}</TD>
          <TD label="Peso até">{(r.maxWeightGrams / 1000).toLocaleString("pt-BR")} kg</TD>
          <TD label="Valor">{r.priceCents === 0 ? <Badge tone="info">Grátis nesta faixa</Badge> : formatBRL(r.priceCents)}</TD>
          <TD label="Prazo">{r.etaDays != null ? plural(r.etaDays, "dia útil", "dias úteis") : "—"}</TD>
          <TD label="Ações"><form action={removeRuleAction} className="flex items-center gap-1"><input type="hidden" name="index" value={i} /><StepUpField stepUp={su} id={`su-faixa-${i}`} compact /><ConfirmButton message={`Remover a faixa ${cep(r.zipFrom)} a ${cep(r.zipTo)}?`}>Remover</ConfirmButton></form></TD>
        </TR>))}</TBody>
      </DataTable>
      {s.table.rules.length === 0 && <EmptyState title="Nenhuma faixa cadastrada" description="Cadastre ao menos uma faixa para oferecer entrega com sua tabela." />}
      <div className="mt-5 text-sm">
        <p className="font-medium">Adicionar uma faixa</p>
        <p className="mt-1 text-ad-muted">Cada faixa diz: para estes CEPs, até este peso, cobra este valor. <b>Exemplo:</b> CEP 01000-000 a 05999-999, até 5 kg, R$ 20,00, 1 dia útil — Motoboy SP.</p>
        <p className="mt-1 text-ad-muted">Se duas faixas cobrirem o mesmo CEP e peso, vale a que foi cadastrada primeiro: evite faixas que se sobrepõem.</p>
      </div>
      <form action={addRuleAction} className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
        <div className="sm:col-span-2 lg:col-span-5"><ImpactPanel action="shipping.table" compact /></div>
        <FieldLabel label="CEP inicial" hint="Primeiro CEP da faixa."><Input name="zipFrom" required inputMode="numeric" placeholder="01000-000" /></FieldLabel>
        <FieldLabel label="CEP final" hint="Último CEP da faixa."><Input name="zipTo" required inputMode="numeric" placeholder="05999-999" /></FieldLabel>
        <FieldLabel label="Peso até (kg)" hint="Peso total do pedido, até este valor. Exemplo: 5."><Input name="maxWeightKg" required inputMode="decimal" placeholder="5" /></FieldLabel>
        <FieldLabel label="Valor (R$)" hint="0 = grátis nesta faixa, de propósito. Exemplo: 20,00."><Input name="price" required inputMode="decimal" placeholder="20,00" /></FieldLabel>
        <FieldLabel label="Prazo (dias úteis)" hint="Opcional. Exemplo: 1."><Input name="etaDays" type="number" min={0} placeholder="1" /></FieldLabel>
        <div className="sm:col-span-2 lg:col-span-5"><StepUpField stepUp={su} id="su-nova-faixa" /></div>
        <div className="sm:col-span-2 lg:col-span-5"><Button type="submit" variant="secondary">Adicionar faixa</Button></div>
      </form>
    </Section>

    <Section title="4. Testar frete" description="Mostra exatamente as opções que o checkout ofereceria. Digite o CEP de um cliente e escolha o item.">
      <div id="testar" />
      <ShippingTest action={testQuoteAction} offers={offers.map((o) => ({ id: o.id, label: `${o.product.name} — ${o.label}` }))} />
    </Section>
  </div>);
}
