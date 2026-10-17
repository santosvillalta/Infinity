/**
 * De onde vem o backup a restaurar (R-04, 2ª conferência N-1). O `If-None-Match` só impede o PRÓPRIO app de gravar por cima; quem
 * invadir o servidor envia sem ele e, com versionamento no bucket, grava uma VERSÃO NOVA com o mesmo nome. Como o app nunca grava duas
 * vezes o mesmo nome, mais de uma versão é suspeita: a restauração mostra as versões e só segue com `--versao` escolhida.
 */
import type { BackupDestination, BackupObjectVersion } from "./ports/backup-destination";
import { parseBackupKey } from "./retention";

/** O envio termina minutos depois da hora do nome; mais que isso entre o nome e a gravação do provedor = suspeita. */
export const WRITTEN_AT_TOLERANCE_MS = 6 * 3_600_000;

export function writtenAtWarning(objectKey: string, writtenAt?: Date): string | null {
  const named = parseBackupKey(objectKey);
  if (!named || !writtenAt || Math.abs(named.getTime() - writtenAt.getTime()) <= WRITTEN_AT_TOLERANCE_MS) return null;
  return "ATENÇÃO: a data do NOME e a data de GRAVAÇÃO do provedor diferem em mais de 6 horas — pode ser um backup forjado ou gravado por cima. Confira as versões no painel do provedor antes de seguir.";
}

const fmt = (v: BackupObjectVersion) => `  ${v.versionId} — gravada em ${v.writtenAt.toISOString()}${v.latest ? " (a ATUAL)" : ""}`;

/** Qual versão baixar. `refuse` = não seguir (texto para o técnico). Versões em qualquer ordem. */
export function versionChoice(versions: BackupObjectVersion[], requested?: string): { versionId?: string; refuse?: string } {
  const sorted = [...versions].sort((a, b) => a.writtenAt.getTime() - b.writtenAt.getTime());
  if (requested) {
    if (!sorted.some((v) => v.versionId === requested))
      return { refuse: `A versão pedida não existe para este backup. Versões:\n${sorted.map(fmt).join("\n")}` };
    return { versionId: requested };
  }
  if (sorted.length > 1)
    return { refuse: [`Este backup tem ${sorted.length} versões — a loja nunca grava duas vezes o mesmo nome, então a versão atual pode ser de um invasor:`,
      ...sorted.map(fmt),
      `Restaure a versão MAIS ANTIGA (a original), salvo orientação do técnico: --versao ${sorted[0]!.versionId}`].join("\n") };
  return {};
}

export class SourceRefusedError extends Error { override name = "SourceRefusedError"; }

/**
 * Baixa o backup `object` do destino para `outPath`, conferindo as versões (N-1). Devolve as notas para mostrar antes do "SIM".
 * Recusa (SourceRefusedError): mais de uma versão sem `version`; versão inexistente; nenhuma versão com esse nome.
 */
export async function fetchBackupObject(d: BackupDestination, object: string, version: string | undefined, outPath: string): Promise<string[]> {
  const notes: string[] = [];
  let writtenAt: Date | undefined; let versionId: string | undefined;
  if (d.versions) {
    let vs: BackupObjectVersion[] | null = null;
    try { vs = await d.versions(object); }
    catch { notes.push("ATENÇÃO: não consegui listar as VERSÕES deste backup (a credencial de leitura precisa poder listar versões) — confira no painel do provedor se o nome tem mais de uma versão antes de seguir."); }
    if (vs) {
      if (!vs.length) throw new SourceRefusedError("Backup não encontrado no destino (nenhuma versão com esse nome).");
      const c = versionChoice(vs, version);
      if (c.refuse) throw new SourceRefusedError(c.refuse);
      versionId = c.versionId;
      writtenAt = (versionId ? vs.find((v) => v.versionId === versionId) : vs.find((v) => v.latest) ?? vs[vs.length - 1])?.writtenAt;
      if (versionId) notes.push(`Versão escolhida: ${versionId}`);
    }
  }
  writtenAt ??= (await d.list(object)).find((o) => o.key === object)?.writtenAt;
  // a versão pedida vale SEMPRE: sem a lista (falta de permissão) ela vai direto ao provedor; destino sem versões recusa no get()
  const requested = versionId ?? (version || undefined);
  await d.get(object, outPath, requested ? { versionId: requested } : {});
  if (writtenAt) {
    notes.push(`Gravado pelo provedor em: ${writtenAt.toISOString()}`);
    const w = writtenAtWarning(object, writtenAt); if (w) notes.push(w);
  }
  return notes;
}
