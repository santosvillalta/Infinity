import type { ReactNode } from "react";
import Link from "next/link";
import { ImpactPanel } from "@/components/admin/impact-panel";
import { WeightChangeGuard } from "@/components/admin/weight-change-guard";
import { offerFreightText, hasOwnPackage } from "@/components/admin/offer-freight-text";
import { Button, DataTable, FieldLabel, Input, Section, TBody, TD, TH, THead, TR } from "@/components/admin/ui";

/**
 * Aba "Frete e medidas" — o ÚNICO lugar do peso (R-235, PESO_UM_LUGAR.md): resumo do que o frete usa em cada opção, peso e medidas de UMA peça (bloco A)
 * e pacote pronto de cada opção (bloco B, antes na aba Venda). A regra do frete é `offerPackage` (não muda); aqui só se lê e se edita.
 */
export type FreightProduct = {
  id: string; status: string; weightGrams: number | null; heightMm: number | null; widthMm: number | null; lengthMm: number | null; leadTimeDays: number | null;
  offers: { id: string; label: string; isActive: boolean; packQty: number; packageWeightGrams: number | null; packageHeightMm: number | null; packageWidthMm: number | null; packageLengthMm: number | null }[];
};

const num = (v: number | null | undefined, div: number) => (v == null ? "" : String(v / div).replace(".", ","));

