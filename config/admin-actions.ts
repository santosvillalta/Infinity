/**
 * AÇÕES ADMINISTRATIVAS SEGURAS (Etapa 26A.5) — catálogo ÚNICO do que cada ação sensível faz. A tela mostra isto ANTES
 * da confirmação (componente `ImpactPanel`); o SERVIDOR continua decidindo (permissão, validação, lock, versão,
 * auditoria). Texto aqui é explicação — nunca autorização.
 *
 * Classes: segura e reversível · segura mas irreversível · sensível · financeira · estrutural.
 * Reversibilidade (docs/05-seguranca/REVERSIBILITY_POLICY.md): reversível · reversível até um evento · irreversível · compensável.
 * Regra: ação irreversível NUNCA ganha botão "desfazer"; o texto diz qual é o caminho (duplicar, compensar, devolução…).
 */
import type { Permission } from "./roles";

export type ActionClass = "safe_reversible" | "safe_irreversible" | "sensitive" | "financial" | "structural";
export type Reversibility = "reversible" | "reversible_until" | "irreversible" | "compensable";

export const ACTION_CLASS_LABEL: Record<ActionClass, { label: string; tone: "neutral" | "info" | "warning" | "danger" }> = {
  safe_reversible: { label: "Segura e reversível", tone: "neutral" }, safe_irreversible: { label: "Segura, mas irreversível", tone: "info" },
  sensitive: { label: "Sensível", tone: "warning" }, financial: { label: "Financeira", tone: "danger" }, structural: { label: "Estrutural", tone: "warning" },
};
export const REVERSIBILITY_LABEL: Record<Reversibility, string> = {
  reversible: "Reversível", reversible_until: "Reversível até um evento", irreversible: "Irreversível", compensable: "Compensável (corrige com outro lançamento)",
};

export type AdminActionDef = {
  label: string; cls: ActionClass; reversibility: Reversibility;
  /** como desfazer / o que fazer se errar (sempre verdadeiro — nunca "desfazer" falso) */
  undo: string;
  customer: string; operation: string; money: string;
  permission: Permission; risk?: string;
};

