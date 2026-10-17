/**
 * Caixa de saída LOCAL (desenvolvimento/prévia/E2E): grava cada e-mail como arquivo em `storage/dev-outbox/` em vez de
 * enviar — permite ler o código de acesso sem serviço externo e sem imprimir código/e-mail no log.
 * Recusada em produção. `storage/` está fora do git, do Docker e do pacote exportado.
 */
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { assertNotProductionRuntime } from "@/lib/runtime-guard";
import type { EmailMessage, EmailSender } from "@/modules/notifications/ports/email-sender";

export const OUTBOX_DIR = path.resolve("storage/dev-outbox");

export class OutboxEmailSender implements EmailSender {
  id = "outbox";
  constructor() { assertNotProductionRuntime("OutboxEmailSender"); }
  isConfigured() { return true; }
  async send(message: EmailMessage) {
    mkdirSync(OUTBOX_DIR, { recursive: true });
    const id = `${Date.now()}-${crypto.randomUUID().slice(0, 8)}`;
    writeFileSync(path.join(OUTBOX_DIR, `${id}.json`), JSON.stringify({ id, at: new Date().toISOString(), ...message }), { flag: "wx" });
    return { id };
  }
}

/** Uma mensagem pelo id (`<epoch>-<8 hex>`; qualquer outro formato → `null`: nunca monta caminho de arquivo com texto de fora). */
export function readOutboxMessage(id: string): (EmailMessage & { id: string; at: string }) | null {
  assertNotProductionRuntime("readOutboxMessage");
  if (!/^\d+-[0-9a-f]{8}$/.test(id)) return null;
  try { return JSON.parse(readFileSync(path.join(OUTBOX_DIR, `${id}.json`), "utf8")); } catch { return null; }
}

/** Últimas mensagens (mais novas primeiro) — só para a página de desenvolvimento e para os testes. */
export function readOutbox(limit = 20): (EmailMessage & { id: string; at: string })[] {
  assertNotProductionRuntime("readOutbox");
  let files: string[] = [];
  try { files = readdirSync(OUTBOX_DIR).filter((f) => f.endsWith(".json")).sort().reverse().slice(0, limit); } catch { return []; }
  return files.map((f) => JSON.parse(readFileSync(path.join(OUTBOX_DIR, f), "utf8")));
}
