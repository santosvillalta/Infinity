import { ImpactPanel } from "@/components/admin/impact-panel";
import { Alert, btn, DataTable, Section, StatCard, TBody, TD, TH, THead, TR } from "@/components/admin/ui";
import type { getSalesPreview } from "@/modules/imports/imports.service";
import { importProblemText } from "@config/labels";
import { applyAction } from "../actions";
import { LinkForm, type LinkableProduct } from "./link-form";

type Preview = Awaited<ReturnType<typeof getSalesPreview>>;
const sales = (n: number) => `${n} ${n === 1 ? "venda" : "vendas"}`;
const brDate = (d: string) => d.split("-").reverse().join("/");

/** Prévia do desenho aprovado em 27/12 (R-229): 4 números, ligar códigos, o que fica de fora e o botão de importar. */
export function SalesPreview({ importId, preview, products }: { importId: string; preview: Preview; products: LinkableProduct[] }) {
  const { counts, groups, invalid, excluded } = preview;
  const out = counts.excluded + counts.invalid;
  const by = (g: string) => excluded.filter((x) => x.group === g).length;
  const resumo = [[by("cancelada"), "canceladas ou devolvidas"], [by("mediacao"), "em mediação"], [by("pendente"), "ainda por entregar"], [by("conta"), "com a conta que não fecha"], [counts.invalid, "com linha inválida"]]
    .filter(([n]) => Number(n) > 0).map(([n, t]) => `${n} ${t}`).join(" · ");

  return (<div className="grid gap-4">
    <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
      <StatCard label="Prontas para entrar" value={sales(counts.ready)} tone={counts.ready ? "success" : undefined} />
      <StatCard label="Falta ligar o produto" value={sales(counts.needsLink)} tone={counts.needsLink ? "warning" : undefined} />
      <StatCard label="Ficam de fora" value={sales(out)} />
      <StatCard label="Já importadas" value={sales(counts.duplicated)} />
    </div>

    {preview.returnedInBooks.length > 0 && <Alert kind="warn">
      {sales(preview.returnedInBooks.length)} {preview.returnedInBooks.length === 1 ? "cancelada ou devolvida já está" : "canceladas ou devolvidas já estão"} no seu Financeiro: <span className="break-all font-mono text-xs">{preview.returnedInBooks.join(", ")}</span>. Nada foi apagado. Para tirar, desfaça a importação que trouxe a venda e envie um relatório que cubra o mesmo período.
    </Alert>}

    {groups.length > 0 && <Section title="1. Ligue os códigos aos produtos" anchorId="codigos" description="Você faz uma vez só. Nas próximas importações, o painel já reconhece.">
      <ImpactPanel action="import.link" />
      <ul className="divide-y divide-ad-line">{groups.map((g) => {
        const done = g.state === "resolved";
        const tail = / · (\d+ un|tamanho [^·]+)$/.exec(g.code)?.[0] ?? "";          // uma ligação por tamanho (r263 A-1)
        const form = <LinkForm importId={importId} code={g.code} products={products} productId={g.productId} offerId={g.offerId} strong={!done && g.reason !== "nao-combina"} />;
        return (<li key={g.code} className="grid gap-3 py-4 md:grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)] md:items-center">
          <div className="min-w-0 text-sm">
            <p className="break-words font-semibold">{g.reason === "sem-codigo" ? `Sem código no anúncio${tail}` : g.reason === "nao-combina" ? `${g.sku}${tail}` : g.code}
              {g.reason === "nao-combina" && <span className="text-ad-warning"> · código não combina</span>}</p>
            <p className="break-words text-ad-muted">{g.reason === "nao-combina" ? `O anúncio diz ${g.title}` : g.title || "Sem título no arquivo"} · {sales(g.orders)}</p>
            {g.titles.length > 1 && <details><summary className="inline-flex min-h-11 cursor-pointer items-center underline">ver os {g.titles.length} títulos</summary>
              <ul className="list-disc pl-5 text-ad-muted">{g.titles.map((x) => <li key={x} className="break-words">{x}</li>)}</ul></details>}
            {tail && <p className="text-ad-muted">Esta ligação vale só para este tamanho.</p>}
            {g.sizeWarning && <p className="text-ad-warning">{g.sizeWarning}</p>}
            {g.warning && <p className="text-ad-warning">{g.warning}</p>}
            {g.state === "needs-offer" && <p className="text-ad-warning">Falta dizer a opção de venda (tamanho do pacote).</p>}
            {g.state === "pending" && <p className="text-ad-warning">Aguardando a sua confirmação.</p>}
          </div>
          {done ? <div className="grid gap-2 text-sm">
            <p className="text-ad-success">✓ {g.productName}{g.offerLabel ? `, ${g.offerLabel}` : ""}{g.packQty > 1 ? ` (${g.packQty.toLocaleString("pt-BR")} unidades)` : ""}</p>
            <details><summary className="inline-flex min-h-11 cursor-pointer items-center underline">Trocar</summary><div className="pt-2">{form}</div></details>
          </div> : form}
        </li>);
      })}</ul>
    </Section>}

    {out > 0 && <Section title="O que fica de fora" description={resumo}>
      <details><summary className="inline-flex min-h-11 cursor-pointer items-center underline">Ver as {sales(out)}</summary>
        <DataTable caption="Vendas que ficam de fora">
          <THead><TH>Venda</TH><TH>Data</TH><TH>Motivo</TH><TH>Anúncio</TH></THead>
          <TBody>
            {excluded.map((x) => <TR key={x.sale}><TD m="title" className="font-mono text-xs">{x.sale}</TD><TD m="meta" className="text-xs">{brDate(x.date)}</TD><TD label="Motivo" m="wide">{x.reason}</TD><TD label="Anúncio" m="wide" className="text-xs">{x.title}</TD></TR>)}
            {invalid.map((r) => <TR key={`linha-${r.rowNumber}`}><TD m="title" className="tabular-nums">Linha {r.rowNumber}</TD><TD m="meta">—</TD><TD label="Motivo" m="wide">{importProblemText(r.problem)}</TD><TD label="Anúncio" m="wide" className="text-xs">{r.suggestion}</TD></TR>)}
          </TBody>
        </DataTable>
      </details>
    </Section>}

    <Section title="Confirmar importação">
      <form action={applyAction} className="grid gap-3">
        <input type="hidden" name="importId" value={importId} /><input type="hidden" name="seen" value={preview.fingerprint} />
        {counts.oldCostItems > 0 && <fieldset className="grid gap-2">
          <legend className="mb-1 text-sm font-semibold">Custo das vendas antigas</legend>
          <p className="text-sm text-ad-muted">{counts.oldCostItems} {counts.oldCostItems === 1 ? "item foi vendido" : "itens foram vendidos"} antes de você cadastrar o custo.</p>
          {[["hoje", "Usar o custo de hoje", "O lucro aparece com a marca \"estimado\"."], ["nenhum", "Deixar sem custo", "O lucro dessas vendas fica como \"desconhecido\"."]].map(([v, t, d]) =>
            <label key={v} className="flex min-h-11 cursor-pointer items-start gap-3 rounded-lg border border-ad-line-strong p-3 text-sm has-[:checked]:border-ad-ink">
              <input type="radio" name="custoAntigo" value={v} defaultChecked={v === "hoje"} className="mt-1 h-4 w-4" />
              <span>{t}<span className="block text-ad-muted">{d}</span></span></label>)}
        </fieldset>}
        {preview.noCostProducts.length > 0 && <Alert kind="warn">Sem custo cadastrado: {preview.noCostProducts.join(", ")}. O lucro dessas vendas fica como &quot;desconhecido&quot; até você cadastrar o custo em Custos (antes de importar).</Alert>}
        {counts.needsLink > 0 && <Alert kind="warn">{sales(counts.needsLink)} {counts.needsLink === 1 ? "fica" : "ficam"} de fora enquanto o código não for ligado. Ligue antes de importar, ou envie o mesmo arquivo depois: o que já entrou não duplica.</Alert>}
        <ImpactPanel action="import.apply" />
        <button className={`${btn} min-h-11 w-full justify-self-start md:w-auto`} disabled={counts.ready === 0}>Importar {sales(counts.ready)}</button>
      </form>
      <p className="mt-2 text-xs text-ad-muted">Não mexe no estoque nem no Mercado Livre. Dá para desfazer.</p>
    </Section>
  </div>);
}
