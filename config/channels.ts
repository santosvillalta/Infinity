export const channelsConfig = {
  enabled: ["site", "mercado_livre"] as const,
  /**
   * Mercado Livre — SÓ LEITURA (Etapa 20; Etapa 1 do plano docs/03-funcionalidades/MERCADO_LIVRE_INTEGRACAO.md). Push de preço/
   * estoque exige flag + confirmação explícita (Etapas 2 e 3, ainda não implementadas). Tudo novo começa DESLIGADO:
   *  - `notificationsEnabled` (§6.7): sem ele, a rota de webhook responde 200 e descarta (o `poll` cobre) — PR E1-c;
   *  - `autoRegisterSales` (D-4, §6.7): sem ele, venda do ML continua como PRÉVIA para confirmar (o dinheiro das vendas do ML
   *    nunca passa pela Infinity — §5.8);
   *  - `rateLimitPerMinute` (§5.4, M-4): teto do balde NO BANCO, compartilhado entre o app e o `worker-ml`; conservador porque o ML
   *    não publica números (§4.8) — ajustar pelo que os 429 mostrarem;
   *  - `oauthStateTtlMinutes` (§5.1): prazo do `state`/PKCE de uso único do "Conectar com o Mercado Livre";
   *  - `refreshAheadMinutes` (§5.2): renova o token quando faltar menos que isto para vencer (o access token vale 6 h — §4.2).
   */
  mercadoLivre: {
    syncPriceEnabled: false, syncStockEnabled: false, mode: "read_only" as const,
    notificationsEnabled: false, autoRegisterSales: false,
    rateLimitPerMinute: 60, oauthStateTtlMinutes: 10, refreshAheadMinutes: 30,
    /**
     * r227 M-4 (R-171): a leitura ANTIGA de anúncios/pedidos (`/items?ids=` em descontinuação e SKU de `seller_custom_field`) fica
     * DESLIGADA — botões escondidos e o serviço recusa — até o PR E1-b trocar a leitura (variações, `/items/bulk`, `SELLER_SKU`).
     */
    legacyReadEnabled: false,
    /** PR D (§22): no máximo N e-mails "Nova venda no Mercado Livre" por hora (o resto fica na tela Vendas do ML) */
    saleNoticeMaxPerHour: 20,
    /** caminho da volta do OAuth — o MESMO cadastrado no app do DevCenter (guia do dono, §13.2) */
    callbackPath: "/api/integrations/mercadolivre/callback",
  },
} as const;
