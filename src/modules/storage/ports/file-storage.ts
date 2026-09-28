/** Porta de armazenamento de arquivos (imagens de produto etc.). Adapters em src/integrations/storage. */
export interface FileStorage {
  id: "local" | "s3";
  /** Grava e devolve a URL pública. `key` é o caminho lógico (ex.: products/<id>/<uuid>.jpg). */
  put(key: string, body: Buffer, contentType: string): Promise<{ url: string; key: string }>;
  delete(key: string): Promise<void>;
}
