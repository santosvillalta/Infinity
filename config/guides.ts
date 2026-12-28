/**
 * Guias para o Google (docs/03-funcionalidades/GUIAS.md): textos curtos das telas. São os do desenho aprovado e valem enquanto o dono não salvar
 * outros no painel (`settings`, chave abaixo). O texto de cada guia mora no banco (tabela `guides`).
 */
export const GUIDE_TEXTS_SETTING = "guides.texts";

/** Limites do guia (uma fonte só: validação e editor). Apertar um limite tira do ar o guia publicado que passar dele. */
export const guideLimits = {
  guides: 50, slug: 80, crumb: 40, title: 90, cardSummary: 200, seoTitle: 60, seoDescription: 155, answer: 500, blocks: 40,
  heading: 120, paragraph: 1200, item: 500, items: 20, tableHead: 60, tableCell: 300, columns: 6, rows: 15,
  noticeText: 500, noticeItems: 10, buttonLabel: 60, links: 12, caption: 160, figureLabel: 20, checks: 10,
} as const;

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
