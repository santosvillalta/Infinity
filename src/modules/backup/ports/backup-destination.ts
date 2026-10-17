/**
 * Porta do DESTINO do backup fora do PC (R-04). Adapters em src/integrations/backup/<provedor> — o dono escolhe o serviço depois
 * (S3-compatível, Google Drive) sem mudar o resto. O destino confere a integridade do que recebeu (MD5) e recusa se chegou diferente.
 */
/** `createdAt` = data do NOME do backup; `writtenAt` = quando o provedor gravou (revisão M-1: as duas diferentes = suspeita). */
export type BackupObject = { key: string; bytes: number; createdAt: Date; writtenAt?: Date };
/** Uma versão de um nome no destino com versionamento (2ª conferência N-1). `latest` = a que o provedor entrega sem pedir versão. */
export type BackupObjectVersion = { versionId: string; writtenAt: Date; latest: boolean };

export interface BackupDestination {
  id: "s3" | "gdrive" | "dir";
  /**
   * Envia o arquivo cifrado. `md5` = do arquivo inteiro; o destino recusa (erro) se o que gravou não bate. O APP nunca grava por cima
   * de um nome que já existe (revisão A-1): já existe → erro. Isso não barra quem tem a credencial (2ª conferência N-1).
   */
  put(key: string, filePath: string, info: { bytes: number; md5: Buffer }): Promise<void>;
  /** Lista os objetos sob o prefixo (para a retenção no modo `app` e para escolher o que restaurar). */
  list(prefix: string): Promise<BackupObject[]>;
  /** Baixa um objeto — ou uma VERSÃO dele, onde há versões — para um arquivo local (restauração com credencial de leitura). */
  get(key: string, outPath: string, opts?: { versionId?: string }): Promise<void>;
  /** As versões de UM nome (só destinos com versionamento — S3). */
  versions?(key: string): Promise<BackupObjectVersion[]>;
  /** Apaga um objeto (só a retenção no modo `app` usa; no Google Drive vai para a lixeira — revisão M-7). */
  delete(key: string): Promise<void>;
}

/** Texto da recusa de quem não tem versões. */
export const NO_VERSIONS = (where: string) => `${where} não guarda versões dos backups — não existe --versao aqui; baixe sem ela`;
