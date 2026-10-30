/**
 * Alertas de segurança por e-mail ao dono (docs/05-seguranca/ALERTAS_SEGURANCA_EMAIL.md), banco `_test`, serviços reais, remetente
 * falso. A varredura LÊ a auditoria e enfileira na fila de avisos (`notification_deliveries`); nada nos fluxos de login, estorno,
 * pagamento ou usuários chama o alerta. Cenários: uma vez só, sem e-mail do dono nada sai, enxurrada agrupada, janela,
 * provedor fora (retry, operação intacta), e-mail do dono trocado (vai aos dois), duas varreduras ao mesmo tempo, lixo na auditoria.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { randomUUID } from "node:crypto";
import { db, truncateAll } from "./setup";
import { setEmailSenderForTests } from "@/modules/notifications/notifications.service";
import { retryDeliveries } from "@/modules/notifications/deliveries.service";
import { scanSecurityAlerts } from "@/modules/security-alerts/alerts.service";
import type { EmailMessage, EmailSender } from "@/modules/notifications/ports/email-sender";

const sent: EmailMessage[] = [];
let down = false;
const fake: EmailSender = { id: "fake", isConfigured: () => true, send: async (m) => { if (down) throw new Error("provedor fora"); sent.push(m); return { id: "x" }; } };
const NOW = new Date("2026-10-15T15:00:00Z");
const min = (m: number) => new Date(NOW.getTime() + m * 60_000);
const OWNER = "dono@exemplo.com";
const UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36";

async function setOwner(v: string) {
  await db.setting.upsert({ where: { key: "notifications.owner_email" }, update: { value: v as never }, create: { key: "notifications.owner_email", value: v as never, type: "string", group: "notifications", label: "E-mail para avisos de venda" } });
}
async function setAlerts(v: string) {
  await db.setting.upsert({ where: { key: "notifications.alerts_email" }, update: { value: v as never }, create: { key: "notifications.alerts_email", value: v as never, type: "string", group: "notifications", label: "E-mail para alertas de segurança" } });
}
const audit = (action: string, at: Date, o: { actorId?: string | null; entityType?: string; entityId?: string | null; before?: unknown; after?: unknown; ip?: string | null; userAgent?: string | null } = {}) =>
  db.auditLog.create({ data: { actorType: o.actorId ? "user" : "system", actorId: o.actorId ?? null, action, entityType: o.entityType ?? "user", entityId: o.entityId ?? null, before: o.before as never, after: o.after as never, ip: o.ip ?? "203.0.113.45", userAgent: o.userAgent ?? UA, createdAt: at } });
const fails = (n: number, at: Date, email = "admin@exemplo.com") => Promise.all(Array.from({ length: n }, (_, i) => audit("auth.login.failed", new Date(at.getTime() - i * 1000), { after: { email } })));
const deliveries = () => db.notificationDelivery.findMany({ where: { entityType: "audit_log" }, orderBy: { createdAt: "asc" } });
const toOwner = () => sent.filter((m) => m.to === OWNER);

beforeAll(async () => { await truncateAll(); }, 120_000);
afterAll(async () => { setEmailSenderForTests(null); await truncateAll(); await db.$disconnect(); });
beforeEach(async () => {
  sent.length = 0; down = false; setEmailSenderForTests(fake);
  await db.notificationDelivery.deleteMany({}); await db.auditLog.deleteMany({}); await db.user.deleteMany({}); await db.setting.deleteMany({ where: { key: "notifications.alerts_email" } }); await setOwner(OWNER);
});

describe("destino e uma vez só", () => {
  it("sem e-mail do dono (vazio, marcador, inválido) nada é enfileirado nem enviado", async () => {
    for (const v of ["", "   ", "[CONFIGURAR_EMAIL_AVISOS]", "isso-nao-e-email"]) {
      await setOwner(v); await fails(6, min(-1));
      expect(await scanSecurityAlerts(NOW), v).toMatchObject({ enqueued: 0 });
      expect(await deliveries(), v).toHaveLength(0);
      expect(sent, v).toHaveLength(0);
    }
  });

  it("5 falhas de login: UM e-mail ao dono, com a identidade da loja; repetir a varredura não duplica", async () => {
    await fails(5, min(-1));
    const r = await scanSecurityAlerts(NOW);
    expect(r.enqueued).toBe(1);
    expect(toOwner()).toHaveLength(1);
    expect(toOwner()[0]!.subject).toBe("Alerta de segurança: tentativas de login erradas no painel");
    expect(toOwner()[0]!.html).toContain("#1fe07a");                         // layout único da marca
    for (let i = 0; i < 3; i++) await scanSecurityAlerts(min(i + 1));
    expect(await deliveries()).toHaveLength(1);
    expect(toOwner()).toHaveLength(1);
    expect((await deliveries())[0]).toMatchObject({ status: "sent", template: "alert_login_failures", entityType: "audit_log" });
  });

  it("4 falhas não alertam", async () => {
    await fails(4, min(-1));
    expect(await scanSecurityAlerts(NOW)).toMatchObject({ enqueued: 0 });
    expect(sent).toHaveLength(0);
  });

  it("duas varreduras AO MESMO TEMPO (dois workers): um só aviso", async () => {
    await fails(6, min(-1));
    await Promise.all([scanSecurityAlerts(NOW), scanSecurityAlerts(NOW), scanSecurityAlerts(NOW)]);
    expect(await deliveries()).toHaveLength(1);
    expect(toOwner()).toHaveLength(1);
  });
});

describe("enxurrada: agrupar, janela e contagem acumulada", () => {
  it("400 falhas → UM e-mail com a contagem; o que vier dentro da janela espera; passados 30 min sai UM e-mail só com o que veio depois", async () => {
    await db.auditLog.createMany({ data: Array.from({ length: 400 }, (_, i) => ({ actorType: "system" as const, action: "auth.login.failed", entityType: "user", after: { email: "a@exemplo.com" }, ip: "203.0.113.45", createdAt: new Date(NOW.getTime() - (i % 10) * 60_000) })) });
    await scanSecurityAlerts(NOW);
    expect(toOwner()).toHaveLength(1);
    expect(toOwner()[0]!.text).toContain("400 ocorrências");
    await db.auditLog.createMany({ data: Array.from({ length: 50 }, () => ({ actorType: "system" as const, action: "auth.login.failed", entityType: "user", after: { email: "a@exemplo.com" }, ip: "203.0.113.45", createdAt: min(8) })) });
    await scanSecurityAlerts(min(10));
    expect(toOwner()).toHaveLength(1);                                        // dentro da janela: segura
    await scanSecurityAlerts(min(31));
    expect(toOwner()).toHaveLength(2);
    expect(toOwner()[1]!.text).toContain("50 ocorrências");                  // só as de depois do aviso anterior
  });

  it("linhas de auditoria com mais de 2 h (sem aviso anterior) não viram alerta: o histórico não dispara depois de um deploy", async () => {
    await fails(8, min(-130));
    expect(await scanSecurityAlerts(NOW)).toMatchObject({ enqueued: 0 });
  });
});

describe("destino: 'notifications.alerts_email' (próprio) ou, vazio, o e-mail de avisos de venda", () => {
  const ALERTS = "alertas@exemplo.com";
  it("com e-mail de alertas: o alerta vai SÓ a ele (não ao e-mail de avisos de venda)", async () => {
    await setAlerts(ALERTS); await fails(6, min(-1));
    await scanSecurityAlerts(NOW);
    expect(sent.map((m) => m.to)).toEqual([ALERTS]);
  });
  it("e-mail de alertas vazio, marcador ou inválido: cai no e-mail de avisos de venda", async () => {
    for (const v of ["", "[CONFIGURAR_EMAIL_ALERTAS]", "isso-nao-e-email"]) {
      sent.length = 0; await db.notificationDelivery.deleteMany({}); await db.auditLog.deleteMany({});
      await setAlerts(v); await fails(6, min(-1));
      await scanSecurityAlerts(NOW);
      expect(sent.map((m) => m.to), v).toEqual([OWNER]);
    }
  });
  it("os dois vazios: nada sai", async () => {
    await setAlerts(""); await setOwner(""); await fails(6, min(-1));
    expect(await scanSecurityAlerts(NOW)).toMatchObject({ enqueued: 0, reason: "no_destination" });
    expect(sent).toHaveLength(0);
  });
  it("trocar o e-mail de alertas: o aviso de 'dados da empresa mudaram' vai ao NOVO e ao ANTERIOR (valores mascarados)", async () => {
    const admin = await db.user.create({ data: { email: "admin@exemplo.com", passwordHash: "x", name: "Eduardo" } });
    await setAlerts("invasor@mail.com");
    await audit("setting.updated", min(-1), { actorId: admin.id, entityType: "setting", entityId: "notifications.alerts_email", before: { value: ALERTS }, after: { value: "invasor@mail.com" } });
    await scanSecurityAlerts(NOW);
    expect(sent.map((m) => m.to).sort()).toEqual([ALERTS, "invasor@mail.com"].sort());
    for (const m of sent) { expect(m.text).toContain("E-mail de alertas de segurança: a***@exemplo.com → i***@mail.com"); expect(m.text + m.html).not.toMatch(/invasor@mail\.com|alertas@exemplo\.com/); }
  });
});

describe("revisão do #70 — A-1 e A-2: quem toma o painel não desvia nem cala o alarme", () => {
  const ALERTS = "alertas@exemplo.com";
  const destChange = (key: "notifications.alerts_email" | "notifications.owner_email", before: string, after: string, actorId: string, at = min(-1)) =>
    audit("setting.updated", at, { actorId, entityType: "setting", entityId: key, before: { value: before }, after: { value: after } });

  it("A-1: o campo de alertas estava VAZIO (os alertas iam ao e-mail de avisos de venda) e o atacante grava o dele: o aviso vai ao NOVO e ao destino efetivo ANTERIOR", async () => {
    const admin = await db.user.create({ data: { email: "admin@exemplo.com", passwordHash: "x", name: "Eduardo" } });
    await setAlerts("invasor@mail.com");                                       // já é o destino atual; o de avisos de venda (OWNER) segue preenchido
    await destChange("notifications.alerts_email", "", "invasor@mail.com", admin.id);
    await scanSecurityAlerts(NOW);
    expect(sent.map((m) => m.to).sort()).toEqual([OWNER, "invasor@mail.com"].sort());
    for (const m of sent) { expect(m.subject).toBe("Alerta de segurança: dados da empresa mudaram"); expect(m.text + m.html).not.toMatch(/invasor@mail\.com|dono@exemplo\.com/); }
    expect(sent.find((m) => m.to === OWNER)!.text).toMatch(/este era o e-mail de avisos/);
    await scanSecurityAlerts(min(1));
    expect(sent).toHaveLength(2);                                              // repetir não manda de novo
  });

  it("A-2: esvaziar o campo de alertas (e o de avisos de venda também está vazio): quem recebia antes recebe o aviso da limpeza — o alarme não é calado em silêncio", async () => {
    const admin = await db.user.create({ data: { email: "admin@exemplo.com", passwordHash: "x", name: "Eduardo" } });
    await setOwner(""); await setAlerts("");
    await destChange("notifications.alerts_email", ALERTS, "", admin.id);
    expect(await scanSecurityAlerts(NOW)).toMatchObject({ enqueued: 1 });
    expect(sent.map((m) => m.to)).toEqual([ALERTS]);
    expect(sent[0]!.text).toContain("E-mail de alertas de segurança: a***@exemplo.com → não configurado");
    expect(sent[0]!.text + sent[0]!.html).not.toMatch(/alertas@exemplo\.com/);
  });

  it("A-2: esvaziar o e-mail de AVISOS DE VENDA (com o de alertas vazio) também avisa o que recebia antes", async () => {
    const admin = await db.user.create({ data: { email: "admin@exemplo.com", passwordHash: "x", name: "Eduardo" } });
    await setOwner(""); await setAlerts("");
    await destChange("notifications.owner_email", OWNER, "", admin.id);
    await scanSecurityAlerts(NOW);
    expect(sent.map((m) => m.to)).toEqual([OWNER]);
  });

  it("sem destino e sem troca de destino na auditoria: nada sai (o que não é aviso da limpeza continua parado)", async () => {
    await setOwner(""); await setAlerts(""); await fails(8, min(-1));
    expect(await scanSecurityAlerts(NOW)).toMatchObject({ enqueued: 0, reason: "no_destination" });
    expect(sent).toHaveLength(0);
  });

  it("M-2: um aviso que falhou DE VEZ (sem destinatário) não gasta a janela: o evento seguinte ainda alerta", async () => {
    await db.notificationDelivery.create({ data: { eventKey: "alert:login_failures:antigo-falhou", template: "alert_login_failures", entityType: "audit_log", entityId: randomUUID(), channel: "email",
      status: "failed", lastError: "no_recipient", attempts: 1, nextAttemptAt: min(-10), createdAt: min(-10), updatedAt: min(-10) } });
    await fails(6, min(-1));
    await scanSecurityAlerts(NOW);
    expect(toOwner()).toHaveLength(1);                                         // antes: a falha de 10 min atrás segurava o tipo por 30 min
  });
});

describe("revisão do #70 — M-3, M-5, M-6", () => {
  it("M-3: uma enxurrada de login errado (5.200 linhas mais novas) não esconde a troca de papéis mais antiga; e o e-mail da enxurrada diz 'ou mais'", async () => {
    const admin = await db.user.create({ data: { email: "admin@exemplo.com", passwordHash: "x", name: "Eduardo" } });
    const maria = await db.user.create({ data: { email: "maria@exemplo.com", passwordHash: "x", name: "Maria Lima" } });
    await audit("user.roles.changed", min(-90), { actorId: admin.id, entityId: maria.id, before: { roles: ["atendimento"] }, after: { roles: ["atendimento", "admin"] } });
    await db.auditLog.createMany({ data: Array.from({ length: 5200 }, (_, i) => ({ actorType: "system" as const, action: "auth.login.failed", entityType: "user", after: { email: "a@exemplo.com" }, ip: "203.0.113.45", createdAt: new Date(NOW.getTime() - (i % 60) * 1000) })) });
    await scanSecurityAlerts(NOW);
    expect(toOwner().some((m) => /acesso de usuário do painel mudou/.test(m.subject))).toBe(true);
    const login = toOwner().find((m) => /login erradas/.test(m.subject));
    expect(login, "e-mail da enxurrada").toBeTruthy();
    expect(login!.text).toMatch(/5\.?000 ou mais/);
  }, 60_000);

  it("M-5: trocar o NOME DA LOJA alerta (o nome vai no cabeçalho de todo e-mail), mostrando antes e depois", async () => {
    const admin = await db.user.create({ data: { email: "admin@exemplo.com", passwordHash: "x", name: "Eduardo" } });
    await audit("setting.updated", min(-1), { actorId: admin.id, entityType: "setting", entityId: "store.name", before: { value: "Infinity Technology" }, after: { value: "Infinity — reembolso pelo (21) 93333-4444" } });
    await scanSecurityAlerts(NOW);
    expect(toOwner()).toHaveLength(1);
    expect(toOwner()[0]!.text).toContain("Nome da loja: Infinity Technology → Infinity");
  });

  it("M-6: 2FA ativado por alguém, usuário desativado e todas as sessões encerradas alertam, com o NOME de quem (cadastro) e nunca o e-mail", async () => {
    const admin = await db.user.create({ data: { email: "admin@exemplo.com", passwordHash: "x", name: "Eduardo" } });
    const ana = await db.user.create({ data: { email: "ana@exemplo.com", passwordHash: "x", name: "Ana Souza" } });
    await audit("auth.mfa.enabled", min(-3), { actorId: ana.id, entityId: ana.id, after: { recoveryCodes: 8 } });
    await audit("user.deactivated", min(-2), { actorId: admin.id, entityId: ana.id, before: { isActive: true }, after: { isActive: false } });
    await audit("auth.sessions.revoked_all", min(-1), { actorId: admin.id, entityType: "admin_session", after: { count: 3 } });
    await scanSecurityAlerts(NOW);
    const subjects = toOwner().map((m) => m.subject).sort();
    expect(subjects).toEqual(["Alerta de segurança: acesso de usuário do painel mudou", "Alerta de segurança: segundo fator (2FA) do painel"]);
    const all = toOwner().map((m) => m.text).join("\n");
    expect(all).toMatch(/Ana Souza/);
    expect(all).not.toMatch(/ana@exemplo\.com|admin@exemplo\.com/);
  });
});

describe("segundo fator (eventos do 2FA do painel)", () => {
  it("bloqueio por erros de código e código de recuperação usado: UM e-mail, sem código nem segredo", async () => {
    const ana = await db.user.create({ data: { email: "ana@exemplo.com", passwordHash: "x", name: "Ana Souza" } });
    await audit("auth.mfa.locked", min(-2), { actorId: ana.id, entityId: ana.id, after: { failures: 5, lockedUntil: "2026-10-15T15:15:00Z", code: "654321" } });
    await audit("auth.mfa.recovery_used", min(-1), { actorId: ana.id, entityId: ana.id, after: { recoveryCode: "ABCD-EFGH-IJKL" } });
    await scanSecurityAlerts(NOW);
    expect(toOwner()).toHaveLength(1);
    const m = toOwner()[0]!;
    expect(m.subject).toBe("Alerta de segurança: segundo fator (2FA) do painel");
    expect(m.text).toContain("Ana Souza");
    expect(m.text + m.html).not.toMatch(/654321|ABCD-EFGH|argon2/);
  });
});

describe("falha de envio nunca toca a operação", () => {
  it("provedor fora: a entrega fica `failed` (código, sem destinatário), a auditoria segue igual e o job de reenvio entrega depois, uma vez só", async () => {
    await fails(6, min(-1));
    const antes = await db.auditLog.count();
    down = true;
    await scanSecurityAlerts(NOW);
    const [d] = await deliveries();
    expect(d).toMatchObject({ status: "failed", lastError: "send_failed" });
    expect(sent).toHaveLength(0);
    expect(await db.auditLog.count()).toBe(antes);                           // a varredura NÃO escreve na auditoria nem em outra tabela de negócio
    down = false;
    expect(await retryDeliveries(min(10))).toMatchObject({ sent: 1 });
    expect(toOwner()).toHaveLength(1);
    expect(await retryDeliveries(min(20))).toMatchObject({ sent: 0 });
    expect((await deliveries())[0]).toMatchObject({ status: "sent" });
  });

  it("a varredura não altera usuários, pedidos nem configurações", async () => {
    await db.user.create({ data: { email: "equipe@exemplo.com", passwordHash: "x", name: "Equipe" } });
    await fails(6, min(-1));
    const antes = { users: await db.user.count(), orders: await db.order.count(), settings: await db.setting.findMany({ orderBy: { key: "asc" } }) };
    await scanSecurityAlerts(NOW);
    expect({ users: await db.user.count(), orders: await db.order.count(), settings: await db.setting.findMany({ orderBy: { key: "asc" } }) }).toEqual(antes);
  });
});

describe("dados da Empresa e papéis", () => {
  it("troca do WhatsApp: alerta com valores MASCARADOS, quem mudou; o número completo nunca vai", async () => {
    const admin = await db.user.create({ data: { email: "admin@exemplo.com", passwordHash: "x", name: "Eduardo" } });
    await audit("setting.updated", min(-1), { actorId: admin.id, entityType: "setting", entityId: "store.whatsapp_number", before: { value: "11911112222" }, after: { value: "21933334444" } });
    await scanSecurityAlerts(NOW);
    expect(toOwner()).toHaveLength(1);
    const m = toOwner()[0]!;
    expect(m.subject).toBe("Alerta de segurança: dados da empresa mudaram");
    expect(m.text).toContain("WhatsApp: (11) 9****-2222 → (21) 9****-4444");
    expect(m.text).toContain("Eduardo");
    expect(m.text + m.html).not.toMatch(/11911112222|21933334444/);
  });

  it("rodapé do alerta SEM os contatos de Empresa (R-121): com WhatsApp e e-mail configurados, o número novo não aparece inteiro nem como link", async () => {
    const admin = await db.user.create({ data: { email: "admin@exemplo.com", passwordHash: "x", name: "Eduardo" } });
    for (const [key, value] of [["store.whatsapp_number", "21933334444"], ["store.email", "contato@r121alerta.exemplo.com"]] as const) {
      await db.setting.upsert({ where: { key }, update: { value: value as never }, create: { key, value: value as never, type: "string", group: "store", label: key } });
    }
    try {
      await audit("setting.updated", min(-1), { actorId: admin.id, entityType: "setting", entityId: "store.whatsapp_number", before: { value: "11911112222" }, after: { value: "21933334444" } });
      await fails(6, min(-1));
      await scanSecurityAlerts(NOW);
      expect(sent.length).toBeGreaterThanOrEqual(2);                         // o de Empresa e o de login errado
      for (const m of sent) {
        expect(m.text + m.html, m.subject).not.toMatch(/wa\.me|mailto:|21933334444|\(21\) 93333-4444|contato@r121alerta/);
        expect(m.text, m.subject).not.toMatch(/WhatsApp: https|E-mail: contato/);
      }
    } finally { await db.setting.deleteMany({ where: { key: { in: ["store.whatsapp_number", "store.email"] } } }); }
  });

  it("troca do E-MAIL DE AVISOS: o alerta vai ao e-mail NOVO e ao ANTERIOR (quem tomou o painel não cala o aviso)", async () => {
    const admin = await db.user.create({ data: { email: "admin@exemplo.com", passwordHash: "x", name: "Eduardo" } });
    await setOwner("invasor@mail.com");                                      // já é o destino atual
    await audit("setting.updated", min(-1), { actorId: admin.id, entityType: "setting", entityId: "notifications.owner_email", before: { value: OWNER }, after: { value: "invasor@mail.com" } });
    await scanSecurityAlerts(NOW);
    expect(sent.map((m) => m.to).sort()).toEqual([OWNER, "invasor@mail.com"].sort());
    for (const m of sent) { expect(m.subject).toBe("Alerta de segurança: dados da empresa mudaram"); expect(m.text).toContain("E-mail de avisos: d***@exemplo.com → i***@mail.com"); expect(m.text + m.html).not.toMatch(/invasor@mail\.com|dono@exemplo\.com/); }
    await scanSecurityAlerts(min(1));
    expect(sent).toHaveLength(2);                                            // repetir não manda de novo a nenhum dos dois
  });

  it("papel de usuário mudou: nomes vêm do cadastro, papéis de → para", async () => {
    const admin = await db.user.create({ data: { email: "admin@exemplo.com", passwordHash: "x", name: "Eduardo" } });
    const maria = await db.user.create({ data: { email: "maria@exemplo.com", passwordHash: "x", name: "Maria Lima" } });
    await audit("user.roles.changed", min(-1), { actorId: admin.id, entityId: maria.id, before: { roles: ["atendimento"] }, after: { roles: ["atendimento", "admin"] } });
    await scanSecurityAlerts(NOW);
    expect(toOwner()[0]!.text).toContain("Maria Lima");
    expect(toOwner()[0]!.text).toContain("atendimento → atendimento, admin");
    expect(toOwner()[0]!.text).not.toMatch(/maria@exemplo\.com|admin@exemplo\.com/);
  });
});

describe("nada de dado sensível; auditoria com lixo", () => {
  it("campos proibidos plantados na auditoria (hash, token, user-agent cru, IP completo) nunca chegam ao e-mail", async () => {
    await Promise.all([1, 2, 3, 4, 5].map((i) => audit("auth.login.failed", min(-i), { after: { email: "admin@exemplo.com", passwordHash: "$argon2id$v=19$SEGREDO", token: "TOKEN-SECRETO" }, userAgent: UA })));
    await audit("auth.login.new_device", min(-2), { actorId: null, after: { method: "totp", code: "123456", secret: "SEGREDO-2FA" }, userAgent: UA });
    await scanSecurityAlerts(NOW);
    expect(sent.length).toBeGreaterThanOrEqual(2);
    for (const m of sent) { const all = `${m.subject}\n${m.text}\n${m.html}`; expect(all).not.toMatch(/argon2|SEGREDO|TOKEN-SECRETO|123456|Mozilla|AppleWebKit|203\.0\.113\.45|admin@exemplo\.com/); expect(all).toMatch(/203\.0\.113\.\*/); }
  });

  it("linha de auditoria com campos estranhos não derruba a varredura nem o e-mail", async () => {
    await audit("setting.updated", min(-1), { entityType: "setting", entityId: "store.address", before: 5 as never, after: "x" as never, ip: null });
    await audit("user.roles.changed", min(-2), { actorId: null, entityId: "nao-e-uuid", before: "lixo" as never, after: null });
    await expect(scanSecurityAlerts(NOW)).resolves.toBeDefined();
    expect(toOwner().length).toBeGreaterThanOrEqual(1);
  });
});
