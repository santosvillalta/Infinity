import Link from "next/link";
import { SuccessToast } from "@/components/admin/toast";
import { requireCurrentUser } from "@/lib/auth";
import { stepUpView } from "@/modules/auth/step-up";
import { getIntegrationStatus, getIntegrationsOverview, mlLegacyReadEnabled } from "@/modules/marketplace/marketplace.service";
import { Section, Alert, Field, btn, btnGhost, input, Badge, DataTable, THead, TH, TBody, TR, TD } from "@/components/admin/ui";
import { connectAction, disableAdsTrackingAction, disconnectAction, readNowAction, readOrdersAction, saleNoticesAction, saveAdsTrackingAction } from "./actions";
import { getAdsTrackingSettings } from "@/modules/conversion-measurement";
import { mlSaleNoticesOn } from "@/modules/marketplace/ml-sale-notices.service";
import { ownerNoticeEmail } from "@/modules/notifications/owner-notices";
import { PageHeader } from "@/components/admin/ui";
import { ImpactPanel } from "@/components/admin/impact-panel";
import { StepUpField } from "@/components/admin/step-up-field";
import { mercadoLivreNotificationStats } from "@/modules/marketplace/ml-notifications.service";

export const dynamic = "force-dynamic";

/** Situação da conexão (MERCADO_LIVRE_INTEGRACAO.md §6.2) — texto simples, sem detalhe técnico do provedor. */
const ESTADO: Record<string, { label: string; tone: "ok" | "warn" | "error" }> = {
  connected: { label: "Conectado", tone: "ok" },
  not_configured: { label: "Não configurado: falta a chave do aplicativo do Mercado Livre no servidor", tone: "warn" },
  not_connected: { label: "Não conectado", tone: "warn" },
  reconnect_required: { label: "Reconectar: a autorização venceu ou foi revogada no Mercado Livre", tone: "error" },
  wrong_account: { label: "Conta errada: a conta conectada não é a conta da loja definida no servidor", tone: "error" },
  token_expired: { label: "Autorização recusada pelo Mercado Livre — conecte de novo", tone: "error" },
  unauthorized: { label: "Sem permissão para ler esta conta", tone: "error" },
  rate_limited: { label: "Limite de consultas ao Mercado Livre — a loja tenta de novo em instantes", tone: "warn" },
  timeout: { label: "O Mercado Livre não respondeu a tempo na última leitura", tone: "warn" },
  unavailable: { label: "Mercado Livre fora do ar na última leitura", tone: "warn" },
  invalid_response: { label: "Resposta inesperada do Mercado Livre na última leitura", tone: "error" },
};

/** Resultado da volta do ML (`?ml=`): nunca traz token, code ou state — só o desfecho. */
const VOLTA: Record<string, { kind: "ok" | "warn" | "error"; text: string }> = {
  connected: { kind: "ok", text: "Conta do Mercado Livre conectada e conferida com a conta da loja." },
  connected_unverified: { kind: "warn", text: "Conta conectada. Falta travar a conta da loja no servidor (ML_EXPECTED_USER_ID) com o número mostrado abaixo — veja o guia." },
  wrong_account: { kind: "error", text: "Conta errada: você autorizou uma conta diferente da conta da loja. Nada foi guardado. Saia dessa conta no site do Mercado Livre e conecte de novo com a conta da loja." },
  wrong_site: { kind: "error", text: "Essa conta não é do Mercado Livre Brasil. Nada foi guardado." },
  test_account: { kind: "error", text: "Essa é uma conta de TESTE do Mercado Livre e não pode ser usada na loja. Nada foi guardado." },
  denied: { kind: "warn", text: "A autorização foi cancelada no site do Mercado Livre. Nada mudou." },
  invalid_state: { kind: "error", text: "Este retorno do Mercado Livre não vale (venceu, já foi usado ou é de outra sessão). Nada foi guardado. Clique em Conectar de novo." },
  failed: { kind: "error", text: "Não deu certo falar com o Mercado Livre agora. Nada foi guardado. Tente Conectar de novo em alguns minutos." },
  not_configured: { kind: "warn", text: "A chave do aplicativo do Mercado Livre ainda não está no servidor." },
  forbidden: { kind: "error", text: "Sua conta do painel não tem permissão para conectar integrações." },
  no_offline_access: { kind: "error", text: "O app do ML precisa da permissão offline_access (\"acesso offline\" / atualizar token) para a loja continuar conectada. Nada foi guardado. Marque essa permissão no app, no DevCenter do Mercado Livre, e clique em Conectar de novo." },
  different_account: { kind: "error", text: "Essa é uma conta do Mercado Livre DIFERENTE da que estava conectada. Nada foi guardado. Se for mesmo para trocar, clique em Desconectar primeiro e depois em Conectar." },
  disconnected: { kind: "ok", text: "Desconectado. Para cortar de vez, remova também o acesso do aplicativo no site do Mercado Livre (Minha conta › Segurança)." },
};

