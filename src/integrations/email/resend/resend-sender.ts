import { env } from "@config/env";
import type { EmailMessage, EmailSender } from "@/modules/notifications/ports/email-sender";

/** Resend (HTTP). Sem RESEND_API_KEY o adapter fica inativo e o serviço cai no console (dev). */
export class ResendEmailSender implements EmailSender {
  id = "resend";
  constructor(private readonly apiKey = env.RESEND_API_KEY, private readonly from = env.EMAIL_FROM, private readonly fetchImpl: typeof fetch = fetch) {}
  isConfigured() { return !!this.apiKey; }
  async send(message: EmailMessage) {
    if (!this.apiKey) throw new Error("Resend não configurado");
    const res = await this.fetchImpl("https://api.resend.com/emails", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${this.apiKey}`, ...(message.idempotencyKey ? { "Idempotency-Key": message.idempotencyKey } : {}) },
      body: JSON.stringify({ from: this.from, to: [message.to], subject: message.subject, html: message.html, text: message.text, ...(message.headers ? { headers: message.headers } : {}) }),
    });
    const body = (await res.json().catch(() => null)) as { id?: string } | null;
    if (!res.ok) throw new Error(`Resend ${res.status}`);
    return { id: body?.id ?? null };
  }
}