export function ProductFreightSection({ p, canWrite, H, updateAction, packageAction }: {
  p: FreightProduct; canWrite: boolean; H: () => ReactNode;
  updateAction: (fd: FormData) => void | Promise<void>; packageAction: (fd: FormData) => void | Promise<void>;
}) {
  const unit = { weightGrams: p.weightGrams, heightMm: p.heightMm, widthMm: p.widthMm, lengthMm: p.lengthMm };
  const rows = p.offers.map((o) => ({ o, t: offerFreightText(o, unit) }));
  return (<>
    <Section title="O que o frete vai usar agora" description="Resumo de cada opção de venda. É o peso que entra na conta do frete do cliente. Para mudar, use os blocos A e B abaixo.">
      {p.offers.length === 0
        ? <p className="text-sm text-slate-600 dark:text-slate-400">Este produto ainda não tem opção de venda. Sem opção, o frete usa o peso e as medidas de 1 peça (bloco A).</p>
        : <DataTable caption="Peso que o frete usa em cada opção">
          <THead><TH>Opção de venda</TH><TH>Peso para o frete</TH><TH>De onde vem</TH></THead>
          <TBody>{rows.map(({ o, t }) => (<TR key={o.id}>
            <TD label="Opção">{o.label}{!o.isActive && <span className="ml-1.5 text-xs text-slate-500">(desativada)</span>}</TD>
            <TD label="Peso para o frete"><b className={t.grams === null || t.high ? "text-amber-800 dark:text-amber-300" : ""}>{t.weight}</b>{t.high && <span className="block text-xs text-amber-800 dark:text-amber-300">Peso alto (acima de 30 kg): confira o peso.</span>}</TD>
            <TD label="De onde vem"><span className="text-xs text-slate-600 dark:text-slate-400">{t.from}</span></TD></TR>))}</TBody>
        </DataTable>}
    </Section>

    <Section title="A. Uma peça" description="Peso e medidas de UMA peça já embalada. Se você não preencher o pacote da opção (bloco B), o frete soma: peso de 1 peça × unidades da opção. Peça com menos de 1 g: deixe o peso em branco e preencha o pacote.">
      <form action={updateAction} className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4"><H />
        {canWrite && p.status === "active" && <div className="sm:col-span-2 lg:col-span-4"><ImpactPanel action="product.edit_live" compact /></div>}
        <FieldLabel label="Peso de 1 peça (g)" hint="Em gramas, número inteiro. Ex.: 250 para 250 g (1 kg = 1000)"><Input name="weightG" inputMode="numeric" autoComplete="off" defaultValue={p.weightGrams ?? ""} disabled={!canWrite} /></FieldLabel>
        <FieldLabel label="Altura (cm)"><Input name="heightCm" inputMode="decimal" defaultValue={num(p.heightMm, 10)} disabled={!canWrite} /></FieldLabel>
        <FieldLabel label="Largura (cm)"><Input name="widthCm" inputMode="decimal" defaultValue={num(p.widthMm, 10)} disabled={!canWrite} /></FieldLabel>
        <FieldLabel label="Comprimento (cm)"><Input name="lengthCm" inputMode="decimal" defaultValue={num(p.lengthMm, 10)} disabled={!canWrite} /></FieldLabel>
        <FieldLabel label="Prazo para despachar (dias úteis)" hint="Vazio = prazo padrão da loja"><Input name="leadTimeDays" type="number" min={1} defaultValue={p.leadTimeDays ?? ""} disabled={!canWrite} /></FieldLabel>
        {canWrite && <WeightChangeGuard fieldName="weightG" currentGrams={p.weightGrams} subject="Peso de 1 peça" effects={p.offers.filter((o) => !hasOwnPackage(o)).map((o) => ({ label: o.label, packQty: o.packQty }))} />}
        {canWrite && <div className="flex items-end sm:col-span-2 lg:col-span-3"><Button type="submit">Salvar peça</Button></div>}
      </form>
    </Section>

    {p.offers.length > 0 && <Section title="B. Pacote pronto de cada opção (opcional)" description="Use quando a soma das peças não serve (peça muito leve, caixa maior que as peças). Informe a caixa inteira, como vai embalada (ex.: 1.000 pixels = 90 g). Em branco, o frete soma as peças (bloco A).">
      {canWrite && <div className="mb-3"><ImpactPanel action="offer.package" compact /></div>}
      <ul className="grid gap-3">{rows.map(({ o, t }) => (
        <li key={o.id} id={`opcao-${o.id}`} className="scroll-mt-20 rounded-lg border border-slate-200 p-3 dark:border-slate-800">
          <p className="text-sm font-medium">{o.label}{!o.isActive && <span className="ml-1.5 text-xs font-normal text-slate-500">(desativada)</span>}</p>
          <p className={`mt-0.5 text-xs ${t.grams !== null && !t.high ? "text-slate-600 dark:text-slate-400" : "text-amber-800 dark:text-amber-300"}`}>Frete usa: {t.weight} ({t.from}).{t.high && " Peso alto: confira o peso da peça ou preencha o pacote abaixo."}</p>
          {canWrite ? <form action={packageAction} className="mt-2 grid grid-cols-2 items-start gap-2 sm:grid-cols-5"><H /><input type="hidden" name="offerId" value={o.id} />
            <FieldLabel label="Peso da caixa (g)" hint={o.packageWeightGrams != null ? undefined : "Em gramas, inteiro"}><Input name="packageWeightGrams" inputMode="numeric" autoComplete="off" defaultValue={o.packageWeightGrams ?? ""} /></FieldLabel>
            <FieldLabel label="Altura (cm)"><Input name="packageHeightCm" inputMode="decimal" defaultValue={num(o.packageHeightMm, 10)} /></FieldLabel>
            <FieldLabel label="Largura (cm)"><Input name="packageWidthCm" inputMode="decimal" defaultValue={num(o.packageWidthMm, 10)} /></FieldLabel>
            <FieldLabel label="Comprimento (cm)"><Input name="packageLengthCm" inputMode="decimal" defaultValue={num(o.packageLengthMm, 10)} /></FieldLabel>
            {/* alinhado pelo topo com os campos: o espaço invisível tem a altura do rótulo, com ou sem a ajuda embaixo de um deles */}
            <div className="flex flex-col"><span aria-hidden className="invisible mb-1 select-none text-sm">.</span><Button type="submit" variant="secondary" aria-label={`Salvar o pacote de “${o.label}”`}>Salvar</Button></div>
            <WeightChangeGuard fieldName="packageWeightGrams" currentGrams={o.packageWeightGrams} subject={`Peso da caixa de “${o.label}”`} />
          </form> : o.packageWeightGrams != null && <p className="mt-1 text-xs">Pacote: {t.weight}, {num(o.packageHeightMm, 10)} × {num(o.packageWidthMm, 10)} × {num(o.packageLengthMm, 10)} cm</p>}
        </li>))}</ul>
    </Section>}
    <p className="text-xs text-slate-500">Para conferir o valor do frete com esses pesos, use <Link href="/admin/frete#testar" className="ui-link">Frete → Testar frete</Link>. A aba Venda mostra o peso de cada opção e leva para cá.</p>
  </>);
}
