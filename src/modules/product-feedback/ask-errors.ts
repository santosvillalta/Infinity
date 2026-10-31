/**
 * Mensagem de erro do envio da pergunta pública (B-4 da revisão do #171): pelo CAMPO que falhou — texto grande × página desatualizada
 * (chave do envio ou produto fora do padrão: só com página antiga ou formulário adulterado). Nunca repete o texto do cliente.
 */
import { ZodError } from "zod";
import { productQuestions as cfg } from "@config/product-feedback";

export function askErrorMessage(e: unknown): string {
  if (e instanceof ZodError && e.issues[0]?.path[0] === "body") return `Escreva a pergunta com até ${cfg.bodyMax} caracteres.`;
  return "Esta página está desatualizada. Recarregue a página e tente de novo — copie o seu texto antes, se quiser.";
}
