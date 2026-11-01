/**
 * Dados públicos da empresa para o Google (JSON-LD `Organization` no rodapé de todas as páginas) — ajustes que o DONO decide, revisados em PR
 * (mudar link oficial é dado sensível: um perfil falso em `sameAs` seria golpe em nome da loja; por isso não há tela, só este arquivo).
 * As configurações `seo.*` do painel (`seo.locality`, `seo.region`, `seo.areas_served`, `seo.same_as`), quando existirem e forem reais, valem MAIS que isto.
 * Plano e decisões do dono: docs/03-funcionalidades/SEO_PLANO.md §5.1 e §5.2.
 */
export type SeoBusiness = {
  /**
   * Publicar a RUA (`store.address` do painel) no dado estruturado e permitir `LocalBusiness`? Decisão do dono (chat, 01/11/2026): o endereço é a casa dele e
   * ele aceitou que fique público ("pode ser o endereço da minha casa mesmo") → `true`. Com `true` e cidade informada a empresa sai como `LocalBusiness`;
   * com `false` sai como `Organization` (loja virtual), sem a rua. Para voltar atrás: `false` numa linha (o Google leva semanas para esquecer o que já leu).
   */
  publishStreetAddress: boolean;
  /** Cidade e UF (o dono autorizou mostrar: São Paulo/SP, 01/11/2026). */
  locality: string | null; region: string | null;
  /** Onde atende (`areaServed`): manutenção em qualquer cidade do Brasil, polo principal em São Paulo (dono, 01/11/2026). */
  areasServed: readonly string[];
  /** Links oficiais https (dono, 01/11/2026): Instagram e a loja no Mercado Livre. Sem parâmetros de rastreio. */
  sameAs: readonly string[];
};

export const seoBusiness: SeoBusiness = {
  publishStreetAddress: true,
  locality: "São Paulo",
  region: "SP",
  areasServed: ["Brasil"],
  sameAs: ["https://www.instagram.com/led_infinity", "https://lista.mercadolivre.com.br/_CustId_2966784249"],
};
