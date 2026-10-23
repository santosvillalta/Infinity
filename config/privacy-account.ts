/**
 * LGPD, PR-L3 — "Seus dados e privacidade" em Minha conta (docs/05-seguranca/R-08_LGPD_DIREITOS_DO_TITULAR.md §15). Prazos e limites
 * num lugar só. Os códigos seguem os de `config/customer-account.ts` (`code`: 6 dígitos, 10 min, 5 tentativas, tetos do R-88).
 */
export const privacyAccount = {
  /** D-4 (decisão do dono, 19/10/2026): a exclusão espera 7 dias, com link para cancelar */
  deletion: { graceDays: 7, confirmWord: "EXCLUIR", jobBatch: 10 },
  /** "Baixar meus dados": por conta, contado na auditoria (sobrevive a reinício) */
  download: { perDay: 3, operator: "titular (Minha conta)" },
  emailChange: {
    /** a troca pendente (os dois códigos) vence em */
    ttlMinutes: 15,
    /** o "não fui eu" do e-mail antigo vale por; o e-mail antigo fica guardado só nesse prazo */
    revertDays: 7,
    /** depois de uma troca concluída, outra só depois de */
    cooldownHours: 24,
    /** pedidos de troca por conta (em memória, por processo; os tetos de código do R-88 são no banco) */
    requestsPerWindow: { max: 3, windowMs: 15 * 60_000 },
  },
  paths: { page: "/minha-conta/privacidade", cancelDeletion: "/conta/cancelar-exclusao", revertEmail: "/conta/nao-fui-eu" },
} as const;
