/**
 * Campo "E-mail para alertas de segurança" da tela Empresa (docs/05-seguranca/ALERTAS_SEGURANCA_EMAIL.md §2). Fica no módulo dos
 * alertas (não em `store-settings`) para o PR não colidir com o aviso de venda (#64), que também mexe na tela Empresa.
 * `settings.write` + auditoria pelo `updateSetting` — por isso trocar o destino também gera o alerta de "dados da Empresa mudaram"
 * (enviado ao e-mail NOVO e ao destino efetivo ANTERIOR). Vazio = os alertas vão para o e-mail de avisos de venda; esvaziar o ÚNICO
 * destino é recusado (o alarme não se desliga em um clique); os dois vazios = a prontidão BLOQUEIA em produção.
 */
import { z } from "zod";
import { db } from "@/lib/db";
import { requirePermission, type SessionUser } from "@/modules/auth/rbac";
import { updateSetting } from "@/modules/settings/settings.service";
import { ValidationError } from "@/lib/errors";
import { alertConfig } from "@config/security-alerts";
import { ownerDestination } from "./alerts.service";
import { isSimpleEmail } from "@/modules/notifications/email-layout";

const KEY = alertConfig.settings.alertsEmail;
const ROW = { key: KEY, value: "", type: "string" as const, group: "notifications", label: "E-mail para alertas de segurança" };
const real = (v: unknown) => (typeof v === "string" && v.trim() !== "" && !v.startsWith("[CONFIGURAR") ? v.trim() : "");

export async function getAlertSettings(user: SessionUser) {
  requirePermission(user, "settings.write");
  return { email: real((await db.setting.findUnique({ where: { key: KEY } }))?.value) };
}

const schema = z.object({ email: z.string().trim().max(120).default("").refine((v) => !v || isSimpleEmail(v), "E-mail inválido (use só o endereço, ex.: seguranca@suaempresa.com.br).") });

/** Salva o campo (auditado). Banco existente sem a chave: cria antes (só o que falta — o seed faz igual). */
export async function updateAlertSettings(user: SessionUser, raw: unknown) {
  requirePermission(user, "settings.write");
  const input = schema.parse(raw);
  await db.setting.upsert({ where: { key: KEY }, update: {}, create: { ...ROW, value: ROW.value as never } });
  const atual = (await getAlertSettings(user)).email;
  const novo = input.email.toLowerCase();
  if (novo === atual.toLowerCase()) return { changed: [] as string[] };
  // A-2 da revisão do #70: esvaziar o ÚNICO destino desliga o alarme em um clique (e quem tomou o painel faria isso primeiro). Só se
  // esvazia o campo quando o e-mail de avisos de venda já pode receber os alertas.
  if (!novo && atual && !(await ownerDestination()))
    throw new ValidationError("Este é o único e-mail que recebe os alertas de segurança. Para não deixar a loja sem alerta, preencha antes o “E-mail para avisos de venda” ou troque por outro endereço.", "email");
  await updateSetting(user, KEY, novo);
  return { changed: ["e-mail para alertas de segurança"] };
}
