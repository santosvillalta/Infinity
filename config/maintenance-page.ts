/**
 * PÁGINA /manutencao — textos fixos, numa fonte ÚNICA: a página desenha daqui, as mensagens do WhatsApp saem daqui e o JSON-LD
 * (`Service` e `FAQPage`) também. Só VERDADES confirmadas pelo dono (docs/03-funcionalidades/TRABALHOS_E_MANUTENCAO.md §8, §8.1 e §8.2):
 * 4 anos com painel de LED; todas as cidades conforme a agenda; busca o painel com frete por conta do cliente; resposta em minutos ou
 * poucas horas; diagnóstico em poucas horas DEPOIS que o painel chega; relatório técnico assinado por técnico em eletrônica; 90 dias de
 * garantia no serviço, conforme a lei; preventiva em 3 pacotes, preço sob consulta, visita no local OU envio do painel.
 * NÃO entra (sem confirmação ou proibido): "7 dias", "certificado", diagnóstico grátis/pago, atendimento no local no REPARO avulso, % de
 * desconto, prazo de emergência, oficina, endereço, número de clientes, "mais escolhido". Texto novo aqui passa pelo dono.
 */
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

/** Pacotes da preventiva (dono, 24/10). Preço sob consulta; "Recomendado" (não "mais escolhido": sem prova). */
export const PREVENTIVE_PLANS = [
  { code: "essencial", name: "Essencial", for: "Para painel interno pequeno, como de igreja ou loja.", recommended: false,
    items: [{ icon: "cal", text: "Revisão a cada 3 meses" }] },
  { code: "profissional", name: "Profissional", for: "Para painel de fachada e outdoor.", recommended: true,
    items: [{ icon: "cal", text: "Revisão todo mês" }, { icon: "check", text: "Recalibração de cor" }, { icon: "clock", text: "Prioridade no atendimento" }] },
  { code: "total", name: "Total", for: "Para locadora, casa de show e quem não pode parar.", recommended: false,
    items: [{ icon: "cal", text: "Revisão todo mês" }, { icon: "clock", text: "Prioridade máxima no atendimento" }, { icon: "wrench", text: "Mão de obra de pequenos reparos inclusa (peças à parte)" }] },
] as const;
export const PREVENTIVE_INCLUDES = [
  "Teste de exibição completo",
  "Troca de LEDs e módulos com defeito pequeno, quando possível",
  "Medição das fontes, dos cabos e da placa de recepção",
  "Limpeza dos módulos e da ventilação",
  "Vedação e oxidação conferidas no painel externo",
  "Cópia da configuração do controlador",
  "Relatório técnico assinado, com fotos",
  "Condições especiais em reparos para quem tem contrato",
];
export const PREVENTIVE_EXCLUDES = "Peças (orçadas à parte) e danos por raio, chuva forte, batida ou vandalismo.";
export const PREVENTIVE_WAYS = [
  { icon: "wrench", title: "Visita no local", text: "A revisão é feita onde o painel está." },
  { icon: "truck", title: "Você manda o painel", text: "Ou a Infinity busca — o frete é por sua conta." },
] as const;

/** Mensagens prontas do WhatsApp (sem dado pessoal: o cliente escreve o resto). */
export const planMessage = (name: string) => `Olá! Quero uma proposta do pacote ${name} de manutenção preventiva para o meu painel de LED.`;
export const MAINTENANCE_WHATSAPP = "Olá! Quero falar sobre a manutenção do meu painel de LED.";

/** Perguntas frequentes — a MESMA lista desenha a página e monta o FAQPage do JSON-LD. Só respostas confirmadas pelo dono. */
export const MAINTENANCE_FAQ = [
  { q: "Vocês atendem a minha cidade?", a: "Sim. A Infinity atende todas as cidades, conforme a disponibilidade da agenda. Conte onde está o painel quando pedir o orçamento." },
  { q: "Preciso levar o painel?", a: "Você pode levar ou enviar. Se preferir, a Infinity busca o painel; nesse caso o frete é por sua conta e é combinado antes. Nos pacotes de manutenção preventiva também há a opção de visita no local." },
  { q: "Quanto tempo demora?", a: "O diagnóstico sai em poucas horas depois que o painel chega. O prazo do reparo depende da quantidade de serviço e vem no orçamento." },
  { q: "Tem garantia?", a: `Sim: ${WARRANTY_TEXT}` },
  { q: "O que é o relatório técnico?", a: "Um documento com o que foi encontrado no painel, assinado por técnico em eletrônica." },
  { q: "Como funciona a manutenção preventiva?", a: "São três pacotes — Essencial, Profissional e Total — com revisão a cada 3 meses ou todo mês, no local ou com o envio do painel, e relatório técnico assinado com fotos. O preço é sob consulta: peça a proposta pelo WhatsApp." },
  { q: "Quanto custa?", a: "Depende do defeito e do tamanho do painel. Depois da avaliação você recebe o orçamento e decide se aprova." },
  { q: "Preciso saber o nome do defeito?", a: "Não. Marque o que você vê e mande fotos; a causa é identificada no diagnóstico." },
];
