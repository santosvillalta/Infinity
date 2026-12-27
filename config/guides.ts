/**
 * Guias para o Google (docs/03-funcionalidades/GUIAS.md): textos curtos das telas. São os do desenho aprovado e valem enquanto o dono não salvar
 * outros no painel (`settings`, chave abaixo). O texto de cada guia mora no banco (tabela `guides`).
 */
export const GUIDE_TEXTS_SETTING = "guides.texts";

export const GUIDE_IDS = {
  faixa: "00000000-0000-4000-8000-0000000000a1",
  ci: "00000000-0000-4000-8000-0000000000a2",
  passo: "00000000-0000-4000-8000-0000000000a3",
} as const;

export const GUIDE_TEXT_DEFAULTS = {
  listEyebrow: "Ajuda",
  listTitle: "Guias de painel de LED",
  listIntro: "Respostas curtas para quem tem uma tela ou um telão de LED RGB e precisa resolver um defeito ou escolher uma peça.",
  listSeoTitle: "Guias de painel de LED: defeitos e peças",
  listSeoDescription: "Guias curtos sobre tela e telão de LED RGB: faixa apagada, qual CI o módulo usa e a diferença entre P2.5, P3.9 e P4.",
  ctaTitle: "Prefere que a gente veja o seu painel?",
  ctaText: "Marque o que você vê e mande fotos. Sem nome técnico.",
  ctaButton: "Manutenção de painel de LED",
  maintenanceTitle: "Antes de pedir a avaliação",
  footerLabel: "Guias",
  answerLabel: "Resposta curta",
  readLabel: "Ler o guia",
  othersTitle: "Outros guias",
  /** Linha abaixo dos produtos da categoria. `categories` = endereço ou identificador da categoria. */
  categoryLines: [
    { categories: ["insumos-manutencao"], guideId: GUIDE_IDS.ci as string, lead: "Em dúvida sobre qual CI comprar?", link: "Veja o guia: qual CI o módulo usa" },
    { categories: ["pixels-lampadas", "folha-de-manutencao-circuit-paper"], guideId: GUIDE_IDS.passo as string, lead: "Em dúvida sobre o P do seu módulo?", link: "Veja o guia: P2.5, P3.9 e P4" },
    { categories: ["fontes", "placas-receptoras"], guideId: GUIDE_IDS.faixa as string, lead: "Faixa apagada na tela?", link: "Veja o guia antes de trocar a peça" },
  ],
};

export type GuideTexts = typeof GUIDE_TEXT_DEFAULTS;
