/**
 * Conta do cliente (24B.2). Separada do painel: outra tabela (`customers`), outra sessão (`customer_sessions`),
 * outro cookie. Todos os tempos/limites ficam aqui. Limitadores em memória: por processo (compartilhar antes de escalar).
 */
export const customerAccount = {
  session: {
    cookie: "infinity_conta",
    ttlDays: 30,
    /** grava `last_seen_at` no máximo nesse intervalo (evita escrita a cada página) */
    touchEveryMinutes: 10,
  },
  /** senha do cliente: comprimento acima de regras de composição (frases são bem-vindas); ver password-policy.ts */
  password: { minLength: 10, maxLength: 128 },
  /** confirmação de e-mail: o código só vale no navegador que provou a senha (cookie httpOnly com token aleatório) */
  confirmation: { cookie: "infinity_confirmacao", ttlMinutes: 60 },
  /**
   * R-71 — pedidos que ESTE navegador pode abrir sem conta (criados aqui ou comprovados pelo código da consulta). Cada
   * entrada do cookie httpOnly é uma permissão assinada no servidor (HMAC) e com prazo; o UUID sozinho não vale nada.
   */
  orderAccess: { cookie: "infinity_orders", ttlDays: 90, maxOrders: 20 },
  /** "Entrar com o Google": cookie do state/nonce/PKCE (assinado, uso único), prazo da ida e volta e tempo-limite da troca */
  google: { stateCookie: "infinity_google", stateTtlMinutes: 10, timeoutMs: 8_000, redirectPath: "/entrar/google/retorno",
    /** M-1 (LOGIN_GOOGLE.md §10): comprovante do código `login` (conta existente fora do Gmail), só nas rotas do Google */
    codeCookie: "infinity_google_codigo", codePath: "/entrar/google/codigo" },
  code: {
    length: 6,
    ttlMinutes: 10,
    maxAttempts: 5,
    /**
     * R-88 (decisão do dono, 10/10/2026): tentativas ERRADAS por e-mail e finalidade numa janela móvel, somadas no banco
     * (`access_code_failures`, só o HMAC do e-mail) e contadas igual para qualquer e-mail digitado. No teto, nenhum código
     * vale até a janela acabar, nem o certo. Ver docs/05-seguranca/R-88_TETO_TENTATIVAS_CODIGO.md.
     */
    maxWrongPerWindow: 10,
    capWindowHours: 24,
    /** R-88: códigos emitidos por endereço (todas as finalidades) na mesma janela; nas telas neutras, acima disso não emite. */
    maxIssuedPerWindow: 20,
  },
  rate: {
    /** pedir código de consulta de pedido: por IP e por e-mail (o por e-mail também serve de "aguarde para reenviar").
     *  Por IP é mais folgado: clientes B2B costumam sair vários pelo mesmo IP (NAT); o por e-mail protege cada caixa de entrada. */
    requestPerIp: { max: 20, windowMs: 15 * 60_000 },
    requestPerEmail: { max: 3, windowMs: 15 * 60_000 },
    /** validar código (confirmação, redefinição, consulta): por IP, além do limite de tentativas gravado em cada código */
    verifyPerIp: { max: 30, windowMs: 15 * 60_000 },
    /** login com senha: força bruta numa conta a partir de um IP; credential stuffing (muitas contas, um IP);
     *  força bruta distribuída numa conta (vários IPs). O por e-mail é folgado para um atacante não trancar o dono. */
    loginPerIpEmail: { max: 10, windowMs: 15 * 60_000 },
    loginPerIp: { max: 50, windowMs: 15 * 60_000 },
    loginPerEmail: { max: 30, windowMs: 15 * 60_000 },
    /** cadastro: por IP (cada cadastro custa um Argon2id e um e-mail) e por e-mail */
    signupPerIp: { max: 10, windowMs: 60 * 60_000 },
    signupPerEmail: { max: 3, windowMs: 15 * 60_000 },
    /** reenviar confirmação: por e-mail */
    resendPerEmail: { max: 3, windowMs: 15 * 60_000 },
    /** "esqueci minha senha": por IP e por e-mail */
    resetPerIp: { max: 20, windowMs: 15 * 60_000 },
    resetPerEmail: { max: 3, windowMs: 15 * 60_000 },
    /** trocar senha logado (cada tentativa confere a senha atual) */
    passwordChangePerCustomer: { max: 10, windowMs: 15 * 60_000 },
    /** alterar dados/endereços */
    profilePerCustomer: { max: 30, windowMs: 10 * 60_000 },
    /** SEC-01: aceitar/recusar orçamento — por IP e por orçamento (folgado: o dono pode errar, recarregar, usar 2 abas) */
    quoteRespondPerIp: { max: 30, windowMs: 15 * 60_000 },
    /** "Entrar com o Google": início e volta, por IP */
    googlePerIp: { max: 30, windowMs: 15 * 60_000 },
    quoteRespondPerQuote: { max: 10, windowMs: 15 * 60_000 },
  },
  /**
   * SEC-01 — consulta de orçamento sem conta. Pedir/validar o código usa os MESMOS limites e o mesmo código da consulta
   * de pedido (`rate.request*`, `rate.verifyPerIp`, `code`). Depois do código certo, ESTE navegador recebe uma permissão
   * assinada (HMAC no servidor) e com prazo, por orçamento, num cookie httpOnly. Nada de e-mail na URL nem no cookie.
   */
  quoteAccess: { cookie: "infinity_orcamentos", ttlHours: 24, maxQuotes: 10 },
  /**
   * SEC-01B — consulta SÓ pelo e-mail: código `quote_list` → sessão de consulta no banco (token aleatório só neste cookie
   * httpOnly; no banco o SHA-256). Libera os orçamentos cujo e-mail atual é o da sessão. Revogável ("Sair") e com prazo.
   */
  quoteViewer: { cookie: "infinity_orcamentos_sessao", ttlHours: 24, listLimit: 50 },
  orders: { pageSize: 10 },
  paths: {
    login: "/entrar", signup: "/criar-conta", confirm: "/confirmar-email", forgot: "/esqueci-minha-senha", reset: "/redefinir-senha",
    home: "/minha-conta", orders: "/minha-conta/pedidos", quotes: "/minha-conta/orcamentos", profile: "/minha-conta/dados", security: "/minha-conta/seguranca",
  },
} as const;

/** Login social: "Entrar com o Google" liga pela chave `CUSTOMER_GOOGLE_SIGNIN` + credenciais (config/env.ts) — `googleSignInAvailable()`. */
