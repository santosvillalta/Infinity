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
  /**
   * Apaga e DIZ o que aconteceu (LGPD, PR-L2, A-M1 da revisão do #99): "deleted", "absent" (já não existia) ou LANÇA em qualquer
   * outro erro (permissão, arquivo preso pelo antivírus) — quem apaga dado de titular nunca trata erro como "apagado".
   */
  remove(key: string): Promise<"deleted" | "absent">;
}
