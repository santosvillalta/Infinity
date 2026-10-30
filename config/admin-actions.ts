/**
 * AÇÕES ADMINISTRATIVAS SEGURAS (Etapa 26A.5) — catálogo ÚNICO do que cada ação sensível faz. A tela mostra isto ANTES
 * da confirmação (componente `ImpactPanel`); o SERVIDOR continua decidindo (permissão, validação, lock, versão,
 * auditoria). Texto aqui é explicação — nunca autorização.
 *
 * Classes: segura e reversível · segura mas irreversível · sensível · financeira · estrutural.
 * Reversibilidade (docs/05-seguranca/REVERSIBILITY_POLICY.md): reversível · reversível até um evento · irreversível · compensável.
 * Regra: ação irreversível NUNCA ganha botão "desfazer"; o texto diz qual é o caminho (duplicar, compensar, devolução…).
 *
 * Reautenticação (B1 — R-02, docs/05-seguranca/R-02_2FA_PAINEL.md §2.1 e §11): `stepUp: true` = ação crítica (estorno, preço —
 * promoção, preço por item, faixas —, orçamento enviado e convertido, frete, retirada, Empresa/WhatsApp, política, liberar códigos,
 * usuários e papéis, a própria segurança). A server action chama `requireStepUp(u, entrada, "<chave>")` (permissão primeiro; código
 * do aplicativo de novo, vale 5 min — em `access.*`, toda vez) e cada formulário mostra o campo `<StepUpField>`; quem tem permissão
 * de alguma dessas chaves precisa do 2FA ativo (P-1). `config/__tests__/admin-step-up.test.ts` trava tudo isso.
 *
 * Painel de impacto em TODA ação sensível (pedido do dono, 11/10/2026 — docs/03-funcionalidades/PAINEL_IMPACTO_ACOES.md):
 * cada texto foi escrito a partir do SERVIÇO que a ação chama (citado no comentário do grupo). Variante por situação = chave
 * própria (ex.: `after_sales.decide.approved`). Toda server action do painel está classificada em `admin-action-impact.ts`.
 */
import type { Permission } from "./roles";
import { supportConfig } from "./support";

const STAFF_LIMITS = supportConfig.staffConversation.limits;

/** `record`/`none` (painel de impacto, 11/10): só CONSULTA ou REGISTRO — nada muda para cliente, operação ou dinheiro por este botão;
 *  sem o destaque vermelho de "irreversível" (que fica para o que de fato não volta). */
export type ActionClass = "safe_reversible" | "safe_irreversible" | "record" | "sensitive" | "financial" | "structural";
export type Reversibility = "reversible" | "reversible_until" | "irreversible" | "compensable" | "none";

export const ACTION_CLASS_LABEL: Record<ActionClass, { label: string; tone: "neutral" | "info" | "warning" | "danger" }> = {
  safe_reversible: { label: "Segura e reversível", tone: "neutral" }, safe_irreversible: { label: "Segura, mas irreversível", tone: "info" },
  record: { label: "Só consulta ou registro", tone: "neutral" },
  sensitive: { label: "Sensível", tone: "warning" }, financial: { label: "Financeira", tone: "danger" }, structural: { label: "Estrutural", tone: "warning" },
};
export const REVERSIBILITY_LABEL: Record<Reversibility, string> = {
  reversible: "Reversível", reversible_until: "Reversível até um evento", irreversible: "Irreversível", compensable: "Compensável (corrige com outro lançamento)",
  none: "Nada a desfazer",
};

export type AdminActionDef = {
  label: string; cls: ActionClass; reversibility: Reversibility;
  /** como desfazer / o que fazer se errar (sempre verdadeiro — nunca "desfazer" falso) */
  undo: string;
  customer: string; operation: string; money: string;
  /** permissão que o SERVIÇO exige (todas, quando forem mais de uma); "self" = qualquer pessoa logada, sobre a própria conta */
  permission: Permission | "self" | readonly Permission[]; risk?: string;
  /** B1 (R-02): ação crítica — pede o código do aplicativo de novo (reautenticação); `access.*` pede toda vez (revisão do #69, P-3) */
  stepUp?: true;
  /** revisão do #69 (P-9): chave financeira, de acesso, da loja ou de cliente SEM `stepUp` diz por quê (o teste estático exige) */
  stepUpExempt?: string;
};

/** M3 da revisão do #59: o resumo do "Cancelar o pedido (ainda não pago)" — o mesmo que o painel diz (A2): só PEDE, sem garantia (K2). */
export const CANCEL_UNPAID_SUMMARY = "Pede ao Mercado Pago o fim do link e o cancelamento das cobranças pendentes (sem garantia) e libera a reserva de estoque.";

