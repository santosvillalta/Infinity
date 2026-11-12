/**
 * E-mail de aviso ao dono a cada declaração ou revogação da nota fiscal à mão (S-3 do #88; docs/05-seguranca/ALERTA_NF_A_MAO_EMAIL.md): PURO.
 * Monta, no layout único da loja, o que o registro da auditoria diz. Tudo que vem do registro (responsável, motivo, máquina, usuário) é texto de
 * fora: passa por `plainLine` (uma linha, sem controle nem direção de texto, tamanho limitado) e o layout escapa. Sem contatos de Empresa no
 * rodapé (como os alertas de segurança), sem valor, segredo nem texto livre sem limite; o botão é um link fixo do próprio site.
 */
import { renderEmail, withoutContacts, type EmailBlock, type EmailBrand, type RenderedEmail } from "@/modules/notifications/email-layout";
import { brt } from "@/modules/security-alerts/alert-email";
import { plainLine } from "@/modules/security-alerts/mask";
import { storeDefaults } from "@config/store";

/** Texto do registro, de fora: sai controle, formato, separadores e invisíveis (inclui o "Hangul filler"), some o "://" (cliente de e-mail não vira link) e vira uma linha curta. */
const clean = (v: unknown, max: number) => plainLine(String(v ?? "").replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}\p{Default_Ignorable_Code_Point}]/gu, " ").replace(/:\/\//g, ": ")
  .replace(/([A-Za-z0-9])\.(?=[A-Za-z]{2,})/g, "$1·"), max);       // "www.site.com" e "site.com" também viram link em Gmail/Outlook: o ponto do domínio vira "·"
/** Máquina e usuário vão a um provedor de e-mail fora do país: só o começo e o fim no e-mail; o valor inteiro fica na auditoria. */
const ends = (v: string, start: number, end: number) => (v.length > start + end ? `${v.slice(0, start)}…${v.slice(-end)}` : v);

export type FiscalNoticeKind = "declared" | "revoked";
export type FiscalNoticeInput = {
  kind: FiscalNoticeKind; by: string; reason?: string | null;
  origem: { terminal: boolean; maquina: string; usuarioSistema: string };
  at: Date; base: string; brand?: EmailBrand;
};

const SUBJECT: Record<FiscalNoticeKind, string> = {
  declared: "Alerta de segurança: a nota fiscal à mão foi declarada",
  revoked: "Alerta de segurança: a nota fiscal à mão foi revogada (trava fiscal voltou)",
};
const TITLE: Record<FiscalNoticeKind, string> = { declared: "Nota fiscal à mão: declaração registrada", revoked: "Nota fiscal à mão: declaração revogada" };
const WHAT_HAPPENED = (when: string): Record<FiscalNoticeKind, string> => ({
  declared: `Em ${when} (horário de Brasília), alguém registrou que a nota fiscal será emitida à mão. A trava fiscal só passa a "Pronto" no Status da loja depois de as duas linhas irem para a configuração do servidor e o app reiniciar.`,
  revoked: `Em ${when} (horário de Brasília), a declaração da nota fiscal emitida à mão foi revogada. A trava fiscal volta a "Falta configurar" e a loja não deve abrir ao público até uma nova declaração.`,
});
const IF_NOT_YOU: Record<FiscalNoticeKind, string> = {
  declared: "Se foi você ou alguém de confiança, não precisa fazer nada. Se não foi você nem alguém de confiança, o registro foi feito sem a sua decisão: confira quem tem acesso ao servidor e revogue a declaração (Manual, capítulo 7).",
  revoked: "Se foi você ou alguém de confiança, não precisa fazer nada (declare de novo quando a emissão à mão voltar a valer). Se não foi você nem alguém de confiança, confira quem tem acesso ao servidor.",
};

export function buildFiscalNoticeEmail(i: FiscalNoticeInput): RenderedEmail {
  const reason = clean(i.reason, 120);
  const rows = [
    { label: "Responsável informado", value: clean(i.by, 80) || "?" },
    ...(i.kind === "revoked" && reason ? [{ label: "Motivo", value: reason }] : []),
    { label: "Como foi confirmada", value: i.origem.terminal ? "digitada num terminal (veja a máquina abaixo)" : "sem terminal (ensaio, não vale)" },
    { label: "Máquina", value: ends(clean(i.origem.maquina, 40), 3, 2) || "?" },
    { label: "Usuário do sistema", value: ends(clean(i.origem.usuarioSistema, 40), 2, 2) || "?" },
  ];
  const blocks: EmailBlock[] = [
    { kind: "p", text: WHAT_HAPPENED(brt(i.at))[i.kind] }, { kind: "facts", rows },
    // a instrução de ação vem ANTES do "só informativo" (a urgência não é diluída)
    { kind: "note", text: `${IF_NOT_YOU[i.kind]} Este aviso é só informativo: nada foi bloqueado nem alterado por ele.` },
  ];
  return renderEmail({ subject: SUBJECT[i.kind], title: TITLE[i.kind], brand: i.brand ? withoutContacts(i.brand) : undefined, blocks,
    cta: { label: "Ver o Status da loja", href: `${i.base.replace(/\/$/, "")}/admin/status` }, footer: `${storeDefaults.name} — aviso automático de segurança para a loja.` });
}
