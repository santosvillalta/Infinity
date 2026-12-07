/**
 * Contas de EQUIPE fictícias do E2E (26C.2 — fonte única; antes a senha estava repetida em 7 specs). O admin vem do seed
 * (`SEED_ADMIN_PASSWORD` do `reset.sh`); o operador de estoque é criado por `prepare-db.ts`. Só bancos `_test`.
 */
export const E2E_STAFF = {
  admin: { email: "admin@infinity.local", password: "dev-only-change-me" },
  estoque: { email: "estoque@e2e.local", password: "e2e-estoque-123" },
  // 26C.3: papel Atendimento (decide pós-venda, NUNCA executa/verifica estorno) — prova de RBAC na tela
  atendimento: { email: "atendimento@e2e.local", password: "e2e-atendimento-123" },
  // B1 (R-125): pessoa da prova de sessão — troca a PRÓPRIA senha no teste (por isso é só dela; papel Atendimento)
  sessao: { email: "sessao@e2e.local", password: "e2e-sessao-123456" },
  // B1 (R-02): administrador SEM 2FA no início — tests/e2e/admin-2fa.spec.ts faz a ativação obrigatória, o login com código e a recuperação
  admin2fa: { email: "admin2fa@e2e.local", password: "e2e-admin2fa-123456" },
} as const;

/**
 * B1 (R-02): segredos TOTP de TESTE da equipe do E2E — o 2FA é obrigatório para toda a equipe com ação crítica (revisão do #69,
 * P-1: Administrador, Estoque, Atendimento…). `prepare-db.ts` grava cada um cifrado; `tests/e2e/helpers/staff-login.ts` calcula
 * o código. O `admin2fa` fica de fora de propósito (nasce SEM 2FA para o spec da ativação). Só bancos `_test`; nunca fora do E2E.
 */
export const E2E_TOTP: Record<string, string> = {
  "admin@infinity.local": "JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP",
  "estoque@e2e.local": "KRSXG5CTMVRXEZLUKRSXG5CTMVRXEZLU",
  "atendimento@e2e.local": "MFRGGZDFMZTWQ2LKNNWG23TPOBYXE43U",
  "sessao@e2e.local": "GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ",
};

/** Senhas FICTÍCIAS das contas de teste (só bancos `_test`; nunca usadas fora da prévia/E2E). Sem efeitos ao importar. */
export const E2E_ACCOUNTS = {
  "ana.teste@exemplo.com": "Previa-Conta-Ana-01",
  "bruno.teste@exemplo.com": "Previa-Conta-Bruno-02",
  "carla.teste@exemplo.com": "Previa-Conta-Carla-03",
  /** Arq 45 / r243 M1 — um único pedido, ENTREGUE: a visão geral mostra o "Último pedido" (usado pelo e2e de largura da conta no celular) */
  "dora.teste@exemplo.com": "Previa-Conta-Dora-06",
  /** 24B.3 — cenários de pós-compra (A–J) */
  "elisa.teste@exemplo.com": "Previa-Conta-Elisa-04",
  /** Etapa 25 — logística e pós-venda operacional (cenários A–N + rodadas `--fresh` do E2E) */
  "fabio.teste@exemplo.com": "Previa-Conta-Fabio-05",
} as const;
