import { env } from "@config/env";
import { LocalFileStorage } from "@/integrations/storage/local/local-storage";
import { S3FileStorage } from "@/integrations/storage/s3/s3-storage";
import type { FileStorage } from "./ports/file-storage";
import type { PrivateFileStorage } from "./ports/private-file-storage";
import { LocalPrivateFileStorage } from "@/integrations/storage/local/local-private-storage";
import { isProductionRuntime } from "@/lib/runtime-env";

let instance: FileStorage | null = null;
/** Escolhe o adapter pela configuração: S3/R2 quando S3_* estão definidos; senão local (dev). */
export function getFileStorage(): FileStorage {
  if (instance) return instance;
  const s3Ready = env.S3_ENDPOINT && env.S3_BUCKET && env.S3_ACCESS_KEY && env.S3_SECRET_KEY && env.S3_PUBLIC_URL;
  instance = s3Ready
    ? new S3FileStorage({ endpoint: env.S3_ENDPOINT!, bucket: env.S3_BUCKET!, accessKey: env.S3_ACCESS_KEY!, secretKey: env.S3_SECRET_KEY!, publicUrl: env.S3_PUBLIC_URL! })
    : new LocalFileStorage();
  return instance;
}

let privateInstance: PrivateFileStorage | null = null;
/** Armazenamento privado (anexos de clientes). Hoje: disco local fora da rota pública. */
export function getPrivateFileStorage(): PrivateFileStorage {
  return (privateInstance ??= new LocalPrivateFileStorage());
}
/** Testes: troca o armazenamento privado (ex.: um que falha ao apagar). `null` volta ao padrão. */
export function setPrivateFileStorageForTests(s: PrivateFileStorage | null) {
  if (s && isProductionRuntime()) throw new Error("setPrivateFileStorageForTests é só para testes");   // baixa 7 da conferência do delta do #99
  privateInstance = s;
}

/** Foto de produto: o tipo e a extensão vêm do conteúdo (`sanitizeImage`, R-10), não de uma lista de tipos declarados. */
export const MAX_IMAGE_BYTES = 5 * 1024 * 1024;
/**
 * Corpo de UM envio de foto de produto (`/api/painel/produtos/[id]/fotos`): a foto + folga do multipart. Camadas, do menor para o
 * maior: 5 MB < este < middleware do painel 10 MB < nginx 30 MB (`scripts/deploy/05-proxy.sh`) < Cloudflare 100 MB. O teste
 * `tests/regression/arq13-product-photo-route.test.ts` falha se o nginx ficar abaixo deste número.
 */
export const MAX_IMAGE_REQUEST_BYTES = MAX_IMAGE_BYTES + 512 * 1024;
