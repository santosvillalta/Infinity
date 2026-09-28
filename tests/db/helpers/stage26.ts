/**
 * Fábrica da Etapa 26 (banco `_test`): usuários de equipe REAIS (a mensagem da equipe referencia `users`), remetentes de
 * e-mail de teste (registra / falha) e utilitários de arquivo. Nada aqui roda fora de teste.
 */
import { randomUUID } from "node:crypto";
import { db } from "../setup";
import { roles, type Permission } from "@config/roles";
import type { SessionUser } from "@/modules/auth/rbac";
import type { EmailMessage, EmailSender } from "@/modules/notifications/ports/email-sender";

export async function staffUser(roleCode: keyof typeof roles, email: string, name: string): Promise<SessionUser> {
  const role = await db.role.findUniqueOrThrow({ where: { code: roleCode } });
  const u = await db.user.create({ data: { email, name, passwordHash: "x" } });
  await db.userRole.create({ data: { userId: u.id, roleId: role.id } });
  return { id: u.id, email, name, roles: [roleCode], permissions: [...roles[roleCode]] as Permission[] };
}
/** Usuário sintético só com as permissões dadas (não precisa existir no banco se não escrever mensagem). */
export const withPerms = (perms: Permission[]): SessionUser => ({ id: randomUUID(), email: "p@x", name: "Perm", roles: [], permissions: perms });

export class RecordingSender implements EmailSender {
  id = "teste"; sent: EmailMessage[] = []; fail = false;
  isConfigured() { return true; }
  async send(m: EmailMessage) { if (this.fail) throw new Error("provedor fora"); this.sent.push(m); return { id: `t-${this.sent.length}` }; }
}
export class ConsoleLikeSender implements EmailSender {
  id = "console"; calls = 0;
  isConfigured() { return true; }
  async send() { this.calls++; return { id: null }; }
}

const seg = (m: number, p: Buffer) => { const h = Buffer.alloc(4); h[0] = 0xff; h[1] = m; h.writeUInt16BE(p.length + 2, 2); return Buffer.concat([h, p]); };
/** JPEG mínimo com EXIF/GPS (deve sair sem) */
export const JPEG = Buffer.concat([Buffer.from([0xff, 0xd8]), seg(0xe0, Buffer.from("JFIF\0\x01\x01", "latin1")), seg(0xe1, Buffer.from("Exif\0\0GPS-23.55,-46.63", "latin1")),
  seg(0xda, Buffer.from([1, 2, 3])), Buffer.from([0x11, 0x22]), Buffer.from([0xff, 0xd9])]);
/** PDF mínimo e simples */
export const PDF = Buffer.from("%PDF-1.4\n1 0 obj << /Type /Catalog /Pages 2 0 R >> endobj\n2 0 obj << /Type /Pages /Kids [] /Count 0 >> endobj\ntrailer << /Root 1 0 R >>\n%%EOF\n", "latin1");
/** PDF com JavaScript (conteúdo ativo — deve ser recusado) */
export const PDF_JS = Buffer.from("%PDF-1.4\n1 0 obj << /Type /Catalog /OpenAction 3 0 R >> endobj\n3 0 obj << /S /JavaScript /JS (app.alert(1)) >> endobj\ntrailer << /Root 1 0 R >>\n%%EOF\n", "latin1");