export const ADMIN_ACTIONS = {
  // ------------------------------------------------------------------ promoções
  "promotion.draft": { label: "Salvar rascunho de promoção", cls: "safe_reversible", reversibility: "reversible", undo: "Edite ou descarte o rascunho quando quiser.",
    customer: "Nada muda para o cliente: rascunho não vale na loja.", operation: "Nenhuma.", money: "Nenhum.", permission: "products.write" },
  "promotion.publish": { label: "Publicar promoção", cls: "financial", reversibility: "reversible_until", undo: "Pause ou encerre a qualquer momento — mas pedidos feitos durante a promoção mantêm o preço pago (isso não volta).",
    customer: "O preço promocional passa a valer na loja no início da promoção.", operation: "Nenhuma mudança de estoque; o volume de pedidos pode subir.", money: "Receita por unidade menor nos produtos afetados.", permission: "products.write",
    risk: "Confira a prévia: margem, conflito com outras promoções e faixa por quantidade." },
  "promotion.update_live": { label: "Alterar promoção publicada", cls: "financial", reversibility: "reversible_until", undo: "Volte a alterar (com nova prévia). Pedidos já feitos mantêm o preço pago.",
    customer: "O preço promocional muda na loja imediatamente (ou no início, se agendada).", operation: "Nenhuma.", money: "Receita por unidade muda nos produtos afetados.", permission: "products.write" },
  "promotion.pause": { label: "Pausar promoção", cls: "sensitive", reversibility: "reversible", undo: "Reative com uma nova prévia de impacto.",
    customer: "Volta o preço sem promoção imediatamente.", operation: "Nenhuma.", money: "Receita por unidade volta ao normal.", permission: "products.write" },
  "promotion.resume": { label: "Reativar promoção", cls: "financial", reversibility: "reversible", undo: "Pause de novo quando quiser.",
    customer: "O preço promocional volta a valer imediatamente.", operation: "Nenhuma.", money: "Receita por unidade menor nos produtos afetados.", permission: "products.write" },
  // encerrar: irreversível no REGISTRO (o período e o desempenho medido ficam fechados, sem "reabrir" que misture
  // janelas); o efeito comercial se refaz duplicando — é uma escolha para manter as métricas limpas, não um efeito externo.
  "promotion.end": { label: "Encerrar promoção agora", cls: "sensitive", reversibility: "irreversible", undo: "Não há como reabrir uma promoção encerrada: use “Duplicar” para criar outra igual.",
    customer: "Volta o preço sem promoção imediatamente.", operation: "Nenhuma.", money: "Receita por unidade volta ao normal.", permission: "products.write" },
  "promotion.unschedule": { label: "Cancelar agendamento", cls: "safe_reversible", reversibility: "reversible", undo: "Ela volta a ser rascunho — publique de novo quando quiser.",
    customer: "Nada muda (ainda não tinha começado).", operation: "Nenhuma.", money: "Nenhum.", permission: "products.write" },
  "promotion.discard": { label: "Descartar rascunho", cls: "safe_irreversible", reversibility: "irreversible", undo: "O rascunho é apagado (nunca valeu para o cliente). Para ter de novo, crie outro.",
    customer: "Nada (rascunho nunca valeu).", operation: "Nenhuma.", money: "Nenhum.", permission: "products.write" },
  "calendar.event": { label: "Adicionar data ao calendário", cls: "safe_reversible", reversibility: "reversible", undo: "Remova a data do calendário (fica no histórico).",
    customer: "Nada — o calendário só lembra.", operation: "Nenhuma.", money: "Nenhum.", permission: "products.write" },
  // ------------------------------------------------------------------ preços e catálogo
  "price.set": { label: "Alterar preço", cls: "financial", reversibility: "reversible_until", undo: "Altere de novo (o histórico de preço guarda o anterior). Pedidos já feitos mantêm o preço pago.",
    customer: "O novo preço vale na loja imediatamente.", operation: "Nenhuma.", money: "Muda a receita e a margem por unidade.", permission: "products.write" },
  "product.publish": { label: "Publicar produto", cls: "sensitive", reversibility: "reversible", undo: "Tire da loja a qualquer momento.",
    customer: "O produto passa a aparecer e pode ser comprado.", operation: "Pode gerar pedidos e reservar estoque.", money: "Nenhum direto.", permission: "products.write" },
  "product.unpublish": { label: "Tirar produto da loja", cls: "sensitive", reversibility: "reversible", undo: "Publique de novo quando quiser.",
    customer: "O produto some da loja e da busca; carrinhos com ele avisam que não está disponível.", operation: "Pedidos já feitos seguem normalmente.", money: "Nenhum direto.", permission: "products.write" },
  "category.change": { label: "Alterar categoria", cls: "structural", reversibility: "reversible", undo: "Altere de novo.",
    customer: "Muda a navegação e os filtros da loja.", operation: "Nenhuma.", money: "Promoções por categoria passam a valer para os produtos da nova categoria.", permission: "products.write" },
  "inventory.adjust": { label: "Ajustar estoque", cls: "sensitive", reversibility: "compensable", undo: "Movimento de estoque não se apaga: corrija com um novo ajuste (entrada/saída) com motivo.",
    customer: "Muda a disponibilidade na loja.", operation: "Altera o disponível para venda.", money: "Nenhum direto.", permission: "inventory.write" },
  // ------------------------------------------------------------------ pedidos e pós-venda
  "order.ship": { label: "Registrar expedição", cls: "sensitive", reversibility: "irreversible", undo: "Mercadoria enviada não se “desenvia”: o caminho é devolução (retorno → recebimento → inspeção).",
    customer: "Cliente recebe o aviso de envio com rastreio.", operation: "Pedido sai da fila de despacho.", money: "Nenhum direto; estorno de pedido enviado não repõe estoque.", permission: "orders.status" },
  "refund.execute": { label: "Estornar pagamento", cls: "financial", reversibility: "irreversible", undo: "Estorno concluído NÃO se desfaz — não existe “desreembolsar”. Confira valor e pedido antes.",
    customer: "O dinheiro volta pelo meio de pagamento (prazo do banco/cartão).", operation: "Pedido fica estornado quando o estorno concluir.", money: "Saída de dinheiro do caixa.", permission: "refunds.execute",
    risk: "Irreversível e financeiro." },
  // 26A (revisão): usado só para pedido NÃO PAGO (o pago usa refund.execute). Não há dinheiro envolvido, mas há efeitos
  // externos que não se desfazem (e-mail ao cliente, cobrança Pix/boleto cancelada no gateway, reserva liberada) →
  // o registro não volta; o efeito se COMPENSA com um novo pedido.
  "cancellation.execute": { label: "Cancelar pedido não pago", cls: "sensitive", reversibility: "compensable", undo: "O pedido cancelado não volta (o cliente já foi avisado e a cobrança foi cancelada no gateway). Se foi engano, faça um novo pedido — o estoque liberado pode ser reservado de novo.",
    customer: "Recebe o aviso de pedido cancelado; a cobrança Pix/boleto em aberto deixa de valer.", operation: "Libera a reserva de estoque (mercadoria não saiu).", money: "Nenhum por aqui: o pedido não foi pago pela loja (uma cobrança retida no Mercado Pago, se houver, não é devolvida por este botão).", permission: "orders.status" },
  "after_sales.decide": { label: "Decidir solicitação de pós-venda", cls: "sensitive", reversibility: "reversible_until", undo: "Pode reconsiderar enquanto nenhum efeito (estorno, devolução, cancelamento) tiver sido executado.",
    customer: "Cliente recebe e-mail com a decisão.", operation: "Nada é executado sozinho: cancelar/devolver/estornar são ações separadas.", money: "Nenhum direto.", permission: "orders.status" },
  // ------------------------------------------------------------------ atendimento
  "support.resolve": { label: "Marcar atendimento como resolvido", cls: "safe_reversible", reversibility: "reversible", undo: "Reabra quando quiser; o cliente também reabre respondendo.",
    customer: "Cliente recebe aviso de resolvido por e-mail.", operation: "A conversa sai da fila.", money: "Nenhum.", permission: "support.manage" },
  "customer.unlock_codes": { label: "Liberar códigos de um e-mail", cls: "sensitive", reversibility: "irreversible",
    undo: "Não há o que desfazer: as tentativas erradas e os códigos apagados não voltam, e o cliente só pede um código novo. Se foi o e-mail errado, nada foi liberado a ninguém (um código novo ainda chega só nesse e-mail).",
    customer: "Pode pedir e usar um código novo na hora, sem esperar as 24 h. Liberar “Confirmar cadastro” (ou todas) encerra o cadastro em andamento: ele refaz o cadastro ou usa “Esqueci minha senha”.",
    operation: "Apaga as tentativas erradas e os códigos já enviados desse e-mail. Fica registrado quem liberou.", money: "Nenhum.", permission: "customers.write",
    risk: "Só com pedido do próprio cliente e identidade conferida (ex.: WhatsApp com os dados do pedido)." },
  // "Falar com o cliente" (docs/03-funcionalidades/FALAR_COM_O_CLIENTE.md) — quando o PR #59 entrar, a entrada vai para o ACTION_IMPACT
  "support.staff_message": { label: "Falar com o cliente", cls: "sensitive", reversibility: "irreversible",
    undo: "Mensagem enviada não se apaga nem se edita (fica na conversa). Se errar, escreva a correção na mesma conversa.",
    customer: "Recebe um aviso por e-mail SEM o texto e lê a mensagem pela conta ou pela página do pedido/orçamento, com um código enviado ao e-mail.",
    operation: "Abre (ou reaproveita) a conversa desta tela no Atendimento, na aba “Iniciados pela loja”. Nada muda no pedido, no orçamento ou no estoque.",
    money: "Nenhum.", permission: "support.reply",
    risk: "Confira o e-mail do destino com o cliente antes da primeira mensagem e não escreva dado sensível antes disso." },
  "support.escalate": { label: "Elevar prioridade", cls: "safe_reversible", reversibility: "reversible", undo: "Remova a elevação (volta à prioridade calculada, nunca abaixo dela).",
    customer: "Nada — o cliente não vê prioridade.", operation: "A conversa sobe na fila.", money: "Nenhum.", permission: "support.reply" },
} as const satisfies Record<string, AdminActionDef>;

export type AdminActionKey = keyof typeof ADMIN_ACTIONS;
