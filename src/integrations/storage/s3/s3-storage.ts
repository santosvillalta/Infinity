import { DeleteObjectCommand, PutObjectCommand, S3Client } from "@aws-sdk/client-s3";
import type { FileStorage } from "@/modules/storage/ports/file-storage";

/** S3-compatível (Cloudflare R2, AWS S3, MinIO). Configuração em .env (S3_*). */
export class S3FileStorage implements FileStorage {
  id = "s3" as const;
  private client: S3Client;
  constructor(private readonly cfg: { endpoint: string; bucket: string; accessKey: string; secretKey: string; publicUrl: string; region?: string }) {
    this.client = new S3Client({ region: cfg.region ?? "auto", endpoint: cfg.endpoint, forcePathStyle: true, credentials: { accessKeyId: cfg.accessKey, secretAccessKey: cfg.secretKey } });
  }
  async put(key: string, body: Buffer, contentType: string) {
    await this.client.send(new PutObjectCommand({ Bucket: this.cfg.bucket, Key: key, Body: body, ContentType: contentType, CacheControl: "public, max-age=31536000, immutable" }));
    return { url: `${this.cfg.publicUrl.replace(/\/$/, "")}/${key}`, key };
  }
  async delete(key: string) { await this.client.send(new DeleteObjectCommand({ Bucket: this.cfg.bucket, Key: key })); }
}
