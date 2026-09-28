/**
 * Porta de armazenamento PRIVADO (24A.4): arquivos enviados por clientes (fotos de manutenção).
 * Diferente de `FileStorage` (imagens públicas de produto): aqui não existe URL pública — a leitura passa
 * sempre pelo servidor, depois de checar permissão. Adapters em src/integrations/storage.
 */
export interface PrivateFileStorage {
  id: "local-private";
  /** `key` é gerada pelo servidor (ex.: maintenance/<uuid>/<uuid>.jpg); nunca vem do cliente. */
  put(key: string, body: Buffer): Promise<void>;
  get(key: string): Promise<Buffer | null>;
  delete(key: string): Promise<void>;
}
