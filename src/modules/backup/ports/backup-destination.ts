/**
 * Porta do DESTINO do backup fora do PC (R-04). Adapters em src/integrations/backup/<provedor> — o dono escolhe o serviço depois
 * (S3-compatível, Google Drive) sem mudar o resto. O destino confere a integridade do que recebeu (MD5) e recusa se chegou diferente.
 */
export type BackupObject = { key: string; bytes: number; createdAt: Date };

export interface BackupDestination {
  id: "s3" | "gdrive" | "dir";
  /** Envia o arquivo cifrado. `md5` = do arquivo inteiro; o destino recusa (erro) se o que gravou não bate. */
  put(key: string, filePath: string, info: { bytes: number; md5: Buffer }): Promise<void>;
  /** Lista os objetos sob o prefixo (para a retenção no modo `app` e para escolher o que restaurar). */
  list(prefix: string): Promise<BackupObject[]>;
  /** Baixa um objeto para um arquivo local (restauração com credencial de leitura). */
  get(key: string, outPath: string): Promise<void>;
  /** Apaga um objeto (só a retenção no modo `app` usa). */
  delete(key: string): Promise<void>;
}
