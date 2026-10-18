import { createReadStream, createWriteStream } from "node:fs";
import { pipeline } from "node:stream/promises";
import type { Readable } from "node:stream";
import { DeleteObjectCommand, GetObjectCommand, ListObjectVersionsCommand, ListObjectsV2Command, PutObjectCommand, S3Client } from "@aws-sdk/client-s3";
import type { BackupDestination, BackupObject, BackupObjectVersion } from "@/modules/backup/ports/backup-destination";
import { parseBackupKey } from "@/modules/backup/retention";

type Sender = { send(command: unknown): Promise<unknown> };
const MAX_SINGLE_PUT = 5 * 1024 ** 3;   // limite do PutObject único no S3

/**
 * Destino `s3` (R-04): qualquer serviço S3-compatível que aceite gravação condicional (`If-None-Match`). Um bucket SÓ para backup (não
 * o das imagens) com VERSIONAMENTO + BLOQUEIO DE OBJETO (modo compliance), credencial sem permissão de apagar versões nem de mudar a
 * configuração do bucket e regra de ciclo de vida no provedor (revisão A-1: sem isso, quem invadir o servidor destrói os backups).
 * O `If-None-Match` só impede o PRÓPRIO app de gravar por cima: quem tem a credencial envia sem ele e cria uma versão nova — por isso a
 * restauração lista as versões (2ª conferência N-1).
 * O envio leva o `Content-MD5`: o provedor RECUSA se o que chegou não bate. Checksums "flexíveis" do SDK só quando exigidos
 * (alguns provedores compatíveis recusam os cabeçalhos novos).
 */
export class S3BackupDestination implements BackupDestination {
  id = "s3" as const;
  private readonly client: Sender;
  constructor(private readonly cfg: { endpoint: string; bucket: string; accessKey: string; secretKey: string; region?: string }, client?: Sender) {
    this.client = client ?? new S3Client({ region: cfg.region || "auto", endpoint: cfg.endpoint, forcePathStyle: true,
      credentials: { accessKeyId: cfg.accessKey, secretAccessKey: cfg.secretKey },
      requestChecksumCalculation: "WHEN_REQUIRED", responseChecksumValidation: "WHEN_REQUIRED" });
  }
  async put(key: string, filePath: string, info: { bytes: number; md5: Buffer }) {
    if (info.bytes > MAX_SINGLE_PUT) throw new Error("backup maior que 5 GB: o envio em partes ainda não existe (avise o técnico)");
    try {
      await this.client.send(new PutObjectCommand({ Bucket: this.cfg.bucket, Key: key, Body: createReadStream(filePath), ContentLength: info.bytes,
        ContentMD5: info.md5.toString("base64"), ContentType: "application/octet-stream", IfNoneMatch: "*" }));
    } catch (e) {
      // revisão A-1: gravação condicional — o provedor não deixa o app sobrescrever um backup existente (não barra o invasor: N-1)
      const x = e as { name?: string; $metadata?: { httpStatusCode?: number } };
      if (x.$metadata?.httpStatusCode === 412 || x.name === "PreconditionFailed") throw new Error("já existe um backup com esse nome no destino — nada foi sobrescrito");
      if (x.$metadata?.httpStatusCode === 501 || x.name === "NotImplemented") throw new Error("o provedor não aceita gravação condicional (If-None-Match) — escolha um provedor que aceite, para um backup não poder ser sobrescrito");
      throw e;
    }
  }
  async list(prefix: string): Promise<BackupObject[]> {
    const out: BackupObject[] = []; let token: string | undefined;
    do {
      const r = (await this.client.send(new ListObjectsV2Command({ Bucket: this.cfg.bucket, Prefix: prefix, ContinuationToken: token }))) as
        { Contents?: { Key?: string; Size?: number; LastModified?: Date }[]; IsTruncated?: boolean; NextContinuationToken?: string };
      for (const o of r.Contents ?? []) if (o.Key) out.push({ key: o.Key, bytes: o.Size ?? 0, createdAt: parseBackupKey(o.Key) ?? o.LastModified ?? new Date(0), writtenAt: o.LastModified });
      token = r.IsTruncated ? r.NextContinuationToken : undefined;
    } while (token);
    return out;
  }
  async get(key: string, outPath: string, opts: { versionId?: string } = {}) {
    const r = (await this.client.send(new GetObjectCommand({ Bucket: this.cfg.bucket, Key: key, ...(opts.versionId ? { VersionId: opts.versionId } : {}) }))) as { Body?: Readable };
    if (!r.Body) throw new Error("o provedor não devolveu o conteúdo do backup");
    await pipeline(r.Body, createWriteStream(outPath));
  }
  /** 2ª conferência N-1: as versões de UM nome (a credencial de leitura precisa poder listar versões), da mais antiga à atual. */
  async versions(key: string): Promise<BackupObjectVersion[]> {
    const out: BackupObjectVersion[] = []; let keyMarker: string | undefined; let versionMarker: string | undefined;
    do {
      const r = (await this.client.send(new ListObjectVersionsCommand({ Bucket: this.cfg.bucket, Prefix: key, KeyMarker: keyMarker, VersionIdMarker: versionMarker }))) as
        { Versions?: { Key?: string; VersionId?: string; LastModified?: Date; IsLatest?: boolean }[]; IsTruncated?: boolean; NextKeyMarker?: string; NextVersionIdMarker?: string };
      for (const v of r.Versions ?? []) if (v.Key === key && v.VersionId) out.push({ versionId: v.VersionId, writtenAt: v.LastModified ?? new Date(0), latest: Boolean(v.IsLatest) });
      keyMarker = r.IsTruncated ? r.NextKeyMarker : undefined; versionMarker = r.IsTruncated ? r.NextVersionIdMarker : undefined;
    } while (keyMarker);
    return out.sort((a, b) => a.writtenAt.getTime() - b.writtenAt.getTime());
  }
  async delete(key: string) { await this.client.send(new DeleteObjectCommand({ Bucket: this.cfg.bucket, Key: key })); }
}
