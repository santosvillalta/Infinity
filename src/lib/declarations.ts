/**
 * "Quem declarou" nas declarações feitas pelo ambiente do servidor (`FISCAL_MANUAL_INVOICE_DECLARED_BY`,
 * `BACKUP_PROTECTION_DECLARED_BY`) e no comando `pnpm ops:fiscal-declare` — revisão do #67, B-1: antes, qualquer texto de 3+
 * caracteres passava ("TODO", "null", "...", caractere de controle, 10.000 caracteres). Agora é um NOME: pelo menos 3 letras, até
 * 80 caracteres, sem controle/invisível, sem aspas/\/$/crase e sem marcador de modelo. Devolve o problema (texto curto, para a mensagem) ou null.
 */
export const DECLARER_MAX_LENGTH = 80;
/** Marcadores comuns de modelo/arquivo de exemplo — comparação exata, sem diferença de maiúsculas. */
const PLACEHOLDERS = new Set(["todo", "tbd", "null", "undefined", "none", "nil", "n/a", "na", "xxx", "test", "teste", "exemplo", "example",
  "change-me", "changeme", "nome", "fulano", "responsavel", "responsável", "quem",
  // revisão do #88 (S-6): o que um modelo ou um agente preencheria no lugar do nome de quem responde
  "seu nome", "nome do dono", "admin", "administrador", "agente", "claude", "robo", "robô", "bot", "sistema"]);

export function declarerProblem(v: string | undefined | null): string | null {
  const s = String(v ?? "").trim();
  if (!s) return "ausente";
  // S-6: também as "letras" invisíveis (U+3164, U+115F, U+FFA0…), que contam como letra mas não aparecem na tela
  if (/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}\p{Default_Ignorable_Code_Point}]/u.test(s)) return "com caractere de controle ou invisível";
  if (s.length > DECLARER_MAX_LENGTH) return `longo demais (máximo ${DECLARER_MAX_LENGTH} caracteres)`;
  // O nome vai para o .env.production: aspas, \, $ (o Next expande) e crase não voltam iguais e o registro não bateria.
  if (/["\\$`]/.test(s)) return "com aspas, barra invertida, $ ou crase (o .env não guarda isso igual)";
  if (PLACEHOLDERS.has(s.toLowerCase().replace(/\s+/g, " ")) || /^\[?\s*configurar/i.test(s) || /change-?me|<[^>]*>/i.test(s)
    || /^(todo|tbd|fixme)\b/i.test(s)) return "é um marcador de modelo, não um nome";
  if ((s.match(/\p{L}/gu) ?? []).length < 3) return "precisa de pelo menos 3 letras (o nome de quem responde)";
  return null;
}
