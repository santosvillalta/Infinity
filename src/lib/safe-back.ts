import { customerAccount } from "@config/customer-account";

/** Destino pós-login: só caminhos INTERNOS conhecidos (evita open redirect). Pura (sem cookies): serve a ações e serviços. */
export function safeBack(raw: unknown): string {
  const v = typeof raw === "string" ? raw : "";
  const ok = /^\/(minha-conta(\/[\w/-]*)?|checkout|meus-pedidos|pedido\/[0-9a-f-]{36})$/i.test(v) && !v.startsWith("//");
  return ok ? v : customerAccount.paths.home;
}
