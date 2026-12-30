/**
 * TEXTOS dos e-mails do pedido (pedido do dono, 16/10/2026: "os e-mails têm que ter mais explicações dentro deles, está muito
 * seco"). Cada aviso responde, em linguagem simples: o que aconteceu, o que acontece agora (e em quanto tempo), se o cliente
 * precisa fazer algo, onde ver o pedido (o botão) e onde pedir ajuda.
 *
 * NADA é inventado: todo número vem do MESMO lugar que o sistema usa (`config/checkout`, `config/after-sales`) ou do dado do
 * pedido (prazo escolhido na compra, prazo de despacho do produto, transportadora gravada na Expedição). Sem o dado, a frase some
 * — nunca vira um número chutado. O endereço de rastreio dos Correios vai como TEXTO, nunca como link: o layout só liga endereço
 * do próprio site, e o sistema não guarda URL de transportadora (TRACKING_LINKS vazio, Etapa 25). Ajuda: a página de
 * Atendimento do site (endereço fixo) — mas ela MOSTRA o WhatsApp e o e-mail de Empresa; por isso nos e-mails de estorno,
 * reembolso e cancelamento (R-121) a ajuda é a PÁGINA DO PEDIDO (`helpInOrderBlock`), que exige conta ou código. O WhatsApp de
 * Empresa fica no rodapé (nunca nesses e-mails); o 01 também o cita no corpo, na linha da nota fiscal (`fiscalInline`).
 * Texto digitado no painel (transportadora, serviço, código de rastreio) só entra se passar por `carrier-text` (M-2 da revisão do
 * #68). Cabeça de golpista: nenhum texto pede senha, código ou dado de cartão nem manda ligar.
 * Funções puras (sem banco).
 */
import { checkoutConfig } from "@config/checkout";
import { afterSalesConfig } from "@config/after-sales";
import { pickupExpressConfig } from "@config/pickup-express";
import { isSafeCarrierText, isSafeTrackingCode } from "@/modules/shipping/carrier-text";
import type { EmailBlock } from "./email-layout";
import { brand } from "@config/brand-text";

export type OrderCopyKind = "order_placed" | "payment_approved" | "order_shipped" | "order_delivered" | "order_cancelled" | "order_refunded";

export type OrderCopyInput = {
  /** Envio gravado na Expedição: código, transportadora e serviço, como o administrador digitou (escapados no layout). */
  tracking?: { code: string | null; provider: string; service?: string | null } | null;
  /** Prazo de entrega escolhido na compra (dias úteis depois do envio): `shippingSelected.etaDays`. */
  etaDays?: number | null;
  /** Prazo de despacho (dias úteis): o maior entre os itens (do produto ou o padrão da loja) — o mesmo que a página do produto mostra. */
  dispatchDays?: number | null;
  /** Retirada na loja (`shippingSelected.provider === "pickup"`): o prazo é "pronto para retirar", sem envio (M1 da revisão do #190). */
  pickup?: boolean;
  /** Retirada expressa (plano §2.4): o e-mail NUNCA leva o código nem o endereço, só manda à página do pedido (lição do R-111: e-mail digitado errado não pode entregar a peça). */
  pickupExpress?: boolean;
  /** Retirada expressa entregue: "DD/MM às HH:MM" da confirmação com o código (o comprovante). */
  pickupCollectedLabel?: string | null;
  /** Página de Atendimento do site. */
  supportUrl: string;
};

/** Destaque da retirada expressa no e-mail de pagamento aprovado (decisão 14 do dono). Sem código, sem endereço. */
const pickupExpressApproved = (): EmailBlock[] => [
  para(bold("O endereço e o código de retirada estão na página do pedido"), " (botão abaixo). Por segurança, eles não vão neste e-mail."),
  para(bold("Depois de chamar o Uber, o 99 ou outro app, mande o LINK DE ACOMPANHAMENTO da corrida pelo WhatsApp da loja."), " O botão do WhatsApp, com a mensagem pronta, também está na página do pedido."),
  para(bold(`O código é a prova de que ${brand.the} entregou o produto ao seu motorista.`), " Sem ele, a peça não sai. Passe o código só ao motorista: a loja nunca pede o código por mensagem."),
  para(bold("Prazo:"), ` pronto em até ${pickupExpressConfig.prepMinutes} minutos depois do pagamento, dentro do horário da loja. A corrida é contratada por você.`),
];

const bold = (text: string) => ({ b: text });
const para = (...text: (string | { b: string })[]): EmailBlock => ({ kind: "p", text });
const days = (n: number) => `${n} ${n === 1 ? "dia útil" : "dias úteis"}`;
/**
 * R-183: a frase do prazo prometido no checkout, igual em todos os e-mails. Retirada: "pronto para retirada" (sem envio); entrega: despacho
 * + transporte, com o transporte como estimativa da transportadora (M1 e M2 da revisão do #190).
 */
