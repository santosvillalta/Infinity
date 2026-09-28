import type { EmailMessage, EmailSender } from "@/modules/notifications/ports/email-sender";

/** Desenvolvimento: registra o e-mail no log em vez de enviar. Usado quando não há RESEND_API_KEY. */
export class ConsoleEmailSender implements EmailSender {
  id = "console";
  sent: EmailMessage[] = [];
  isConfigured() { return true; }
  async send(message: EmailMessage) {
    this.sent.push(message);
    console.info(`[e-mail:dev] para=${message.to} assunto=${message.subject}`);
    return { id: null };
  }
}