const quando = (d: Date | null) => (d ? d.toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo", dateStyle: "short", timeStyle: "short" }) : "—");

export default async function IntegrationsPage({ searchParams }: { searchParams: Promise<{ erro?: string; ok?: string; vazio?: string; ml?: string; lido?: string; avisos?: string; anuncios?: string }> }) {
  const user = await requireCurrentUser();
  const { erro, ok, vazio, ml, lido, avisos: avisosVenda, anuncios } = await searchParams;
  const [status, outras, avisos, vendaEmail, emailDono, ads] = await Promise.all([getIntegrationStatus(user), getIntegrationsOverview(user), mercadoLivreNotificationStats(user), mlSaleNoticesOn(), ownerNoticeEmail(), getAdsTrackingSettings(user)]);
  const estado = ESTADO[status.state] ?? { label: status.state, tone: "warn" as const };
  const volta = ml ? VOLTA[ml] : undefined;
  const ligado = status.state !== "not_configured" && status.state !== "not_connected" && status.state !== "reconnect_required";
  const podeLer = status.state !== "not_configured" && status.state !== "not_connected" && status.state !== "reconnect_required" && status.state !== "wrong_account";
  const su = stepUpView(user);

  return (<div>
    <PageHeader title="Integrações" description="Situação das conexões externas. O Mercado Livre é usado apenas para leitura: nada é publicado, alterado ou pausado por aqui." />
    {erro && <Alert kind="error">{erro}</Alert>}
    {volta && (volta.kind === "ok" ? <SuccessToast text={volta.text} /> : <Alert kind={volta.kind}>{volta.text}</Alert>)}
    {ok && !volta && <SuccessToast text={vazio ? "Nenhum pedido novo encontrado no período." : lido ? "Leitura do Mercado Livre feita. Veja os anúncios e as vendas." : avisosVenda ? "Aviso de venda por e-mail atualizado." : anuncios === "0" ? "Anúncios do Google: medição desligada." : anuncios ? "Anúncios do Google: configuração salva." : "Concluído."} />}

    <Section title="Mercado Livre">
      {status.fixture && <p className="mb-3 rounded-lg border border-ad-line-strong px-3 py-2 text-xs text-ad-muted">Modo de TESTE: conta e anúncios fictícios (nunca usado na loja no ar).</p>}
      <Alert kind={estado.tone === "ok" ? "ok" : estado.tone === "error" ? "error" : "warn"}>{estado.label}</Alert>

      <dl className="grid gap-x-6 gap-y-2 text-sm md:grid-cols-2">
        <div><dt className="inline text-ad-muted">Conta: </dt><dd className="inline font-medium">{status.account ? `${status.account.nickname ?? "—"}${status.account.siteId ? ` (${status.account.siteId})` : ""}` : "—"}</dd>
          {status.account && <div className="text-xs text-ad-muted">Número da conta no Mercado Livre: <span className="font-mono">{status.account.id}</span></div>}</div>
        <div><dt className="inline text-ad-muted">Conferido em: </dt><dd className="inline">{quando(status.lastCheckedAt)}</dd></div>
        {status.account && <div className="md:col-span-2">
          <dt className="inline text-ad-muted">Conta da loja travada no servidor: </dt>
          <dd className="inline">{!status.expectedDefined ? <Badge tone="warning">Ainda não — defina ML_EXPECTED_USER_ID</Badge>
            : status.expectedMatches ? <Badge tone="success">Sim, é esta conta</Badge> : <Badge tone="danger">Não confere com esta conta</Badge>}</dd>
        </div>}
        <div><dt className="inline text-ad-muted">Anúncios conhecidos: </dt><dd className="inline font-medium">{status.listingsKnown}</dd>
          {status.listingsNeedingReview > 0 && <span className="ml-1 text-ad-warning">({status.listingsNeedingReview} sem produto vinculado)</span>}</div>
        {status.account && <div className="md:col-span-2"><dt className="inline text-ad-muted">Avisos automáticos do ML: </dt><dd className="inline">{!avisos.enabled ? "desligados (a loja lê sozinha a cada 10 minutos)"
          : <>recebidos nas últimas 24 h: <b>{avisos.today}</b> · último: {quando(avisos.lastAt)} · atrasados: <b className={avisos.delayed > 0 ? "text-ad-warning" : undefined}>{avisos.delayed}</b></>}</dd></div>}
        <div><dt className="inline text-ad-muted">Pedidos importados: </dt><dd className="inline font-medium">{status.ordersImported}</dd>
          {status.lastImportAt && <span className="text-ad-muted"> · última importação {status.lastImportAt.toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo" })}</span>}</div>
      </dl>

      {status.state === "not_configured" ? (
        <p className="mt-4 text-sm">Falta criar o aplicativo no Mercado Livre e colar a chave no servidor (<code>ML_CLIENT_ID</code> e <code>ML_CLIENT_SECRET</code>, com o <code>infinity-segredo</code>). O passo a passo está no guia do dono. Enquanto isso, a importação por arquivo continua em <Link href="/admin/importacao" className="ui-link">Importação</Link>.</p>
      ) : (<div className="mt-4 grid gap-4">
        {!ligado && <form action={connectAction} id="ml-conectar" className="grid gap-3 rounded-lg border border-ad-line p-3">
          <p className="text-sm">{status.state === "reconnect_required" ? "Conecte de novo para a loja voltar a ler os anúncios e as vendas." : "Você vai para o site do Mercado Livre: entre na conta DA LOJA (como administrador) e clique em Permitir. Nenhuma senha ou chave passa por esta tela."}</p>
          <ImpactPanel action="ml.connect" compact />
          <StepUpField stepUp={su} id="su-ml-conectar" />
          <button className={`${btn} justify-self-start`}>{status.state === "reconnect_required" ? "Conectar de novo" : "Conectar com o Mercado Livre"}</button>
        </form>}
        {podeLer && <div className="grid gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <Link href="/admin/integracoes/mercado-livre/anuncios" className={btn}>Ver anúncios</Link>
            <Link href="/admin/integracoes/mercado-livre/vendas" className={btn}>Ver vendas do ML</Link>
            <form action={readNowAction}><button className={btnGhost}>Ler agora do Mercado Livre</button></form>
          </div>
          <p className="text-xs text-ad-muted">A loja também lê sozinha (vendas a cada 10 minutos, anúncios a cada 5) quando o serviço de leitura do Mercado Livre está ligado no servidor.</p>
          {mlLegacyReadEnabled() && <details className="rounded-lg border border-ad-line p-3 text-sm">
            <summary className="cursor-pointer font-medium">Reserva: trazer vendas para a tela Importar vendas do ML (prévia para confirmar)</summary>
            <form action={readOrdersAction} className="mt-3 flex flex-wrap items-end gap-2">
              <label className="text-xs">Ler pedidos desde<input type="date" name="since" className={input} /></label>
              <button className={btnGhost}>Buscar pedidos</button></form>
          </details>}
        </div>}
        {status.account && <form action={saleNoticesAction} id="ml-avisos-venda" className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-ad-line p-3 text-sm">
          <input type="hidden" name="on" value={vendaEmail ? "0" : "1"} />
          <span><b>E-mail a cada venda no Mercado Livre:</b> {vendaEmail ? "ligado" : "desligado"}{vendaEmail && !emailDono && <span className="text-ad-warning"> — falta o e-mail de avisos em <Link href="/admin/empresa" className="ui-link">Empresa</Link></span>}
            <span className="block text-xs text-ad-muted">Um e-mail por venda paga (carrinho junto), com os itens, o valor e o envio; no máximo alguns por hora. Do comprador, só o apelido.</span></span>
          <div className="basis-full"><ImpactPanel action="ml.sale_notices" compact /></div>
          <button className={btnGhost}>{vendaEmail ? "Desligar avisos de venda" : "Ligar avisos de venda"}</button>
        </form>}
        {ligado && <form action={disconnectAction} id="ml-desconectar" className="grid gap-2 rounded-lg border border-ad-line p-3">
          <ImpactPanel action="ml.disconnect" compact />
          <button className={`${btnGhost} justify-self-start`}>Desconectar</button>
        </form>}
      </div>)}

      <ul className="mt-4 grid gap-1 text-xs text-ad-muted">
        <li>Os pedidos lidos aqui entram como <b>prévia</b> em Importar vendas do ML: você confere e confirma antes de qualquer gravação. O dinheiro das vendas do Mercado Livre continua todo no Mercado Livre.</li>
        <li>Estoque único com o Mercado Livre (Etapa 2): <b>desligado</b> · Preço pelo painel (Etapa 3): <b>desligado</b>. A quantidade anunciada no Mercado Livre não altera o estoque da loja.</li>
      </ul>
    </Section>

    {/* R-220: medição das vendas dos anúncios do Google — desligada por padrão (docs/03-funcionalidades/MEDICAO_ANUNCIOS_GOOGLE.md) */}
    <Section title="Anúncios do Google (medir as vendas)">
      <Alert kind={ads.enabled ? "ok" : "warn"}>{ads.enabled
        ? "Ligada: a loja mostra a faixa de cookies e, para quem aceitar, avisa o Google de cada compra aprovada."
        : "Desligada: nada do Google é carregado e a faixa de cookies não aparece."}</Alert>
      <form action={saveAdsTrackingAction} id="medicao-google" className="grid gap-3 md:grid-cols-2">
        <Field label="Código de conversão (começa com AW-)" htmlFor="medicao-id" hint="Exemplo: AW-123456789. Fica no Google Ads, na ação de conversão, em “Etiqueta do Google”.">
          <input id="medicao-id" name="conversionId" defaultValue={ads.conversionId} className={input} autoComplete="off" spellCheck={false} placeholder="AW-123456789" />
        </Field>
        <Field label="Rótulo da conversão de compra" htmlFor="medicao-rotulo" hint="Letras e números, copiado do mesmo lugar (a parte depois da barra de AW-…/rótulo).">
          <input id="medicao-rotulo" name="purchaseLabel" defaultValue={ads.purchaseLabel} className={input} autoComplete="off" spellCheck={false} placeholder="AbCdEfGh123" />
        </Field>
        <div className="md:col-span-2"><ImpactPanel action="ads.google_tag" compact /></div>
        <div className="md:col-span-2"><StepUpField stepUp={su} id="su-medicao-google" /></div>
        <button className={`${btn} justify-self-start`}>Salvar (ligar ou trocar)</button>
      </form>
      {ads.enabled && <form action={disableAdsTrackingAction} id="medicao-desligar" className="mt-3 grid gap-2">
        <ImpactPanel action="ads.google_tag_off" compact />
        <p className="text-xs text-ad-muted">Desligar não pede o código do celular e tira o Google da loja na hora.</p>
        <button className={`${btnGhost} justify-self-start`}>Desligar a medição</button>
      </form>}
      <ul className="mt-3 grid gap-1 text-xs text-ad-muted">
        <li>Antes de ligar, cole na Política de privacidade (Painel › Políticas) a frase sobre cookies de anúncios (arquivo <b>privacidade-cookies-anuncios.txt</b>).</li>
        <li>Quem aceitar a faixa carrega o Google <b>só</b> nas páginas de vitrine, produto, categoria, busca, carrinho e do pedido (nunca no checkout, na conta ou em links de e-mail). A página é informada ao Google sem o que vem depois do “?” e sem o número do pedido.</li>
        <li>Vão ao Google na compra aprovada: o valor dos produtos (sem frete), a moeda e um código embaralhado do pedido. Nunca nome, e-mail, telefone, CPF nem endereço.</li>
        <li><b>No Google Ads, deixe DESLIGADAS</b> as “conversões otimizadas” e a “coleta de dados fornecidos pelo usuário” (passo a passo no guia). Se ligar, o Google pode ler dados que esta loja não enviaria.</li>
      </ul>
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