function promiseText(dispatchDays: number, etaDays: number | null | undefined, pickup = false) {
  if (pickup) return `o pedido fica pronto para retirada na loja em até ${days(dispatchDays)} depois da confirmação do pagamento.`;
  const transport = etaDays == null ? "." : etaDays === 0 ? ", e a entrega é no mesmo dia do envio." : `, e a entrega leva até ${days(etaDays)} depois do envio (prazo estimado pela transportadora).`;
  return `o pedido é despachado em até ${days(dispatchDays)} depois da confirmação do pagamento${transport}`;
}

/** "Onde pedir ajuda": só a página de Atendimento do site (o rodapé leva os contatos de Empresa, quando o e-mail pode ter). */
export const helpBlock = (supportUrl: string): EmailBlock => para(`Ficou com alguma dúvida? Fale com a gente pela página de Atendimento: ${supportUrl}`);

/**
 * Ajuda dos e-mails do R-121 (estorno, reembolso, cancelamento): a página do pedido, que só abre com a conta ou o código enviado ao
 * e-mail. NÃO leva à página de Atendimento, que mostra o WhatsApp e o e-mail de Empresa (M-3 da revisão do #68, 17/10/2026).
 */
export const helpInOrderBlock = (): EmailBlock => para("Ficou com alguma dúvida? Peça ajuda pela página do pedido.");

/** Correios (ou um serviço deles): o único site de rastreio que o texto cita, como TEXTO. */
const isCorreios = (t: { provider: string; service?: string | null }) => /correios/i.test(t.provider) || /\b(sedex|pac)\b/i.test(`${t.provider} ${t.service ?? ""}`);

function trackingBlocks(t: OrderCopyInput["tracking"]): EmailBlock[] {
  // texto livre da Expedição: só entra o que parece nome de transportadora/serviço e código de rastreio (M-2 da revisão do #68);
  // valor suspeito (site, telefone, aviso) é omitido — vale também para registros já gravados antes da validação no cadastro
  const [rawCarrier, rawService, rawCode] = [t?.provider, t?.service, t?.code];
  const carrier = isSafeCarrierText(rawCarrier) ? rawCarrier.trim() : null;
  const service = isSafeCarrierText(rawService) ? rawService.trim() : null;
  const code = isSafeTrackingCode(rawCode) ? rawCode.trim() : null;
  const out: EmailBlock[] = [];
  if (carrier) out.push(para(`Ele foi enviado por ${carrier}${service ? ` (${service})` : ""}.`));
  if (code) {
    out.push({ kind: "facts", rows: [{ label: "Código de rastreio", value: code }] });
    out.push(para(bold("O que é o código de rastreio?"),
      ` É o número que identifica o seu pacote na transportadora. Digite-o no site ou no aplicativo da transportadora para ver por onde o pedido está.${carrier && isCorreios({ provider: carrier, service }) ? " No caso dos Correios, o site é rastreamento.correios.com.br." : ""}`));
    out.push(para("Às vezes o código leva algumas horas para aparecer no rastreamento. Você também encontra o código na página do pedido (botão abaixo)."));
  } else {
    out.push(para("O código de rastreio ainda não foi informado. Quando a nossa equipe o registrar, ele aparece na página do pedido (botão abaixo)."));
  }
  return out;
}

