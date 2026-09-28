/** Porta de e-mail. Adapters em src/integrations/email. */
export type EmailMessage = { to: string; subject: string; html: string; text: string };
export interface EmailSender {
  id: string;
  isConfigured(): boolean;
  send(message: EmailMessage): Promise<{ id: string | null }>;
}