export const ADMIN_ACTIONS = {
  // ------------------------------------------------------------------ promoções (promotions.service, calendar)
  "promotion.draft": { label: "Salvar rascunho de promoção", cls: "safe_reversible", reversibility: "reversible", undo: "Edite ou descarte o rascunho quando quiser.",
    customer: "Nada muda para o cliente: rascunho não vale na loja.", operation: "Nenhuma.", money: "Nenhum.", permission: "products.write" },
  "promotion.publish": { stepUp: true, label: "Publicar promoção", cls: "financial", reversibility: "reversible_until", undo: "Pause ou encerre a qualquer momento — mas pedidos feitos durante a promoção mantêm o preço pago (isso não volta).",
    customer: "O preço promocional passa a valer na loja no início da promoção.", operation: "Nenhuma mudança de estoque; o volume de pedidos pode subir.", money: "Receita por unidade menor nos produtos afetados.", permission: "products.write",
    risk: "Confira a prévia: margem, conflito com outras promoções e faixa por quantidade." },
  "promotion.update_live": { stepUp: true, label: "Alterar promoção publicada", cls: "financial", reversibility: "reversible_until", undo: "Volte a alterar (com nova prévia). Pedidos já feitos mantêm o preço pago.",
    customer: "O preço promocional muda na loja imediatamente (ou no início, se agendada).", operation: "Nenhuma.", money: "Receita por unidade muda nos produtos afetados.", permission: "products.write" },
  "promotion.pause": { stepUpExempt: "Volta o preço SEM desconto: não barateia nada (reativar pede o código).", label: "Pausar promoção", cls: "sensitive", reversibility: "reversible", undo: "Reative com uma nova prévia de impacto.",
    customer: "Volta o preço sem promoção imediatamente.", operation: "Nenhuma.", money: "Receita por unidade volta ao normal.", permission: "products.write" },
  "promotion.resume": { stepUp: true, label: "Reativar promoção", cls: "financial", reversibility: "reversible", undo: "Pause de novo quando quiser.",
    customer: "O preço promocional volta a valer imediatamente.", operation: "Nenhuma.", money: "Receita por unidade menor nos produtos afetados.", permission: "products.write" },
  // encerrar: irreversível no REGISTRO (o período e o desempenho medido ficam fechados, sem "reabrir" que misture
  // janelas); o efeito comercial se refaz duplicando — é uma escolha para manter as métricas limpas, não um efeito externo.
  "promotion.end": { stepUpExempt: "Volta o preço SEM desconto: não barateia nada; encerrada não reabre.", label: "Encerrar promoção agora", cls: "sensitive", reversibility: "irreversible", undo: "Não há como reabrir uma promoção encerrada: use “Duplicar” para criar outra igual.",
    customer: "Volta o preço sem promoção imediatamente.", operation: "Nenhuma.", money: "Receita por unidade volta ao normal.", permission: "products.write" },
  "promotion.unschedule": { label: "Cancelar agendamento", cls: "safe_reversible", reversibility: "reversible", undo: "Ela volta a ser rascunho — publique de novo quando quiser.",
    customer: "Nada muda (ainda não tinha começado).", operation: "Nenhuma.", money: "Nenhum.", permission: "products.write" },
  "promotion.discard": { label: "Descartar rascunho", cls: "safe_irreversible", reversibility: "irreversible", undo: "O rascunho é apagado (nunca valeu para o cliente). Para ter de novo, crie outro.",
    customer: "Nada (rascunho nunca valeu).", operation: "Nenhuma.", money: "Nenhum.", permission: "products.write" },
  "calendar.event": { label: "Adicionar data ao calendário", cls: "safe_reversible", reversibility: "reversible", undo: "Remova a data do calendário (fica no histórico).",
    customer: "Nada — o calendário só lembra.", operation: "Nenhuma.", money: "Nenhum.", permission: "products.write" },
  // ------------------------------------------------------------------ preços e catálogo (pricing.service, products.service, categories, brands)
  "price.set": { stepUp: true, label: "Alterar preço", cls: "financial", reversibility: "reversible_until", undo: "Altere de novo (o histórico de preço guarda o anterior). Pedidos já feitos mantêm o preço pago.",
    customer: "O novo preço vale na loja imediatamente — e salvar reativa o preço desta opção se ele estava inativo.", operation: "Nenhuma.", money: "Muda a receita e a margem por unidade.", permission: "products.write" },
  "price.advanced": { stepUp: true, label: "Preço promocional, atacado e preço ativo", cls: "financial", reversibility: "reversible_until", undo: "Altere de novo; pedidos já feitos mantêm o preço pago.",
    customer: "O preço promocional vale no período informado; o de atacado, a partir da quantidade mínima. Preço inativo tira esta opção de venda da loja.", operation: "Nenhuma.",
    money: "Muda a receita por unidade nas vendas do período e nas de atacado.", permission: "products.write" },
  "price.tiers": { stepUp: true, label: "Faixas de preço por quantidade", cls: "financial", reversibility: "reversible_until", undo: "Altere as faixas; pedidos já feitos mantêm o preço pago.",
    customer: "Preço por unidade menor a partir de cada quantidade, na hora.", operation: "Nenhuma.", money: "Receita por unidade menor nas compras maiores.", permission: "products.write" },
  "product.publish": { label: "Publicar produto", cls: "sensitive", reversibility: "reversible", undo: "Tire da loja a qualquer momento.",
    customer: "O produto passa a aparecer e pode ser comprado.", operation: "Pode gerar pedidos e reservar estoque.", money: "Nenhum direto.", permission: "products.write" },
  "product.unpublish": { label: "Tirar produto da loja", cls: "sensitive", reversibility: "reversible", undo: "Publique de novo quando quiser.",
    customer: "O produto some da loja e da busca; carrinhos com ele avisam que não está disponível.", operation: "Pedidos já feitos seguem normalmente.", money: "Nenhum direto.", permission: "products.write" },
  "product.archive": { label: "Arquivar produto", cls: "sensitive", reversibility: "reversible", undo: "Publique de novo, se o cadastro ainda estiver completo.",
    customer: "O produto some da loja e da busca.", operation: "Sai de linha, mantido pelo histórico; pedidos já feitos seguem normalmente.", money: "Nenhum direto.", permission: "products.write" },
  "product.edit_live": { label: "Salvar produto publicado", cls: "sensitive", reversibility: "reversible", undo: "Salve de novo com o valor anterior.",
    customer: "Nome, descrição, prazo e medidas mudam na loja na hora; peso e medidas mudam o frete calculado dos próximos pedidos.", operation: "Pedidos já feitos guardam nome, SKU e preço da venda.",
    money: "Nenhum direto.", permission: "products.write" },
  // 2ª revisão do #69 (N-3): a promoção por categoria vale NA HORA para o produto — mudar a categoria muda o preço dele. 3ª revisão
  // (R3-4): em qualquer situação do produto (tirar da loja → mudar → publicar não contorna mais)
  "product.category": { stepUp: true, label: "Mudar a categoria de um produto", cls: "sensitive", reversibility: "reversible", undo: "Volte à categoria anterior (pede o código de novo).",
    customer: "O produto muda de lugar na navegação e passa a seguir as promoções da categoria nova (na hora, se estiver publicado; ao publicar, se não estiver).", operation: "Nenhuma.",
    money: "A promoção da categoria nova (se houver) passa a valer no preço deste produto.", permission: "products.write" },
  "offer.add": { label: "Nova opção de venda", cls: "safe_reversible", reversibility: "reversible", undo: "Desative a opção.",
    customer: "Nada até ela ter preço na loja.", operation: "Nenhuma.", money: "Nenhum até ter preço.", permission: "products.write" },
  "offer.toggle": { label: "Desativar ou reativar opção de venda", cls: "sensitive", reversibility: "reversible", undo: "Reative (ou desative) de novo.",
    customer: "Desativada, a opção some da loja e carrinhos com ela avisam que não está disponível.", operation: "Pedidos já feitos seguem normalmente.", money: "Nenhum direto.", permission: "products.write" },
  "bundle.change": { stepUp: true, label: "Alterar composição do kit", cls: "sensitive", reversibility: "reversible", undo: "Volte a composição anterior.",
    customer: "A disponibilidade do kit passa a seguir as peças novas.", operation: "As próximas vendas do kit reservam e baixam as peças novas; pedidos já feitos não mudam.",
    money: "O custo do kit muda nos próximos pedidos.", permission: "products.write" },
  "alias.change": { stepUpExempt: "Só muda a qual produto as próximas importações são atribuídas nos relatórios; não muda preço nem cobra.", label: "Identificador externo (SKU de canal)", cls: "sensitive", reversibility: "reversible", undo: "Troque ou remova o identificador.",
    customer: "Nada.", operation: "Muda a qual produto as próximas vendas importadas do Mercado Livre são atribuídas; importações já aplicadas não mudam.",
    money: "Os relatórios por produto das próximas importações seguem o vínculo novo.", permission: "products.write" },
  "category.change": { stepUp: true, label: "Alterar categoria", cls: "structural", reversibility: "reversible", undo: "Altere de novo.",
    customer: "Muda a navegação e os filtros da loja.", operation: "Nenhuma.", money: "Promoções por categoria passam a valer para os produtos da nova categoria.", permission: "products.write" },
  "category.delete": { label: "Excluir categoria", cls: "structural", reversibility: "irreversible", undo: "Não volta pelo painel: crie a categoria de novo. Só é aceito sem produtos e sem subcategorias.",
    customer: "A categoria some da navegação da loja.", operation: "Recusado se houver produtos ou subcategorias nela.", money: "Nenhum.", permission: "products.write" },
  "brand.change": { label: "Alterar marca", cls: "structural", reversibility: "reversible", undo: "Altere de novo.",
    customer: "O nome da marca muda nos produtos da loja.", operation: "Nenhuma.", money: "Nenhum.", permission: "products.write" },
  "brand.delete": { label: "Excluir marca", cls: "structural", reversibility: "irreversible", undo: "A marca é apagada de vez: crie de novo se precisar. Só é aceito sem produtos.",
    customer: "Nada (marca sem produtos).", operation: "Recusado se houver produtos da marca.", money: "Nenhum.", permission: "products.write" },
  // ------------------------------------------------------------------ estoque e custo (inventory.service, costs.service)
  "inventory.adjust": { label: "Ajustar estoque", cls: "sensitive", reversibility: "compensable", undo: "Movimento de estoque não se apaga: corrija com um novo ajuste (entrada/saída) com motivo.",
    customer: "Muda a disponibilidade na loja.", operation: "Altera o disponível para venda.", money: "Nenhum direto.", permission: "inventory.write" },
  "inventory.reverse": { label: "Estornar movimento de estoque", cls: "sensitive", reversibility: "compensable", undo: "Cria um movimento inverso que referencia o original; para corrigir de novo, outro movimento.",
    customer: "Muda a disponibilidade na loja.", operation: "O movimento errado não se apaga: o estorno fica ao lado dele no histórico.", money: "Nenhum direto.", permission: "inventory.write" },
  "cost.set": { stepUpExempt: "Custo é interno: não muda o que o cliente paga nem move dinheiro, só a margem calculada (auditado).", label: "Informar custo do produto", cls: "financial", reversibility: "compensable", undo: "Informe outro custo; o histórico guarda o anterior.",
    customer: "Nada.", operation: "Nenhuma.", money: "Novo custo a partir de agora: margem e lucro das PRÓXIMAS vendas usam este valor; as já feitas guardam o custo da data.", permission: "costs.write" },
  // ------------------------------------------------------------------ pedido (orders.service, payments.service, refunds.service)
  "order.prepare": { label: "Marcar em preparação", cls: "sensitive", reversibility: "irreversible",
    undo: "A situação não volta para “Pago” pelo painel. Nada foi enviado nem cobrado: o pedido só segue para a expedição.",
    customer: "Na página do pedido e em Minha conta, a situação vira “Em preparação”. Não há e-mail.",
    operation: "O pedido passa a pedir o registro da expedição. Recusado com exceção de pagamento sem estoque, estorno não concluído ou cobrança em disputa ou que deixou de passar na conferência. Pedido de cancelamento em andamento não barra este passo (só o envio).",
    money: "Nenhum: o estoque já foi baixado quando o pagamento entrou.", permission: "orders.status" },
  "order.shipment_save": { stepUpExempt: "Grava o custo real do envio (dado interno da equipe); não muda o que o cliente paga.", label: "Salvar expedição", cls: "sensitive", reversibility: "reversible", undo: "Salve de novo com os dados certos; o histórico guarda o anterior.",
    customer: "Com código de rastreio, vê a transportadora e o código no pedido (envio “Postado”); sem código, “etiqueta criada”. Sem e-mail.",
    operation: "Grava transportadora, serviço, rastreio e o custo real do envio; com rastreio automático escolhido, ele passa a se atualizar sozinho. Com código de rastreio, o sistema considera que a mercadoria saiu: estorno não devolve ao estoque e “Cancelar com estorno total” passa a ser recusado (o caminho vira devolução). Aceito com o pedido pago, em preparação ou enviado. Recusado com exceção de pagamento aberta e, antes do envio, também com cancelamento em andamento, estorno não concluído ou disputa (com o pedido já enviado, só corrige os dados do envio).",
    money: "O custo real do envio entra no lucro do pedido (dado só da equipe).", permission: "orders.status" },
  "order.ship": { label: "Marcar como enviado", cls: "sensitive", reversibility: "irreversible", undo: "Mercadoria enviada não se “desenvia”: o caminho é devolução (retorno → recebimento → inspeção).",
    customer: "Recebe o e-mail de pedido enviado; a situação vira “Enviado”.",
    operation: "Só com o pedido “Em preparação” e a expedição registrada. Recusado com cancelamento em andamento e com as barreiras de dinheiro. A partir daqui, cancelar não é mais possível — só devolução.",
    money: "Nenhum direto; estorno de pedido enviado não devolve a mercadoria ao estoque.", permission: "orders.status" },
  "order.deliver": { label: "Confirmar entrega (manual)", cls: "sensitive", reversibility: "irreversible", undo: "A confirmação fica no histórico em seu nome. Use só com a entrega confirmada (envio sem rastreio automático).",
    customer: "Recebe o e-mail de pedido entregue. A data de hoje passa a ser a data de entrega — é dela que o pós-venda conta os 7 dias de arrependimento.",
    operation: "O envio também fica “Entregue”, registrado como confirmação manual.", money: "Nenhum.", permission: "orders.status" },
  "tracking.refresh": { label: "Atualizar rastreio", cls: "sensitive", reversibility: "none",
    undo: "Não há o que desfazer: grava o que a transportadora informou (eventos repetidos são ignorados).",
    customer: "Vê os eventos novos do rastreio na conta; o envio (ou a devolução) avança de situação. Se a transportadora informar a entrega, essa passa a ser a data de entrega: conta os 7 dias de arrependimento e vale para o pedido de devolução pelo site.",
    operation: "Consulta a transportadora e grava os eventos novos; a devolução autorizada passa a “em retorno”. O pedido só vira “Entregue” por aqui se a entrega automática estiver ligada (hoje desligada).",
    money: "Nenhum.", permission: "orders.status" },
  // 26A (revisão): usado só para pedido NÃO PAGO (o pago usa refund.execute). Não há dinheiro envolvido, mas há efeitos
  // externos que não se desfazem (e-mail ao cliente, pedido de fim do link no Mercado Pago, reserva liberada) → o registro
  // não volta; o efeito se COMPENSA com um novo pedido. Painel de impacto (A2): o fim do link é PEDIDO, sem prova (K2).
  "cancellation.execute": { label: "Cancelar pedido não pago", cls: "sensitive", reversibility: "compensable", undo: "O pedido cancelado não volta (o cliente já foi avisado). Se foi engano, faça um novo pedido — o estoque liberado pode ser reservado de novo.",
    customer: "Recebe o e-mail de pedido cancelado. Se havia link de pagamento do Mercado Pago aberto, a Infinity pede o fim do link e o cancelamento das cobranças pendentes — sem garantia de que o link pare: se o cliente pagar depois, o dinheiro aparece neste pedido como pendência, preservado.",
    operation: "Libera a reserva de estoque (mercadoria não saiu). Recusado enquanto a cobrança ou o link estiverem com resultado não confirmado — use “Verificar” antes. Pelo pós-venda, a solicitação de cancelamento também é concluída.",
    money: "Nenhum por aqui: o pedido não foi pago pela loja (uma cobrança retida no Mercado Pago, se houver, não é devolvida por este botão).", permission: "orders.status" },
  "cancellation.refund": { stepUp: true, label: "Cancelar com estorno total", cls: "financial", reversibility: "irreversible", undo: "Estorno concluído NÃO se desfaz — não existe “desreembolsar”. Confira valor e pedido antes.",
    customer: "Recebe “reembolso iniciado” na hora; quando concluir, “reembolso concluído”. “Pedido estornado” e o e-mail da solicitação só se concluir na hora — se concluir depois, só “reembolso concluído”.",
    operation: "Reserva na hora todo o valor disponível. Quando o dinheiro volta por inteiro, o pedido fica “Estornado”, a venda volta ao estoque (a mercadoria não saiu) e a solicitação é concluída. Mercadoria saindo: recusado — o caminho é devolução.",
    money: "Saída de dinheiro pelo meio de pagamento. Resultado desconhecido deixa o valor reservado (nunca vira “falhou”); sem gateway = pendente manual; recusado = nada sai — o cliente já recebeu “reembolso iniciado”: avise pelo atendimento.", permission: "refunds.execute",
    risk: "Irreversível e financeiro. Pagamento do Checkout Pro: o estorno é feito só no painel do Mercado Pago." },
  "refund.execute": { stepUp: true, label: "Estornar pagamento", cls: "financial", reversibility: "irreversible", undo: "Estorno concluído NÃO se desfaz — não existe “desreembolsar”. Confira valor e pedido antes.",
    customer: "Recebe “reembolso iniciado” na hora; quando concluir, “reembolso concluído”. “Pedido estornado” só se concluir na hora (também no estorno parcial). O prazo no extrato depende do banco ou da operadora.",
    operation: "O valor fica reservado na hora (não pode ser estornado duas vezes). Estorno total concluído: pedido “Estornado” e, se a mercadoria não saiu, a venda volta ao estoque. Mercadoria já enviada não volta ao estoque — isso é pela devolução.",
    money: "Saída de dinheiro pelo meio de pagamento. Resultado desconhecido = reservado e verificado sem repetir; sem gateway = pendente manual; recusado = nada sai — o cliente já recebeu “reembolso iniciado”: avise pelo atendimento.", permission: "refunds.execute",
    risk: "Irreversível e financeiro. Pagamento do Checkout Pro não é estornado pela Infinity (só no painel do Mercado Pago)." },
  "refund.return": { stepUp: true, label: "Reembolsar devolução", cls: "financial", reversibility: "irreversible", undo: "Estorno concluído NÃO se desfaz. Confira o valor antes.",
    customer: "Recebe “reembolso iniciado” na hora e “reembolso concluído” quando o meio de pagamento confirmar.",
    operation: "Só depois do recebimento; o teto são os itens RECEBIDOS pelo valor pago e, na desistência em 7 dias, a parte do frete de ida (não lance esse frete de novo como ajuste). Reembolsar não repõe estoque (isso é a inspeção).",
    money: "Saída de dinheiro pelo meio de pagamento. Desconhecido = reservado; sem gateway = pendente manual; recusado = nada sai — o cliente já recebeu “reembolso iniciado”: avise pelo atendimento.", permission: "refunds.execute",
    risk: "Irreversível e financeiro. Pagamento do Checkout Pro: o estorno é feito só no painel do Mercado Pago." },
  "refund.confirm_manual": { stepUp: true, label: "Confirmar estorno manual", cls: "financial", reversibility: "irreversible", undo: "Não dá para “desconfirmar”. Use só com o comprovante da devolução em mãos.",
    customer: "Recebe “reembolso concluído”.",
    operation: "Confirma que alguém devolveu o dinheiro FORA do sistema. Mesmos efeitos do estorno concluído: pedido estornado se for total, venda de volta ao estoque se a mercadoria não saiu, solicitação concluída.",
    money: "Registra a saída de dinheiro (este botão não move dinheiro).", permission: "refunds.execute" },
  "refund.cancel_manual": { stepUpExempt: "Encerra um estorno manual pendente: nada sai; para devolver depois, um estorno novo pede o código.", label: "Cancelar estorno manual pendente", cls: "sensitive", reversibility: "compensable", undo: "O estorno pendente é encerrado; para devolver depois, faça um estorno novo.",
    customer: "Nenhum e-mail sai — mas ele já recebeu “reembolso iniciado”: avise pelo atendimento.", operation: "O estorno pendente deixa de existir.",
    money: "O valor volta a ficar disponível para estorno; nada saiu.", permission: "refunds.execute" },
  "refund.review_unknown": { stepUpExempt: "Só registra a análise e consulta o Mercado Pago; não estorna nem libera valor.", label: "Registrar análise de estorno desconhecido", cls: "record", reversibility: "none",
    undo: "Fica só na auditoria: o estorno continua desconhecido e o valor continua reservado — não faça outro estorno deste valor.",
    customer: "Nada.", operation: "Registra em seu nome o que foi conferido e consulta o Mercado Pago; a verificação automática continua.",
    money: "Este estorno não muda (o valor continua reservado). Estornos que o Mercado Pago listar nesse pagamento passam a contar no teto disponível.", permission: "refunds.execute" },
  "payment.verify": { stepUpExempt: "Só consulta o Mercado Pago; nunca cobra.", label: "Verificar cobrança no Mercado Pago", cls: "record", reversibility: "none",
    undo: "Só consulta. Se o Mercado Pago confirmar a cobrança, o sistema aplica pelo fluxo normal — inclusive o e-mail ao cliente.",
    customer: "Consultar não muda nada; uma cobrança confirmada segue o fluxo normal (e-mail de pagamento aprovado incluído).",
    operation: "Consulta o Mercado Pago (intervalo mínimo entre consultas). Sem resposta, ou ausência na busca, nada é concluído — a verificação automática continua.",
    money: "Nunca cobra. Uma cobrança confirmada aprovada leva o pedido a “pago” (com baixa de estoque); retida pela conferência, fica sem efeito.", permission: "orders.read" },
  "refund.verify": { stepUpExempt: "Só consulta o Mercado Pago; nunca estorna.", label: "Verificar estorno ou devolução no Mercado Pago", cls: "record", reversibility: "none",
    undo: "Só consulta. Se o Mercado Pago confirmar o estorno, o sistema aplica pelo fluxo normal: confirmado manda “reembolso concluído”; recusado não manda e-mail (avise pelo atendimento).",
    customer: "Consultar não muda nada. Estorno confirmado manda “reembolso concluído”; estorno recusado não manda e-mail — avise pelo atendimento.",
    operation: "Consulta o Mercado Pago. Estorno sem identificador do gateway nunca é casado por valor ou data: continua reservado.",
    money: "Nunca estorna. Estorno confirmado: pedido “Estornado” se for total e venda de volta ao estoque se a mercadoria não saiu; recusado: o valor volta a ficar disponível.", permission: "refunds.execute" },
  // conferência de 39be60e (N2): a pendência de pagamento (verifyExceptionAtGateway → applyPaymentStatus) não manda e-mail ao cliente
  "exception.verify": { stepUpExempt: "Só consulta o Mercado Pago; nunca estorna nem cobra.", label: "Verificar pendência no Mercado Pago", cls: "record", reversibility: "none",
    undo: "Só consulta. Se o Mercado Pago confirmar, a pendência é encerrada pelo fluxo normal — sem e-mail ao cliente: avise pelo atendimento.",
    customer: "Consultar não muda nada para ele, e encerrar a pendência não manda e-mail — avise pelo atendimento. Exceção: se havia estorno pedido pela loja nessa cobrança e ele se confirmar, o cliente recebe “reembolso concluído”.",
    operation: "Consulta a cobrança da pendência no Mercado Pago. Só encerra com o valor INTEGRAL devolvido ou com a cobrança cancelada, recusada ou contestada; estorno parcial, falta de resposta ou resposta ambígua não mudam nada.",
    money: "Nunca estorna nem cobra: só registra o que o Mercado Pago confirmou.", permission: "refunds.execute" },
  "exception.allocate_stock": { label: "Alocar estoque agora", cls: "sensitive", reversibility: "compensable", undo: "Estoque se corrige com movimento novo; o pedido não volta à pendência.",
    customer: "Recebe o e-mail de pagamento aprovado; o pedido segue para a preparação.",
    operation: "Aloca o estoque que faltava — só se TODO o faltante estiver disponível; senão nada muda. A pendência é encerrada e a expedição liberada.",
    money: "Nenhum (o dinheiro já tinha entrado).", permission: "orders.status" },
  "exception.acknowledge": { stepUpExempt: "Só registra a ciência na auditoria; a pendência e a trava da expedição continuam.", label: "Registrar ciência", cls: "record", reversibility: "none",
    undo: "Fica só na auditoria: a pendência continua aberta e a expedição continua barrada até o estoque ser alocado ou o valor ser devolvido.",
    customer: "Nada.", operation: "Registra em seu nome o que foi verificado ou combinado.", money: "Nada muda.", permission: "refunds.execute" },
  // ------------------------------------------------------------------ pós-venda (after-sales.service, returns.service)
  // A1: AFTER_SALES_TRANSITIONS — em análise → aprovar/recusar; aprovado → concluída; recusado e concluído → nada (sem volta)
  "after_sales.decide.under_review": { label: "Marcar solicitação em análise", cls: "safe_irreversible", reversibility: "irreversible",
    undo: "Não volta para “Recebida”; siga para aprovar ou recusar.", customer: "Recebe o e-mail com a nova situação.",
    operation: "Nada é executado. No cancelamento, a expedição continua retida.", money: "Nenhum.", permission: "orders.status" },
  "after_sales.decide.approved": { label: "Aprovar solicitação", cls: "sensitive", reversibility: "irreversible",
    undo: "Não volta para análise nem vira recusa — só “concluída”. Os efeitos (cancelar, devolver, estornar) continuam sendo ações separadas.",
    customer: "Recebe o e-mail de solicitação aprovada.",
    operation: "Nada é executado sozinho. Cancelamento: a expedição continua retida até executar. Devolução: libera “Autorizar devolução”.", money: "Nenhum direto.", permission: "orders.status" },
  "after_sales.decide.rejected": { label: "Não aprovar solicitação", cls: "sensitive", reversibility: "irreversible",
    undo: "Definitivo: a solicitação não volta. Se foi engano, o cliente abre outra.", customer: "Recebe o e-mail de solicitação não aprovada.",
    operation: "No cancelamento, a retenção da expedição acaba: o pedido pode ser enviado.", money: "Nenhum.", permission: "orders.status" },
  "after_sales.decide.completed": { label: "Marcar solicitação como concluída", cls: "safe_irreversible", reversibility: "irreversible",
    undo: "Definitivo: a solicitação não reabre (o cliente pode abrir outra).", customer: "Recebe o e-mail com a conclusão.",
    operation: "Encerra a solicitação. Nada é devolvido nem estornado por este botão.", money: "Nenhum.", permission: "orders.status" },
  "after_sales.decide.completed_cancel": { label: "Marcar cancelamento como concluído", cls: "sensitive", reversibility: "irreversible",
    undo: "Definitivo: a solicitação não reabre. Use só depois de executar o cancelamento.", customer: "Recebe o e-mail de solicitação “Concluída”.",
    operation: "Nada é cancelado nem estornado por este botão. No cancelamento, a retenção da expedição acaba: se o pedido seguir pago, ele pode ser preparado e enviado.",
    money: "Nenhum por este botão. Se o estorno já foi feito ou pedido (aqui ou no painel do Mercado Pago), ele segue o próprio caminho; se não, o dinheiro continua com a loja.", permission: "orders.status",
    risk: "Com estorno em andamento pedido aqui, não conclua: a solicitação fecha sozinha quando o estorno concluir, e concluir antes libera a expedição de um pedido que está sendo devolvido. Se o cliente ainda quer cancelar e nada foi executado, execute o cancelamento antes (“Cancelar o pedido” ou “Cancelar com estorno total”; pago pelo Checkout Pro: o estorno é no painel do Mercado Pago)." },
  "return.authorize": { label: "Autorizar devolução", cls: "sensitive", reversibility: "reversible_until", undo: "“Cancelar devolução” enquanto não houver envio reverso registrado nem recebimento.",
    customer: "Recebe o e-mail de devolução autorizada.", operation: "Cria a devolução com os itens e as quantidades escolhidos. Estoque e dinheiro não mudam.",
    money: "Nenhum.", permission: "orders.status" },
  "return.label": { stepUpExempt: "Etiqueta de uma devolução já aprovada: custo de frete limitado àquela devolução, nada a pagar pelo cliente (auditado).", label: "Gerar etiqueta de devolução", cls: "financial", reversibility: "irreversible",
    undo: "Etiqueta emitida não se cancela por aqui — só na transportadora (e, com ela emitida, a devolução também não se cancela por aqui).",
    customer: "Recebe o e-mail com a etiqueta.", operation: "A devolução ganha o envio reverso e o rastreio. Repetir não gera outra etiqueta.",
    money: "A etiqueta pode ser cobrada da loja pela transportadora.", permission: "orders.status" },
  "return.ship_manual": { label: "Registrar envio manual da devolução", cls: "sensitive", reversibility: "irreversible",
    undo: "Depois de registrado, o envio não se edita e a devolução não se cancela por esta tela: confira transportadora e código antes. O caminho segue pelo recebimento.",
    customer: "Vê o envio da devolução na conta (sem e-mail).", operation: "Com código, a devolução passa a “em retorno”.", money: "Nenhum.", permission: "orders.status" },
  "return.cancel": { label: "Cancelar devolução", cls: "sensitive", reversibility: "irreversible",
    undo: "Devolução cancelada não reabre, e a solicitação continua aprovada. Para uma nova devolução, marque a solicitação como concluída e peça ao cliente que abra outra (dentro do prazo).",
    customer: "Nenhum e-mail sai — a conta mostra “Devolução cancelada”: avise pelo atendimento.",
    operation: "A devolução é encerrada. Só aparece antes de registrar o envio reverso e antes do recebimento.", money: "Nenhum.", permission: "orders.status" },
  "return.receive": { label: "Registrar recebimento da devolução", cls: "sensitive", reversibility: "irreversible", undo: "O recebimento não volta atrás; diferenças ficam registradas como vieram.",
    customer: "Recebe o e-mail de devolução recebida.", operation: "Registra a quantidade real de cada item. NÃO repõe estoque nem reembolsa — segue para a inspeção.",
    money: "Nenhum; a partir daqui o reembolso da devolução fica disponível.", permission: "orders.status" },
  "return.inspect": { label: "Registrar inspeção", cls: "sensitive", reversibility: "compensable", undo: "Estoque se corrige com movimento novo; a decisão fica no histórico.",
    customer: "Quando todos os itens tiverem decisão, recebe o e-mail de devolução resolvida.",
    operation: "“Voltar ao estoque” soma ao estoque vendável na hora; “quarentena” separa para decidir depois; “avariado” fica fora da venda.",
    money: "Nenhum (o reembolso é ação separada).", permission: "orders.status" },
  "return.quarantine_release": { label: "Liberar da quarentena para venda", cls: "sensitive", reversibility: "compensable", undo: "Corrija com ajuste de estoque.",
    customer: "Nada.", operation: "Soma ao estoque vendável.", money: "Nenhum direto.", permission: ["orders.status", "inventory.write"] },
  "return.quarantine_discard": { label: "Descartar da quarentena", cls: "sensitive", reversibility: "compensable", undo: "Corrija com ajuste de estoque.",
    customer: "Nada.", operation: "Fica fora da venda, como perda.", money: "Nenhum direto.", permission: ["orders.status", "inventory.write"] },
  // ------------------------------------------------------------------ orçamentos (quotes.service, checkout.placeOrderFromQuote)
  "quote.edit": { stepUpExempt: "Orçamento EM ANÁLISE: o cliente ainda não viu os valores. Enviado, a mesma edição pede o código (quote.edit_sent).", label: "Itens e condições do orçamento", cls: "sensitive", reversibility: "reversible", undo: "Altere de novo, enquanto não for aceito nem convertido.",
    customer: "Em análise: nada muda para ele. Enviado: vê os valores novos na hora (o frete pode mudar, mas não pode mais ficar em branco).",
    operation: "Nenhuma.", money: "Define o preço que vale se o orçamento virar pedido.", permission: "quotes.write" },
  // 2ª revisão do #69 (N-3): orçamento JÁ ENVIADO — o cliente aprova o que estiver na tela; mudar o valor aí é mudar o preço da venda
  "quote.edit_sent": { stepUp: true, label: "Mudar itens ou condições de um orçamento enviado", cls: "sensitive", reversibility: "reversible", undo: "Altere de novo (pede o código) enquanto o cliente não aprovar.",
    customer: "Vê os valores novos na hora — e é com eles que aprova.", operation: "Nenhuma.",
    money: "Muda o preço que vale se o cliente aprovar e o orçamento virar pedido.", permission: "quotes.write" },
  "quote.edit_accepted": { label: "Condições do orçamento aceito", cls: "safe_reversible", reversibility: "reversible", undo: "Altere de novo.",
    customer: "Itens, desconto e frete aprovados pelo cliente ficam travados — para mudar, reabra (ele aprova de novo). Validade e nota interna ainda mudam.",
    operation: "Nenhuma.", money: "Nenhum: vale o que o cliente aprovou.", permission: "quotes.write" },
  "quote.start": { label: "Começar (ou voltar à) análise", cls: "safe_reversible", reversibility: "reversible", undo: "Siga para enviar, recusar ou expirar.",
    customer: "Vê a situação “em análise” no site; nenhum e-mail.", operation: "Nenhuma.", money: "Nenhum.", permission: "quotes.write" },
  "quote.send": { stepUp: true, label: "Enviar orçamento ao cliente", cls: "sensitive", reversibility: "irreversible",
    undo: "Não volta para análise: para mudar, edite (o cliente vê na hora) ou marque como recusado ou expirado.",
    customer: "Recebe o e-mail com o link do orçamento (sem valores) e pode aprovar pelo site, com o código de acesso, até a validade.",
    operation: "Exige itens com preço, frete definido e validade futura. Depois de enviado, o frete não pode mais ficar em branco; o valor ainda pode mudar até o cliente aprovar — e ele vê na hora.", money: "Nenhum até virar pedido.", permission: "quotes.write" },
  "quote.send_offline": { stepUp: true, label: "Enviar orçamento (consulta do site fechada)", cls: "sensitive", reversibility: "irreversible",
    undo: "Não volta para análise: para mudar, edite ou marque como recusado ou expirado.",
    customer: "Nenhum e-mail sai: a consulta de orçamentos do site está fechada — combine com o cliente diretamente.",
    operation: "Exige itens com preço, frete definido e validade futura. Depois de enviado, o frete não pode mais ficar em branco; o valor ainda pode mudar até o cliente aprovar.", money: "Nenhum até virar pedido.", permission: "quotes.write" },
  "quote.reject": { label: "Recusar orçamento", cls: "safe_reversible", reversibility: "reversible", undo: "Volte para análise; a recusa antiga fica no histórico.",
    customer: "Nenhum e-mail; vê a situação no site e não pode mais aprovar.", operation: "Itens e condições não podem mais ser alterados até voltar para análise.", money: "Nenhum.", permission: "quotes.write" },
  "quote.expire": { label: "Marcar orçamento como expirado", cls: "safe_reversible", reversibility: "reversible", undo: "Volte para análise.",
    customer: "Nenhum e-mail; não pode mais aprovar.", operation: "Nenhuma.", money: "Nenhum.", permission: "quotes.write" },
  "quote.reject_accepted": { label: "Recusar orçamento já aprovado pelo cliente", cls: "sensitive", reversibility: "compensable",
    undo: "Para voltar, reabra para análise — isso apaga a aprovação do cliente: envie de novo e ele aprova outra vez.",
    customer: "Nenhum e-mail; vê a situação no site e deixa de poder virar pedido.", operation: "Encerra a negociação. A aprovação do cliente fica no histórico, mas não vale mais.", money: "Nenhum.", permission: "quotes.write" },
  "quote.expire_accepted": { label: "Expirar orçamento já aprovado pelo cliente", cls: "sensitive", reversibility: "compensable",
    undo: "Para voltar, reabra para análise — isso apaga a aprovação do cliente: envie de novo e ele aprova outra vez.",
    customer: "Nenhum e-mail; o orçamento deixa de poder virar pedido.", operation: "A aprovação do cliente fica no histórico, mas não vale mais.", money: "Nenhum.", permission: "quotes.write" },
  "quote.reopen": { label: "Reabrir orçamento aceito", cls: "sensitive", reversibility: "compensable", undo: "Reenvie para o cliente aprovar outra vez.",
    customer: "Perde a aprovação que tinha dado.", operation: "Apaga a foto dos valores aprovados; para virar pedido, envie de novo e o cliente aprova outra vez.", money: "Nenhum.", permission: "quotes.write" },
  "quote.convert": { stepUp: true, label: "Converter orçamento em pedido", cls: "sensitive", reversibility: "compensable", undo: "Cancele o pedido; o orçamento não volta (converter de novo devolve o mesmo pedido).",
    customer: "Recebe o e-mail de pedido recebido e pode pagar pela página do pedido.",
    operation: "Cria o pedido “aguardando pagamento” com os valores aprovados e reserva o estoque (a reserva vence no prazo normal). O orçamento vira “convertido”, definitivo.",
    money: "Nenhum até o pagamento.", permission: "quotes.write" },
  "quote.whatsapp": { label: "Avisar pelo WhatsApp", cls: "record", reversibility: "none", undo: "O sistema não manda nada: a mensagem é enviada por você, no WhatsApp.",
    customer: "Abre o WhatsApp com a mensagem pronta para este cliente.", operation: "Nada no sistema.", money: "Nenhum.", permission: "quotes.write" },
  // ------------------------------------------------------------------ frete, empresa e políticas (shipping-admin, store-settings)
  "shipping.origin": { stepUp: true, label: "Origem e retirada", cls: "sensitive", reversibility: "reversible", undo: "Salve de novo.",
    customer: "Muda o frete calculado e a opção de retirada no checkout dos próximos pedidos.", operation: "Nenhuma.", money: "O frete cobrado muda nos próximos pedidos.", permission: "settings.write" },
  "shipping.table": { stepUp: true, label: "Faixas da tabela de frete", cls: "financial", reversibility: "reversible", undo: "Remova ou recrie a faixa.",
    customer: "O valor do frete pela tabela (reserva quando a cotação real falha) muda para essas faixas de CEP e peso.", operation: "Nenhuma.", money: "O frete cobrado muda.", permission: "settings.write" },
  "shipping.free_above": { stepUp: true, label: "Opções da tabela de frete (frete grátis)", cls: "financial", reversibility: "reversible", undo: "Apague o valor (sem frete grátis) ou salve de novo.",
    customer: "Pedidos a partir do valor informado saem com frete grátis; tabela desligada deixa de ser oferecida.", operation: "Nenhuma.", money: "A loja paga o frete grátis.", permission: "settings.write" },
  "store.company": { stepUp: true, label: "Dados da empresa", cls: "sensitive", reversibility: "reversible", undo: "Salve de novo; campo vazio volta a “pendente”.",
    customer: "Contato, WhatsApp e dados mostrados na loja mudam na hora — e o WhatsApp e o e-mail de contato vão no rodapé dos e-mails aos clientes (pedido, pagamento, lembrete de pagamento, orçamento, atendimento). Ficam FORA dos e-mails de estorno, reembolso e cancelamento e dos códigos de acesso e de segurança.", operation: "Nenhuma.", money: "Nenhum, mas o número de um e-mail de pagamento é o que o cliente procura: confira antes de salvar. Os e-mails de estorno, reembolso e cancelamento não levam contatos.", permission: "settings.write",
    risk: "O WhatsApp e o e-mail daqui vão no rodapé dos e-mails de pedido, pagamento, lembrete, orçamento e atendimento (não nos de estorno, reembolso e cancelamento): confira o número antes de salvar." },
  "store.policy": { stepUp: true, label: "Publicar política ou texto da loja", cls: "sensitive", reversibility: "reversible", undo: "Publique o texto anterior.",
    customer: "O texto vale na loja na hora — política é compromisso com o cliente (troca, privacidade, termos…); o “Sobre a empresa” é a apresentação da loja. Texto vazio deixa o campo pendente.", operation: "Nenhuma.", money: "Nenhum.", permission: "settings.write" },
  // aviso de venda/pedido de orçamento para a LOJA (docs/03-funcionalidades/AVISO_DE_VENDA.md)
  "store.owner_notices": { stepUp: true, label: "Avisos por e-mail para a loja", cls: "sensitive", reversibility: "reversible", undo: "Salve de novo; e-mail vazio para de enviar — mas só dá para esvaziar se o e-mail dos alertas de segurança estiver preenchido (este também é o destino de reserva dos alertas).",
    customer: "Nada muda para o cliente.", operation: "As próximas vendas pagas (e, se ligado, os pedidos de orçamento e manutenção do site) geram aviso para o e-mail informado — itens, total, frete e só a cidade do cliente.",
    money: "Nenhum.", permission: "settings.write", risk: "Confira o e-mail: os avisos de venda vão para ele." },
  // alertas de segurança por e-mail ao dono (docs/05-seguranca/ALERTAS_SEGURANCA_EMAIL.md)
  "store.security_alerts": { stepUp: true, label: "E-mail para alertas de segurança", cls: "sensitive", reversibility: "reversible", undo: "Salve de novo com o e-mail anterior. Vazio volta a usar o e-mail de avisos de venda, mas só dá para esvaziar se ele estiver preenchido.",
    customer: "Nada muda para o cliente.", operation: "Os alertas de login errado, login novo, estorno alto pedido pelo painel (o feito direto no Mercado Pago ainda não alerta), dinheiro em dúvida, papéis e usuários, 2FA e dados da empresa passam a ir para este e-mail (vazio: para o e-mail de avisos de venda; esvaziar o único destino é recusado). A troca do destino avisa também o e-mail que recebia antes.",
    money: "Nenhum.", permission: "settings.write", risk: "Confira o destino: quem recebe os alertas vê quem entrou, quando e de onde (mascarado). Se os dois e-mails ficarem vazios, nenhum alerta sai." },
  // ------------------------------------------------------------------ acesso (users.service)
  "access.user_create": { stepUp: true, label: "Criar usuário do painel", cls: "sensitive", reversibility: "reversible", undo: "Desative o usuário.",
    customer: "Nada.", operation: "A pessoa entra no painel com os papéis escolhidos, usando a senha provisória mostrada UMA vez, e troca a senha no primeiro acesso.",
    money: "Conforme os papéis (ex.: estorno só com permissão de estorno).", permission: "users.write" },
  "access.password_reset": { stepUp: true, label: "Gerar nova senha provisória", cls: "sensitive", reversibility: "irreversible", undo: "A senha antiga não volta; passe a nova à pessoa por um canal seguro.",
    customer: "Nada.", operation: "A senha anterior deixa de funcionar na hora; a nova provisória é mostrada uma vez.", money: "Nenhum.", permission: "users.write" },
  "access.roles": { stepUp: true, label: "Alterar papéis", cls: "sensitive", reversibility: "reversible", undo: "Troque de novo.",
    customer: "Nada.", operation: "Os papéis novos valem a partir da próxima página que a pessoa abrir. Recusado ao tirar o último administrador ou o seu próprio papel de administrador.",
    money: "Conforme os papéis.", permission: "users.write" },
  "access.deactivate": { stepUp: true, label: "Desativar usuário", cls: "sensitive", reversibility: "reversible", undo: "Reative quando quiser.",
    customer: "Nada.", operation: "O acesso é encerrado na hora. Recusado para você mesmo e para o último administrador.", money: "Nenhum.", permission: "users.write" },
  "access.reactivate": { stepUp: true, label: "Reativar usuário", cls: "sensitive", reversibility: "reversible", undo: "Desative de novo.",
    customer: "Nada.", operation: "A pessoa volta a entrar com os papéis que tinha.", money: "Nenhum.", permission: "users.write" },
  "access.own_password": { stepUpExempt: "Pede a senha ATUAL (é a própria reautenticação) e encerra todas as sessões da pessoa.", label: "Trocar a própria senha", cls: "sensitive", reversibility: "irreversible", undo: "A senha antiga não volta.",
    customer: "Nada.", operation: "Todas as suas sessões, inclusive esta, deixam de valer: você entra de novo com a senha nova.", money: "Nenhum.", permission: "self" },
  // ------------------------------------------------------------------ verificação em duas etapas (B1 — admin-mfa.service, admin-sessions.service)
  "access.mfa_enroll": { stepUpExempt: "É a própria ativação do 2º fator: confirma com um código do celular novo, numa ativação presa à sessão que a começou.", label: "Ativar a verificação em duas etapas", cls: "sensitive", reversibility: "reversible",
    undo: "Para usar outro celular, “Trocar de celular” (pede o código atual). Para tirar, só um administrador, em Usuários.",
    customer: "Nada.", operation: "Entrar no painel passa a pedir a senha e o código do aplicativo. As suas outras sessões abertas são encerradas. Os 10 códigos de recuperação aparecem uma única vez.",
    money: "Nenhum.", permission: "self" },
  "access.mfa_change": { stepUp: true, label: "Trocar de celular (novo QR code)", cls: "sensitive", reversibility: "reversible",
    undo: "Enquanto o celular novo não for confirmado, o antigo continua valendo; o QR novo vence em 15 minutos.",
    customer: "Nada.", operation: "Mostra um QR code novo. Ao confirmar com o código do celular novo, o antigo deixa de valer, os códigos de recuperação são trocados e as outras sessões são encerradas.",
    money: "Nenhum.", permission: "self" },
  "access.recovery_regenerate": { stepUp: true, label: "Gerar novos códigos de recuperação", cls: "sensitive", reversibility: "irreversible",
    undo: "Os códigos antigos não voltam: guarde os novos (aparecem uma única vez).",
    customer: "Nada.", operation: "Os 10 códigos antigos deixam de valer na hora; os 10 novos aparecem uma única vez.", money: "Nenhum.", permission: "self" },
  "access.session_revoke": { stepUpExempt: "Só encerra sessões da própria conta: reduz acesso, nunca concede.", label: "Encerrar sessão", cls: "sensitive", reversibility: "reversible", undo: "Entre de novo naquele aparelho (com senha e código).",
    customer: "Nada.", operation: "O aparelho escolhido sai do painel na próxima página que abrir. Só mexe nas sessões da sua própria conta.", money: "Nenhum.", permission: "self" },
  "access.mfa_reset": { stepUp: true, label: "Redefinir a verificação em duas etapas de outra pessoa", cls: "sensitive", reversibility: "irreversible",
    undo: "O 2FA antigo não volta: a pessoa ativa de novo no próximo acesso, com o celular dela. A redefinição não dá acesso a ninguém.",
    customer: "Nada.", operation: "Apaga o 2FA e os códigos de recuperação da pessoa e encerra as sessões dela. Fica registrado na auditoria; o aviso por e-mail chega com os alertas da loja. Para quando ela perder o celular e os códigos.",
    money: "Nenhum.", permission: "users.write", risk: "Confira a identidade da pessoa por outro canal antes (ligação ou pessoalmente)." },
  // B3 — plano de emergência (admin-sessions.service: revokeAllAdminSessions)
  "access.revoke_all_sessions": { stepUp: true, label: "Encerrar TODAS as sessões do painel", cls: "sensitive", reversibility: "reversible",
    undo: "Não há o que desfazer: todos entram de novo com senha e código do aplicativo (a 1ª entrada de cada um aparece como aparelho novo).",
    customer: "Nada (o site da loja continua no ar).", operation: "Todas as pessoas da equipe — inclusive você — saem do painel na próxima página que abrirem; logins no meio são recusados; os aparelhos conhecidos são neutralizados (o histórico fica). Fica na auditoria, com as contagens.",
    money: "Nenhum.", permission: "users.write", risk: "Use quando suspeitar de invasão. Depois siga o plano de emergência: trocar as senhas e revisar a auditoria." },
  "customer.unlock_codes": { stepUp: true, label: "Liberar códigos de um e-mail", cls: "sensitive", reversibility: "irreversible",
    undo: "Não há o que desfazer: as tentativas erradas e os códigos apagados não voltam, e o cliente só pede um código novo. Se foi o e-mail errado, nada foi liberado a ninguém (um código novo ainda chega só nesse e-mail).",
    customer: "Pode pedir e usar um código novo na hora, sem esperar as 24 h. Liberar “Confirmar cadastro” (ou todas) encerra o cadastro em andamento: ele refaz o cadastro ou usa “Esqueci minha senha”.",
    operation: "Apaga as tentativas erradas e os códigos já enviados desse e-mail. Fica registrado quem liberou.", money: "Nenhum.", permission: "customers.write",
    risk: "Só com pedido do próprio cliente e identidade conferida (ex.: WhatsApp com os dados do pedido)." },
  // ------------------------------------------------------------------ LGPD: registro dos pedidos do titular (privacy-requests.service; R-08_L4 §3)
  "privacy.request_create": { stepUp: true, label: "Registrar pedido de privacidade", cls: "record", reversibility: "none",
    undo: "O registro não se apaga (é a prova do atendimento). Registrou errado? Mude a situação para “Cancelado” e registre de novo.",
    customer: "Nada muda para o cliente: só anota o pedido, com o e-mail MASCARADO, e conta o prazo de 15 dias.",
    operation: "O pedido aparece na lista com o prazo. Para atender: os comandos de exportar e de anonimizar (no servidor), com o número LGPD-<n>.",
    money: "Nenhum.", permission: "privacy.manage", risk: "Responda só para o e-mail CADASTRADO (R-08 §5): quem escreveu de outro e-mail recebe um código no cadastrado antes." },
  "privacy.request_status": { stepUp: true, label: "Mudar a situação de um pedido de privacidade", cls: "record", reversibility: "irreversible",
    undo: "“Atendido”, “Recusado” e “Cancelado” não reabrem: um pedido novo é um registro novo.",
    customer: "Nada é enviado ao cliente por este botão: a resposta é do dono, pelo e-mail. Este botão não apaga nem exporta nenhum dado.",
    operation: "Muda a situação na lista (e sai da lista “em aberto” quando fecha). Exclusão só fica “Atendido” pelo comando de anonimizar no servidor; cópia ou acesso, só depois do arquivo gerado. Fica na auditoria quem mudou e quando.",
    money: "Nenhum.", permission: "privacy.manage" },
  // ------------------------------------------------------------------ atendimento (support.service, deliveries.service)
  "support.reply": { label: "Responder ao cliente", cls: "sensitive", reversibility: "irreversible", undo: "Resposta enviada não se apaga; corrija com outra resposta.",
    customer: "Vê a resposta na conta e recebe aviso por e-mail (se já abriu o aviso anterior). “Responder e resolver” também resolve o atendimento.",
    operation: "Não altera pedido, pagamento, devolução nem estoque.", money: "Nenhum.", permission: "support.reply" },
  "support.resolve": { label: "Marcar atendimento como resolvido", cls: "safe_reversible", reversibility: "reversible", undo: "Reabra quando quiser; o cliente também reabre respondendo.",
    customer: "Cliente recebe aviso de resolvido por e-mail.", operation: "A conversa sai da fila.", money: "Nenhum.", permission: "support.manage" },
  "support.status": { label: "Reabrir ou mudar a situação do atendimento", cls: "safe_reversible", reversibility: "reversible", undo: "Mude de novo.",
    customer: "Nenhum e-mail.", operation: "A conversa volta para a fila (ou fica aguardando a resposta indicada).", money: "Nenhum.", permission: "support.manage" },
  // "Falar com o cliente" (docs/03-funcionalidades/FALAR_COM_O_CLIENTE.md) — registrada no ACTION_IMPACT como atendimento/staffConversationAction
  "support.staff_message": { label: "Falar com o cliente", cls: "sensitive", reversibility: "irreversible",
    undo: "Mensagem enviada não se apaga nem se edita (fica na conversa). Se errar, escreva a correção na mesma conversa.",
    customer: "Recebe um aviso por e-mail SEM o texto e lê a mensagem pela conta ou pela página do pedido/orçamento — ou, na conversa de uma solicitação de pós-venda (cancelamento ou devolução), pela página do pedido —, com um código enviado ao e-mail.",
    operation: "Abre (ou reaproveita) a conversa desta tela no Atendimento, na aba “Iniciados pela loja”. Nada muda no pedido, no orçamento, na solicitação de pós-venda ou no estoque.",
    money: "Nenhum.", permission: "support.reply",
    // M-3 (revisão do PR #62): o volume tem teto e trilha — quem abre, quando e para qual destino (mascarado), nunca o texto
    risk: `Confira o e-mail do destino com o cliente antes da primeira mensagem e não escreva dado sensível antes disso. Limites contra uso indevido: ${STAFF_LIMITS.newPerUserDay} conversas novas por pessoa e ${STAFF_LIMITS.newGlobalDay} da loja em 24 h; ${STAFF_LIMITS.staffMessagesPerCaseDay} mensagens da equipe por conversa em 24 h — tudo fica na auditoria.` },
  "support.escalate": { label: "Elevar prioridade", cls: "safe_reversible", reversibility: "reversible", undo: "Remova a elevação (volta à prioridade calculada, nunca abaixo dela).",
    customer: "Nada — o cliente não vê prioridade.", operation: "A conversa sobe na fila.", money: "Nenhum.", permission: "support.reply" },
  "support.deescalate": { label: "Remover elevação de prioridade", cls: "safe_reversible", reversibility: "reversible", undo: "Eleve de novo, com motivo.",
    customer: "Nada — o cliente não vê prioridade.", operation: "Volta à prioridade calculada (nunca abaixo dela).", money: "Nenhum.", permission: "support.manage" },
  "support.resend_email": { label: "Reenviar aviso por e-mail", cls: "safe_irreversible", reversibility: "irreversible", undo: "E-mail enviado não volta; aviso já entregue é recusado (não duplica).",
    customer: "Recebe de novo o aviso que tinha falhado.", operation: "Fica registrado no histórico de avisos.", money: "Nenhum.", permission: "support.manage" },
  // ------------------------------------------------------------------ importação e integração (imports.service, marketplace.service)
  "import.apply": { stepUpExempt: "Registra vendas já pagas em outro canal: não cobra nem estorna aqui; só o Administrador, com prévia e desfazer próprios.", label: "Aplicar importação de vendas", cls: "financial", reversibility: "reversible_until", undo: "“Desfazer importação” remove de vez as vendas desta importação (sem verificação de dependência).",
    customer: "Nada.", operation: "Cria as vendas do Mercado Livre no sistema; pedido já importado é pulado; pedido com linha inválida é pulado inteiro. Nada de estoque, produto ou anúncio.",
    money: "Faturamento, custos, tarifas e lucro do período passam a incluir essas vendas.", permission: "integrations.write" },
  "import.rollback": { stepUpExempt: "Desfaz uma importação (volta ao estado anterior, auditado); não cobra nem estorna.", label: "Desfazer importação", cls: "financial", reversibility: "irreversible", undo: "Para voltar, gere a prévia e aplique de novo.",
    customer: "Nada.", operation: "Remove de vez as vendas criadas por esta importação — sem verificação de dependência.", money: "As vendas importadas saem dos relatórios.", permission: "integrations.write" },
  // planilha de produtos (catalog-import.service; docs/03-funcionalidades/IMPORTAR_PRODUTOS_PLANILHA.md): muda preço e custo em massa → código (D8)
  "catalog_import.apply": { stepUp: true, label: "Aplicar planilha de produtos", cls: "financial", reversibility: "reversible_until",
    undo: "“Desfazer esta planilha” volta preço, custo, estoque e dados do que não mudou depois; produto novo é arquivado.",
    customer: "Produto que está na loja passa a mostrar o novo preço e os novos dados na hora. Produto novo entra como rascunho e não aparece.",
    operation: "Cria produtos (rascunho) e opções de venda; o estoque muda só pela contagem informada, com histórico. Tudo de uma vez, ou nada.",
    money: "Muda o preço de venda e o custo (e a margem) dos produtos da planilha. Pedidos já feitos mantêm o preço pago.", permission: "products.write" },
  "catalog_import.rollback": { stepUp: true, label: "Desfazer planilha de produtos", cls: "financial", reversibility: "compensable",
    undo: "Para refazer, envie a planilha de novo (gera uma prévia nova).",
    customer: "Preços e dados voltam ao que eram antes da planilha; o que alguém mudou depois fica como está.",
    operation: "O estoque recebe o movimento inverso da contagem; produto novo é arquivado; opção criada é desativada.",
    money: "Preço e custo voltam aos anteriores (o custo ganha vigência nova; vendas feitas no meio mantêm o custo delas).", permission: "products.write" },
  "ml.connect": { label: "Conectar o Mercado Livre", cls: "sensitive", reversibility: "reversible", undo: "Desconecte quando quiser.",
    customer: "Nada.", operation: "A loja passa a ler anúncios e pedidos do Mercado Livre com esta conta (token guardado cifrado; só leitura — nada é escrito no canal).", money: "Nenhum.", permission: "integrations.write" },
  "ml.disconnect": { label: "Desconectar o Mercado Livre", cls: "sensitive", reversibility: "reversible", undo: "Conecte de novo com um token válido.",
    customer: "Nada.", operation: "A leitura de anúncios e pedidos para; nada já importado é apagado.", money: "Nenhum.", permission: "integrations.write" },
  // ------------------------------------------------------------------ busca da loja (search-aliases.service)
  "search.alias": { label: "Termo de busca da loja", cls: "safe_reversible", reversibility: "reversible", undo: "Desative o termo; o histórico fica e a busca volta a funcionar como antes.",
    customer: "A busca da loja passa a entender o termo (ou deixa de entender, ao desativar).", operation: "Nenhuma.", money: "Nenhum.", permission: "products.write" },
  // ------------------------------------------------------------------ pacotes da manutenção (maintenance-plans.service — TRABALHOS_E_MANUTENCAO.md §11)
  "store.maintenance_plans": { stepUp: true, label: "Salvar os pacotes de manutenção", cls: "sensitive", reversibility: "reversible",
    undo: "Edite e salve de novo; a versão anterior fica na auditoria.",
    customer: "Os pacotes, o que cada um inclui e os textos comuns mudam na página de Manutenção na hora — é compromisso com o cliente. O preço continua sob consulta.",
    operation: "Nenhuma.", money: "Nenhum.", permission: "settings.write" },
  // ------------------------------------------------------------------ Trabalhos / portfólio (portfolio.service — docs/03-funcionalidades/TRABALHOS_E_MANUTENCAO.md §3)
  "portfolio.publish": { stepUpExempt: "Mesma classe de “Publicar produto”: vai ao ar só foto e texto de apresentação, sem dinheiro, pedido, cliente ou acesso; a auditoria guarda quem publicou e “Tirar do ar” desfaz na hora.",
    label: "Publicar trabalho na loja", cls: "safe_reversible", reversibility: "reversible",
    undo: "Tire do ar quando quiser: some da loja na hora (quem já abriu a foto pode ainda vê-la por até 1 hora, pelo cache).",
    customer: "Aparece para todos na página de Manutenção e no início da loja: tipo de painel, problema, solução, fotos e vídeos.",
    operation: "Nenhuma: pedido, estoque e orçamento não mudam. Fica na auditoria quem publicou e a confirmação de que as fotos não mostram cliente nem oficina.",
    money: "Nenhum.", permission: "portfolio.write" },
  "portfolio.unpublish": { label: "Tirar trabalho do ar", cls: "safe_reversible", reversibility: "reversible", undo: "Publique de novo quando quiser.",
    customer: "Some da página de Manutenção e do início na hora. Quem já abriu a foto pode ainda vê-la por até 1 hora (cache).",
    operation: "Nenhuma: o trabalho, as fotos e os vídeos ficam guardados como rascunho.", money: "Nenhum.", permission: "portfolio.write" },
  "portfolio.delete": { stepUpExempt: "Apaga só conteúdo de apresentação (sem cliente, pedido, dinheiro ou acesso); a loja deixa de mostrar antes de qualquer arquivo sair.",
    label: "Excluir trabalho", cls: "safe_irreversible", reversibility: "irreversible",
    undo: "Não tem volta: para ter de novo, cadastre outra vez com as fotos que você tiver guardado.",
    customer: "Se estava publicado, some da loja.",
    operation: "Tira da loja primeiro; depois apaga as fotos e os vídeos do servidor e o trabalho. As cópias de backup somem com o tempo (até 12 meses).", money: "Nenhum.", permission: "portfolio.write" },
  "portfolio.media_remove": { label: "Remover foto ou vídeo", cls: "safe_irreversible", reversibility: "irreversible",
    undo: "Não tem volta: envie o arquivo de novo, se ainda tiver.",
    customer: "Se o trabalho estiver publicado, a foto ou o vídeo sai da loja.",
    operation: "Apaga o arquivo do servidor (as cópias de backup somem com o tempo). Um trabalho publicado não fica sem antes ou sem depois.", money: "Nenhum.", permission: "portfolio.write" },
} as const satisfies Record<string, AdminActionDef>;

export type AdminActionKey = keyof typeof ADMIN_ACTIONS;

/**
 * Ações de ACESSO (a própria segurança, usuários e papéis): código digitado agora, sempre — sem a janela de 5 minutos (revisão do
 * #69, P-3). Fonte única: o servidor (`requireStepUp`) e o aviso de impacto (que também roda no navegador) leem daqui
 * (6ª conferência do #72, plano de emergência §14).
 */
export const stepUpAlwaysFresh = (key: string) => key.startsWith("access.");