/** `before`: tudo acima da tabela de itens; `after`: o que vem depois do pedido e a ajuda. */
export function orderCopy(kind: OrderCopyKind, o: OrderCopyInput): { before: EmailBlock[]; after: EmailBlock[]; intro: string } {
  const help = helpBlock(o.supportUrl);
  switch (kind) {
    case "order_placed": return {
      intro: o.pickupExpress ? "Recebemos seu pedido e separamos os itens. Assim que o pagamento for aprovado, o endereço da loja e o código de retirada aparecem na página do pedido." : "Recebemos seu pedido e separamos os itens. Assim que o pagamento for confirmado, preparamos o envio.",
      before: [
        para(bold("Falta só o pagamento."), " Para pagar, abra o pedido pelo botão abaixo e escolha pagar com o Mercado Pago (cartão ou Pix): o pagamento acontece na página do Mercado Pago e a loja não recebe os dados do seu cartão."),
        para(bold("Por quanto tempo os itens ficam separados?"), ` Por ${checkoutConfig.reservationTtlMinutes} minutos a partir do pedido. Se esse prazo passar sem o pagamento, os itens voltam para a venda; se você pagar depois, conferimos se ainda temos tudo e, se faltar algum item, falamos com você antes de enviar.`),
        // R-183: o prazo prometido no checkout é despacho + transporte — o e-mail repete os dois, nunca só o da transportadora
        ...(o.dispatchDays ? [para(bold("Prazo:"), ` ${promiseText(o.dispatchDays, o.etaDays, o.pickup)}`)] : []),
      ],
      after: [para(bold("E depois?"), o.pickupExpress ? " Quando o pagamento for aprovado, você recebe um e-mail de confirmação. Aí é só chamar o app e passar o número do pedido e o código ao motorista." : " Quando o pagamento for confirmado, você recebe um e-mail de confirmação, nós preparamos o pedido e avisamos de novo quando ele for enviado, com o código de rastreio."), help],
    };
    case "payment_approved": if (o.pickupExpress) return {
      intro: "Seu pagamento foi aprovado. Já vamos separar sua peça para a retirada expressa.",
      before: pickupExpressApproved(),
      after: [help],
    }; return {
      intro: "Seu pagamento foi aprovado. Já vamos preparar o envio.",
      before: [
        para(bold("O que acontece agora:"), " nossa equipe separa e embala o pedido e registra o envio. Quando ele for enviado, você recebe outro e-mail, com o código de rastreio."),
        // B1 da revisão do #190: o MESMO prazo do "pedido recebido" (despacho + entrega), não só o despacho
        ...(o.dispatchDays ? [para(bold("Prazo informado na compra:"), ` ${promiseText(o.dispatchDays, o.etaDays, o.pickup)}`)] : []),
        // decisão do dono (§10.11): o endereço saiu do checkout e não vai no e-mail; o cliente precisa saber onde encontrar
        ...(o.pickup ? [para(bold("Onde retirar:"), " o endereço está na página do pedido (botão abaixo).")] : []),
        para(bold("Você precisa fazer algo?"), " Não. Guarde este e-mail e acompanhe o andamento pelo botão abaixo. Não é preciso pagar de novo."),
      ],
      after: [help],
    };
    case "order_shipped": return {
      intro: "Seu pedido foi enviado e está a caminho.",
      before: [
        ...trackingBlocks(o.tracking),
        ...(o.etaDays != null ? [para(o.etaDays === 0 ? "Prazo de entrega informado na compra: no mesmo dia do envio." : `Prazo de entrega informado na compra: até ${days(o.etaDays)} depois do envio.`)] : []),
      ],
      after: [
        para(bold("E agora?"), " É só aguardar a entrega. Quando a nossa equipe confirmar que o pedido foi entregue, enviamos outro e-mail."),
        para(bold("Algum problema?"), " Se o pedido não chegar no prazo informado ou a embalagem chegar danificada, fale com a gente informando o número do pedido."),
        help,
      ],
    };
    case "order_delivered": return {
      intro: o.pickupCollectedLabel ? `Retirado em ${o.pickupCollectedLabel}, confirmado com o código. O pedido foi entregue a quem apresentou o número do pedido e o código.` : "Seu pedido foi entregue. Este aviso é enviado quando a nossa equipe marca o pedido como entregue.",
      before: [
        ...(o.pickupCollectedLabel ? [para(bold("Não foi você nem alguém que você chamou?"), " Fale com a loja agora, pela página do pedido (botão abaixo).")] : []),
        para(bold("Recebeu tudo certo?"), " Então não precisa fazer nada. Obrigado pela compra!"),
        para(bold("Não recebeu, ou veio com problema?"), " Se o pedido não chegou, veio com algo faltando, diferente do que você comprou ou com defeito, abra o pedido (botão abaixo) e use \"Cancelamento, troca e devolução\", ou fale com a gente pela página de Atendimento, informando o que aconteceu."),
        para(bold("Direito de arrependimento."), ` Você pode desistir da compra em até ${afterSalesConfig.withdrawalDays} dias a partir do recebimento (Código de Defesa do Consumidor, art. 49).`),
        para("Para isso, peça a devolução no pedido (botão abaixo, em \"Cancelamento, troca e devolução\") — vale também para quem comprou sem criar conta: use o número do pedido e o código enviado ao seu e-mail."),
        para("A nossa equipe analisa e envia as instruções por e-mail; não envie o produto antes disso. O frete de volta é por nossa conta, e o valor integral (inclusive o frete pago na compra) é devolvido quando o produto voltar à loja."),
      ],
      after: [help],
    };
    case "order_cancelled": return {
      intro: "Seu pedido foi cancelado. Se houver pagamento confirmado, o estorno é feito pelo mesmo meio.",
      before: [
        para(bold("O que isso significa:"), " o pedido não será enviado e os itens separados voltam para a venda. Se você ainda não tinha pagado, nada foi cobrado: não faça o pagamento deste pedido, ele foi cancelado."),
        para(bold("Se o pagamento já tinha sido confirmado:"), " o valor volta pelo mesmo meio de pagamento. A nossa equipe faz o estorno e a situação aparece na página do pedido. O prazo para o valor aparecer na fatura ou no extrato depende do seu banco ou operadora. Você não precisa fazer nada."),
      ],
      after: [helpInOrderBlock()],
    };
    case "order_refunded": return {
      intro: "O estorno do seu pedido foi processado pelo mesmo meio de pagamento.",
      before: [
        para(bold("O que isso significa:"), " o valor estornado volta pelo mesmo meio que você usou para pagar. Você não precisa fazer nada."),
        para("O prazo para o valor aparecer na fatura do cartão ou no extrato depende do seu banco ou operadora."),
      ],
      after: [helpInOrderBlock()],
    };
  }
}
