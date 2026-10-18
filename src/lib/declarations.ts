/**
 * "Quem declarou" nas declarações feitas pelo ambiente do servidor (`FISCAL_MANUAL_INVOICE_DECLARED_BY`,
 * `BACKUP_PROTECTION_DECLARED_BY`) e no comando `pnpm ops:fiscal-declare` — revisão do #67, B-1: antes, qualquer texto de 3+
 * caracteres passava ("TODO", "null", "...", caractere de controle, 10.000 caracteres). Agora é um NOME: pelo menos 3 letras, até
 * 80 caracteres, sem controle/invisível, sem aspas/\/$/crase e sem marcador de modelo. Devolve o problema (texto curto, para a mensagem) ou null.
 */
export const DECLARER_MAX_LENGTH = 80;
/** Marcadores comuns de modelo/arquivo de exemplo — comparação exata, sem diferença de maiúsculas. */
const PLACEHOLDERS = new Set(["todo", "tbd", "null", "undefined", "none", "nil", "n/a", "na", "xxx", "test", "teste", "exemplo", "example",
  "change-me", "changeme", "nome", "fulano", "responsavel", "responsável", "quem"]);

export function declarerProblem(v: string | undefined | null): string | null {
  const s = String(v ?? "").trim();
  if (!s) return "ausente";
  if (/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/u.test(s)) return "com caractere de controle ou invisível";
  if (s.length > DECLARER_MAX_LENGTH) return `longo demais (máximo ${DECLARER_MAX_LENGTH} caracteres)`;
  // O nome vai para o .env.production: aspas, \, $ (o Next expande) e crase não voltam iguais e o registro não bateria.
  if (/["\\$`]/.test(s)) return "com aspas, barra invertida, $ ou crase (o .env não guarda isso igual)";
  if (PLACEHOLDERS.has(s.toLowerCase()) || /^\[?\s*configurar/i.test(s) || /change-?me|<[^>]*>/i.test(s)) return "é um marcador de modelo, não um nome";
  if ((s.match(/\p{L}/gu) ?? []).length < 3) return "precisa de pelo menos 3 letras (o nome de quem responde)";
  return null;
}
