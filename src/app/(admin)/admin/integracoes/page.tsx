import Link from "next/link";
import { requireCurrentUser } from "@/lib/auth";
import { getIntegrationStatus, getIntegrationsOverview } from "@/modules/marketplace/marketplace.service";
import { Section, Alert, btn, btnGhost, input, Badge, DataTable, THead, TH, TBody, TR, TD } from "@/components/admin/ui";
import { connectAction, disconnectAction, syncListingsAction, readOrdersAction } from "./actions";
import { PageHeader } from "@/components/admin/ui";
import { ImpactPanel } from "@/components/admin/impact-panel";

export const dynamic = "force-dynamic";

const ESTADO: Record<string, { label: string; tone: "ok" | "warn" | "error" }> = {
  connected: { label: "Conectado", tone: "ok" },
  not_configured: { label: "Não configurado (faltam credenciais do aplicativo)", tone: "warn" },
  not_connected: { label: "Configurado, mas a conta ainda não foi conectada", tone: "warn" },
  token_expired: { label: "Autorização expirada — reconecte a conta", tone: "error" },
  unauthorized: { label: "Sem permissão para ler esta conta", tone: "error" },
  rate_limited: { label: "Limite de requisições atingido — tente em instantes", tone: "warn" },
  timeout: { label: "O Mercado Livre não respondeu a tempo", tone: "warn" },
  unavailable: { label: "Mercado Livre indisponível no momento", tone: "warn" },
  invalid_response: { label: "Resposta inesperada do Mercado Livre", tone: "error" },
};

export default async function IntegrationsPage({ searchParams }: { searchParams: Promise<{ erro?: string; ok?: string; vazio?: string }> }) {
  const user = await requireCurrentUser();
  const { erro, ok, vazio } = await searchParams;
  const [status, outras] = await Promise.all([getIntegrationStatus(user), getIntegrationsOverview(user)]);
  const estado = ESTADO[status.state] ?? { label: status.state, tone: "warn" as const };
  const conectado = status.state === "connected";

  return (<div>
    <PageHeader title="Integrações" description="Situação das conexões externas. O Mercado Livre é usado apenas para leitura: nada é publicado, alterado ou pausado por aqui." />
    {erro && <Alert kind="error">{erro}</Alert>}
    {ok && <Alert kind="ok">{vazio ? "Nenhum pedido novo encontrado no período." : "Concluído."}</Alert>}

    <Section title="Mercado Livre">
      <Alert kind={estado.tone === "ok" ? "ok" : estado.tone === "error" ? "error" : "warn"}>{estado.label}</Alert>
      <div className="grid gap-2 text-sm md:grid-cols-2">
        <div>Conta: <b>{status.account ? `${status.account.nickname ?? status.account.id}${status.account.siteId ? ` (${status.account.siteId})` : ""}` : "—"}</b></div>
        <div>Última verificação: {status.lastCheckedAt ? status.lastCheckedAt.toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo" }) : "—"}</div>
        <div>Anúncios conhecidos: <b>{status.listingsKnown}</b>{status.listingsNeedingReview > 0 && <span className="ml-1 text-ad-warning">({status.listingsNeedingReview} sem produto vinculado)</span>}</div>
        <div>Pedidos importados: <b>{status.ordersImported}</b>{status.lastImportAt && <span className="opacity-60"> · última importação {status.lastImportAt.toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo" })}</span>}</div>
      </div>

      {status.state === "not_configured" ? (
        <p className="mt-4 text-sm">Cadastre <code>ML_CLIENT_ID</code> e <code>ML_CLIENT_SECRET</code> no servidor para habilitar a leitura. Enquanto isso, a importação por arquivo continua disponível em <Link href="/admin/importacao" className="ui-link">Importação</Link>.</p>
      ) : (<>
        <div className="mt-4 flex flex-wrap gap-2">
          {conectado && <>
            <form action={syncListingsAction}><button className={btnGhost}>Atualizar anúncios</button></form>
            <form action={readOrdersAction} className="flex items-end gap-2">
              <label className="text-xs">Ler pedidos desde<input type="date" name="since" className={input} /></label>
              <button className={btn}>Buscar pedidos</button></form>
            <form action={disconnectAction} className="grid basis-full gap-2"><ImpactPanel action="ml.disconnect" compact /><button className={`${btnGhost} justify-self-start`}>Desconectar</button></form>
          </>}
        </div>
        {!conectado && <form action={connectAction} className="mt-4 flex flex-wrap items-end gap-2">
          <div className="basis-full"><ImpactPanel action="ml.connect" compact /></div>
          <label className="text-xs">Access token<input name="accessToken" required className={input} autoComplete="off" /></label>
          <label className="text-xs">Refresh token<input name="refreshToken" className={input} autoComplete="off" /></label>
          <button className={btn}>Conectar conta</button>
          <span className="w-full text-xs opacity-60">Os tokens são guardados criptografados e nunca são exibidos novamente.</span>
        </form>}
      </>)}
      <p className="mt-3 text-xs opacity-60">Os pedidos lidos aqui entram como <b>prévia</b> em Importação: você confere e confirma antes de qualquer gravação. O estoque anunciado no Mercado Livre não altera o estoque físico.</p>
    </Section>

    {/* L3: tabela do painel (vira cartão no celular) e situação em selo */}
    <Section title="Outras integrações">
      <DataTable caption="Outras integrações">
        <THead><TH>Tipo</TH><TH>Serviço</TH><TH>Situação</TH><TH>Observação</TH></THead>
        <TBody>{outras.map((o) => (<TR key={o.provider}>
          <TD m="title" className="font-medium">{o.kind}</TD>
          <TD m="meta" className="font-mono text-xs">{o.provider}</TD>
          <TD m="badge"><Badge tone={o.configured ? "success" : "neutral"}>{o.configured ? "Configurada" : "Não configurada"}</Badge></TD>
          <TD label="Observação" m="wide" className="text-xs text-ad-muted">{o.note}</TD></TR>))}</TBody>
      </DataTable>
    </Section>
  </div>);
}
