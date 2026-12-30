/** Porta de e-mail. Adapters em src/integrations/email. */
/** `headers`: cabeçalhos extras (ex.: `List-Unsubscribe` do convite para avaliar, RFC 8058). Só o que a loja define — nunca texto de fora. */
/** `idempotencyKey`: o provedor que aceitar (Resend) não envia de novo a mesma chave+conteúdo por 24 h (R-241 B-1). */
export type EmailMessage = { to: string; subject: string; html: string; text: string; headers?: Record<string, string>; idempotencyKey?: string };
export interface EmailSender {
  id: string;
  isConfigured(): boolean;
  send(message: EmailMessage): Promise<{ id: string | null }>;
}
