/** Senhas FICTÍCIAS das contas de teste (só bancos `_test`; nunca usadas fora da prévia/E2E). Sem efeitos ao importar. */
export const E2E_ACCOUNTS = {
  "ana.teste@exemplo.com": "Previa-Conta-Ana-01",
  "bruno.teste@exemplo.com": "Previa-Conta-Bruno-02",
  "carla.teste@exemplo.com": "Previa-Conta-Carla-03",
  /** 24B.3 — cenários de pós-compra (A–J) */
  "elisa.teste@exemplo.com": "Previa-Conta-Elisa-04",
  /** Etapa 25 — logística e pós-venda operacional (cenários A–N + rodadas `--fresh` do E2E) */
  "fabio.teste@exemplo.com": "Previa-Conta-Fabio-05",
} as const;
