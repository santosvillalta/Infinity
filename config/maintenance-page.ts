/**
 * PÁGINA /manutencao — textos fixos, numa fonte ÚNICA: a página desenha daqui, as mensagens do WhatsApp saem daqui e o JSON-LD
 * (`Service` e `FAQPage`) também. Só VERDADES confirmadas pelo dono (docs/03-funcionalidades/TRABALHOS_E_MANUTENCAO.md §8, §8.1 e §8.2):
 * 4 anos com painel de LED; todas as cidades conforme a agenda; busca o painel com frete por conta do cliente; resposta em minutos ou
 * poucas horas; diagnóstico em poucas horas DEPOIS que o painel chega; relatório técnico assinado por técnico em eletrônica; 90 dias de
 * garantia no serviço, conforme a lei; preventiva em 3 pacotes, preço sob consulta, visita no local OU envio do painel.
 * Os PACOTES da preventiva ficam em `config/maintenance-plans.ts` (padrão) e são editados pelo dono no painel (§11).
 * NÃO entra (sem confirmação ou proibido): "7 dias", "certificado", diagnóstico grátis/pago, atendimento no local no REPARO avulso, % de
 * desconto, prazo de emergência, oficina, endereço, número de clientes, "mais escolhido". Texto novo aqui passa pelo dono.
 */
import type { MaintenancePlansDoc } from "./maintenance-plans";

export const MAINTENANCE_PROOF = [
  { icon: "award", text: "4 anos com painéis de LED" },
  { icon: "globe", text: "Atendemos todas as cidades, conforme a agenda" },
  { icon: "truck", text: "Buscamos o painel — frete à parte" },
] as const;

/** Mesmos nomes do formulário guiado (config/maintenance.ts), com os exemplos do dono. */
export const MAINTENANCE_SYMPTOMS = [
  { art: "pixels", title: "Pontos ou partes apagadas", text: "Pixels apagados, um módulo preto ou uma faixa sem imagem." },
  { art: "faded", title: "Cores desbotadas ou erradas", text: "Manchas, brilho desigual ou uma cor que não aparece." },
  { art: "black", title: "Áreas pretas", text: "Um pedaço da tela inteiro sem imagem, enquanto o resto funciona." },
  { art: "lines", title: "Linhas ou imagem distorcida", text: "Linhas coloridas, blocos fora do lugar, imagem piscando ou travando." },
] as const;

/** Tipos de NEGÓCIO (D-8) — exemplos, não clientes atendidos. */
export const MAINTENANCE_SEGMENTS = ["Fachadas", "Lojas", "Igrejas", "Eventos e palcos", "Academias", "Restaurantes", "Comunicação visual", "e outros"];

export const MAINTENANCE_STEPS = [
  { title: "Você conta e manda fotos", text: "Marque o que vê no painel. Sem nome técnico." },
  { title: "A Infinity responde", text: "Em minutos ou poucas horas, com a orientação do que fazer.", badge: { icon: "clock", text: "Resposta rápida" } },
  { title: "O painel chega", text: "Você leva ou envia — ou a Infinity busca. O frete é por sua conta e combinado antes." },
  { title: "Diagnóstico e relatório", text: "Em poucas horas depois que o painel chega, com relatório técnico assinado por técnico em eletrônica.", badge: { icon: "file", text: "Relatório assinado" } },
  { title: "Você aprova e o reparo é feito", text: "O prazo depende da quantidade de serviço e é combinado no orçamento. 90 dias de garantia no serviço, conforme a lei.", badge: { icon: "shield", text: "90 dias de garantia" } },
] as const;

export const WARRANTY_TEXT = "90 dias de garantia no serviço, conforme a lei.";

