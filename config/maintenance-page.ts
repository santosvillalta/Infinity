/**
 * PÁGINA /manutencao — textos fixos, numa fonte ÚNICA: a página desenha daqui, as mensagens do WhatsApp saem daqui e o JSON-LD
 * (`Service` e `FAQPage`) também. Só VERDADES confirmadas pelo dono (docs/03-funcionalidades/TRABALHOS_E_MANUTENCAO.md §8, §8.1 e §8.2):
 * 4 anos com painel de LED; todas as cidades conforme a agenda; busca o painel com frete por conta do cliente; resposta em minutos ou
 * poucas horas; diagnóstico em poucas horas DEPOIS que o painel chega; relatório técnico assinado por técnico em eletrônica; 90 dias de
 * garantia no serviço, conforme a lei; preventiva em 3 pacotes, preço sob consulta, visita no local OU envio do painel.
 * Os PACOTES da preventiva ficam em `config/maintenance-plans.ts` (padrão) e são editados pelo dono no painel (§11).
 * NÃO entra (sem confirmação ou proibido): "7 dias", "certificado", diagnóstico grátis/pago, conserto no local FORA da cidade de São Paulo, preço da visita, % de
 * desconto, prazo de emergência, oficina, endereço, número de clientes, "mais escolhido". Texto novo aqui passa pelo dono.
 * 29/11/2026 (docs/03-funcionalidades/SEO.md §15): o dono confirmou a base em São Paulo e que faz troca de fonte, troca e configuração
 * de receiving card, telão de evento, letreiro de LED e painel de outra marca ou comprado em outro lugar; e que VAI ATÉ O LOCAL consertar
 * (não só na preventiva), na CIDADE de São Paulo — só a capital: nunca "Grande São Paulo" nem outras cidades.
 */
import type { MaintenancePlansDoc } from "./maintenance-plans";

/** Topo da página: rótulo, título principal (H1) e a pergunta que abre o primeiro parágrafo. */
export const MAINTENANCE_HEADER = {
  eyebrow: "Assistência técnica em São Paulo",
  h1: "Manutenção e conserto de painéis de LED",
  question: "Painel ou telão de LED com defeito?",
} as const;

/** Nome do link para a página do serviço (início, trabalhos e categorias de manutenção usam o mesmo). */
export const MAINTENANCE_LINK_LABEL = "Manutenção de painel de LED";

export const MAINTENANCE_SYMPTOMS_TITLE = "Painel de LED apagado, com linhas ou cores erradas?";

/**
 * "O que a gente conserta" — só o que o dono confirmou (pixel/LED e módulo em 30/11; fonte e receiving card em 29/11) ou que um trabalho
 * publicado mostra (trilhas: o caso P3.9).
 */
export const MAINTENANCE_REPAIRS = {
  title: "O que a gente conserta",
  text: "Telões de evento, painéis e letreiros de LED, inclusive de outra marca ou comprados em outro lugar. A avaliação diz o que o seu precisa.",
  items: [
    { title: "Pixels e LEDs apagados", text: "Troca dos LEDs com defeito no módulo." },
    { title: "Módulos", text: "Troca de módulos com defeito." },
    { title: "Trilhas e curto na placa", text: "Reconstrução de trilhas danificadas e eliminação de curto-circuito." },
    { title: "Fonte", text: "Troca da fonte de alimentação." },
    { title: "Receiving card (placa receptora)", text: "Troca e configuração." },
  ],
  shopText: "Prefere trocar a peça você mesmo?",
  shopLink: "Veja as peças na loja",
} as const;

/** Conserto no local (dono, 29/11): a mesma frase na etiqueta do topo e no cartão do reparo avulso. */
export const MAINTENANCE_ONSITE = "Conserto no local na cidade de São Paulo";

export const MAINTENANCE_PROOF = [
  { icon: "award", text: "4 anos com painéis de LED" },
  { icon: "wrench", text: MAINTENANCE_ONSITE },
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
  { title: "O painel chega", text: "Você leva ou envia — ou a Infinity busca. O frete é por sua conta e combinado antes. Só na cidade de São Paulo, a Infinity também vai até o local." },
  { title: "Diagnóstico e relatório", text: "Em poucas horas depois que o painel chega, com relatório técnico assinado por técnico em eletrônica.", badge: { icon: "file", text: "Relatório assinado" } },
  { title: "Você aprova e o reparo é feito", text: "O prazo depende da quantidade de serviço e é combinado no orçamento. 90 dias de garantia no serviço, conforme a lei.", badge: { icon: "shield", text: "90 dias de garantia" } },
] as const;

