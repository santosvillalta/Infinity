/**
 * Porta do DESTINO do backup fora do PC (R-04). Adapters em src/integrations/backup/<provedor> — o dono escolhe o serviço depois
 * (S3-compatível, Google Drive) sem mudar o resto. O destino confere a integridade do que recebeu (MD5) e recusa se chegou diferente.
 */
/** `createdAt` = data do NOME do backup; `writtenAt` = quando o provedor gravou (revisão M-1: as duas diferentes = suspeita). */
export type BackupObject = { key: string; bytes: number; createdAt: Date; writtenAt?: Date };

export interface BackupDestination {
  id: "s3" | "gdrive" | "dir";
  /**
   * Envia o arquivo cifrado. `md5` = do arquivo inteiro; o destino recusa (erro) se o que gravou não bate. NUNCA grava por cima de um
   * nome que já existe (revisão A-1): já existe → erro.
   */
  put(key: string, filePath: string, info: { bytes: number; md5: Buffer }): Promise<void>;
  /** Lista os objetos sob o prefixo (para a retenção no modo `app` e para escolher o que restaurar). */
  list(prefix: string): Promise<BackupObject[]>;
  /** Baixa um objeto para um arquivo local (restauração com credencial de leitura). */
  get(key: string, outPath: string): Promise<void>;
  /** Apaga um objeto (só a retenção no modo `app` usa; no Google Drive vai para a lixeira — revisão M-7). */
  delete(key: string): Promise<void>;
}