/**
 * Título e descrição de SEO da /manutencao (`<title>` e `description` do Google). Fonte única: a página e os testes leem daqui.
 * Título: decisão D-10 do dono (o diagnóstico conta DEPOIS que o painel chega) — guardada por teste. Era 99 caracteres RENDERIZADOS (77 + sufixo da loja); o dono disse "sim" a encurtar
 * (chat, 01/11/2026) e a revisão do #204 mostrou que a versão de 66 ainda renderizava 88 → agora 56, absoluto (sem sufixo). A descrição fica com "painel de LED" por extenso.
 * Descrição (até 155 caracteres): só fatos que a própria página afirma (cidades conforme a agenda, diagnóstico depois que o painel chega,
 * 90 dias de garantia NO SERVIÇO). Sem "no local", prazo de reparo, preço nem "7 dias".
 */
export const MAINTENANCE_SEO = {
  title: "Manutenção de LED: diagnóstico depois que o painel chega",
  /** Título ABSOLUTO: sem isso o modelo do layout acrescenta " | {storeDefaults.name}" (" | Infinity LED", +15) e o título renderizado passaria de 60. */
  absoluteTitle: true as boolean,
  description: "Manutenção de painel de LED em todas as cidades, conforme a agenda: diagnóstico em poucas horas depois que o painel chega e 90 dias de garantia no serviço.",
} as const;

/** Mensagens prontas do WhatsApp (sem dado pessoal: o cliente escreve o resto). */
export const planMessage = (name: string) => `Olá! Quero uma proposta do pacote ${name} de manutenção preventiva para o meu painel de LED.`;
export const MAINTENANCE_WHATSAPP = "Olá! Quero falar sobre a manutenção do meu painel de LED.";

/** "Essencial, Profissional e Total" */
const and = (xs: string[]) => (xs.length <= 1 ? xs.join("") : `${xs.slice(0, -1).join(", ")} e ${xs[xs.length - 1]}`);
const or = (xs: string[]) => (xs.length <= 1 ? xs.join("") : `${xs.slice(0, -1).join(", ")} ou ${xs[xs.length - 1]}`);

/**
 * Perguntas frequentes — a MESMA lista desenha a página e monta o FAQPage do JSON-LD. Só respostas confirmadas pelo dono. A resposta da
 * preventiva sai dos PACOTES que o dono salvou no painel (nomes, frequências, formas de atendimento): nunca contradiz o que ele editar.
 */
export function maintenanceFaq(plans: Pick<MaintenancePlansDoc, "plans" | "ways">) {
  const names = plans.plans.map((p) => p.name);
  const freqs = [...new Set(plans.plans.map((p) => p.frequency.toLowerCase()))];
  const preventive = names.length
    ? `${names.length === 1 ? "É o pacote" : `São ${names.length} pacotes —`} ${and(names)}${names.length === 1 ? "" : " —"}, com ${or(freqs)}${plans.ways.length ? `, ${or(plans.ways.map((w) => w.title.toLowerCase()))}` : ""}, e relatório técnico assinado. O preço é sob consulta: peça a proposta pelo WhatsApp.`
    : "É um acompanhamento programado do seu painel. Fale com a Infinity pelo WhatsApp para montar o plano.";
  return [
    { q: "Vocês atendem a minha cidade?", a: "Sim. A Infinity atende todas as cidades, conforme a disponibilidade da agenda. Conte onde está o painel quando pedir o orçamento." },
    { q: "Preciso levar o painel?", a: "Você pode levar ou enviar. Se preferir, a Infinity busca o painel; nesse caso o frete é por sua conta e é combinado antes. Na manutenção preventiva, as formas de atendimento estão na seção dos pacotes." },
    { q: "Quanto tempo demora?", a: "O diagnóstico sai em poucas horas depois que o painel chega. O prazo do reparo depende da quantidade de serviço e vem no orçamento." },
    { q: "Tem garantia?", a: `Sim: ${WARRANTY_TEXT}` },
    { q: "O que é o relatório técnico?", a: "Um documento com o que foi encontrado no painel, assinado por técnico em eletrônica." },
    { q: "Como funciona a manutenção preventiva?", a: preventive },
    { q: "Quanto custa?", a: "Depende do defeito e do tamanho do painel. Depois da avaliação você recebe o orçamento e decide se aprova." },
    { q: "Preciso saber o nome do defeito?", a: "Não. Marque o que você vê e mande fotos; a causa é identificada no diagnóstico." },
  ];
}
