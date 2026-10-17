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
  // 3ª conferência N3-4: nenhuma é a atual = a atual é um MARCADOR DE EXCLUSÃO (alguém "apagou" o nome); as guardadas continuam
  if (sorted.length && !sorted.some((v) => v.latest))
    return { refuse: ["A versão atual deste backup é um MARCADOR DE EXCLUSÃO — alguém apagou o nome. As versões guardadas continuam:",
      ...sorted.map(fmt), `Restaure a versão original, salvo orientação do técnico: --versao ${sorted[0]!.versionId}`].join("\n") };
  return {};
}

/** Texto da recusa quando a credencial de leitura não lista versões (3ª conferência N3-1). */
export const CANNOT_LIST_VERSIONS = "não consegui listar as VERSÕES deste backup — sem isso a versão atual pode ser a de um invasor e nada foi baixado. A credencial de leitura precisa de s3:ListBucketVersions e s3:GetObjectVersion (além de s3:GetObject e s3:ListBucket; sem Put nem Delete). Ou baixe pelo painel do provedor a versão certa (a original) e use --arquivo; ou, se o técnico já sabe qual é, use --versao <id>.";

export class SourceRefusedError extends Error { override name = "SourceRefusedError"; }

/**
 * Baixa o backup `object` do destino para `outPath`, conferindo as versões (N-1). Devolve as notas para mostrar antes do "SIM".
 * Recusa (SourceRefusedError): mais de uma versão sem `version`; a atual é um marcador de exclusão (N3-4); versão inexistente; nenhuma
 * versão com esse nome; não deu para listar as versões e não há `version` (N3-1 — nunca baixa a atual às cegas).
 */
export async function fetchBackupObject(d: BackupDestination, object: string, version: string | undefined, outPath: string): Promise<string[]> {
  const notes: string[] = [];
  let writtenAt: Date | undefined; let versionId: string | undefined;
  if (d.versions) {
    let vs: BackupObjectVersion[] | null = null;
    try { vs = await d.versions(object); }
    catch {
      if (!version) throw new SourceRefusedError(CANNOT_LIST_VERSIONS.charAt(0).toUpperCase() + CANNOT_LIST_VERSIONS.slice(1));
      notes.push("ATENÇÃO: não consegui listar as VERSÕES deste backup (a credencial de leitura precisa de s3:ListBucketVersions) — segui com a versão que você pediu; confira no painel do provedor que ela é a original.");
    }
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