export const WARRANTY_TEXT = "90 dias de garantia no serviço, conforme a lei.";

/**
 * Título e descrição de SEO da /manutencao (`<title>` e `description` do Google). Fonte única: a página e os testes leem daqui.
 * Título e descrição trocados em 17/11/2026 (SEO da manutenção, "sim, pode aplicar" do dono): entram os termos que as pessoas buscam (conserto, telão de LED).
 * Eram: "Manutenção de LED: diagnóstico depois que o painel chega" (D-10; o prazo do diagnóstico segue dito na PÁGINA, nos passos e no JSON-LD) e uma descrição com
 * "em todas as cidades, conforme a agenda" (continua na página, na prova social). Título ABSOLUTO (a marca já está nele; sem o sufixo do layout) com 66 caracteres:
 * 6 acima do TITLE_MAX de 60 do restante da loja — decisão consciente, travada por teste (a revisão do #204 pegou 88 renderizados).
 * Descrição (até 155 caracteres): só fatos que a própria página afirma — relatório técnico e 90 dias de garantia NO SERVIÇO (nunca "garantia" solta nem "diagnóstico rápido":
 * o prazo confirmado é "poucas horas DEPOIS que o painel chega"). Título e descrição não citam a visita (o conserto no local, só na cidade de
 * São Paulo, é dito na PÁGINA), nem prazo de reparo, preço ou "7 dias".
 * 29/11/2026: "com garantia" deu lugar a "em São Paulo" no título (mesmas 66 letras; o Google corta perto de 60 e "São Paulo" aparece inteiro); a garantia segue na
 * descrição e na página. Era: "… com garantia | Infinity LED".
 * r240: o título saiu SEM " | Infinity LED" (51 caracteres): com a marca eram 66 e o Google cortava; o nome do site ele mostra à parte.
 */
export const MAINTENANCE_SEO = {
  title: "Manutenção e conserto de painel de LED em São Paulo",
  /** Título ABSOLUTO: sem isso o modelo do layout acrescentaria " | {storeDefaults.name}" e o título passaria de 60. */
  absoluteTitle: true as boolean,
  description: "Conserto de painel e telão de LED em São Paulo: pontos apagados, linhas, cores erradas. Relatório técnico e 90 dias de garantia no serviço.",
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
    { q: "Vocês atendem a minha cidade?", a: "Sim. A base é em São Paulo (SP). O conserto no local é feito só na cidade de São Paulo; nas outras cidades, você envia o painel ou a Infinity busca, com o frete por sua conta. O atendimento é conforme a disponibilidade da agenda. Conte onde está o painel quando pedir o orçamento." },
    { q: "Vocês consertam telão e letreiro de LED?", a: "Sim. A Infinity conserta telão de evento e letreiro de LED, inclusive painéis de outra marca ou comprados em outro lugar." },
    { q: "Vocês trocam fonte e receiving card?", a: "Sim: troca de fonte e troca ou configuração de receiving card, a placa receptora do painel." },
    { q: "Quero consertar eu mesmo. Vocês vendem a peça?", a: "Sim. A loja vende peças de reposição para painel de LED." },
    { q: "Preciso levar o painel?", a: "Na cidade de São Paulo, a Infinity também vai até o local para consertar. Você também pode levar ou enviar o painel. Se preferir, a Infinity busca o painel; nesse caso o frete é por sua conta e é combinado antes. Na manutenção preventiva, as formas de atendimento estão na seção dos pacotes." },
    { q: "Quanto tempo demora?", a: "O diagnóstico sai em poucas horas depois que o painel chega. O prazo do reparo depende da quantidade de serviço e vem no orçamento." },
    { q: "Tem garantia?", a: `Sim: ${WARRANTY_TEXT}` },
    { q: "O que é o relatório técnico?", a: "Um documento com o que foi encontrado no painel, assinado por técnico em eletrônica." },
    { q: "Como funciona a manutenção preventiva?", a: preventive },
    { q: "Quanto custa?", a: "Depende do defeito e do tamanho do painel. Depois da avaliação você recebe o orçamento e decide se aprova." },
    { q: "Preciso saber o nome do defeito?", a: "Não. Marque o que você vê e mande fotos; a causa é identificada no diagnóstico." },
  ];
}
