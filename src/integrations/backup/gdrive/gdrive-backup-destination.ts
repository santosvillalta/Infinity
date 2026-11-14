import { createReadStream, createWriteStream } from "node:fs";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { DestinationFullError, NO_VERSIONS, type BackupDestination, type BackupObject } from "@/modules/backup/ports/backup-destination";
import { parseBackupKey } from "@/modules/backup/retention";

type Fetch = typeof fetch;
const TOKEN_URL = "https://oauth2.googleapis.com/token";
const API = "https://www.googleapis.com/drive/v3";
const UPLOAD = "https://www.googleapis.com/upload/drive/v3";
const ID = /^[A-Za-z0-9_-]{5,200}$/;
/** Revisão M-3: o único escopo aceito — o sistema só enxerga o que ele mesmo criou (nunca o Drive inteiro do dono). */
export const DRIVE_FILE_SCOPE = "https://www.googleapis.com/auth/drive.file";

/**
 * Destino `gdrive` (R-04): Google Drive da conta do dono, numa pasta, com o escopo `drive.file` — o sistema só enxerga os arquivos
 * que ele mesmo criou (não lê o resto do Drive). Autoriza com o "refresh token" da conta do dono (aplicativo OAuth próprio; um
 * passo do técnico, no Manual). Envio retomável (arquivos grandes) e conferência do MD5 que o Drive devolve: diferente → o arquivo
 * enviado vai para a lixeira e o envio falha. Nenhum token vai para log ou mensagem de erro. Token com escopo além de `drive.file`
 * → recusado (revisão M-3). "Apagar" = mandar para a LIXEIRA (revisão M-7: 30 dias para o dono recuperar).
 * Limite (escrito no R-04): o Drive não tem bloqueio de objeto — quem invadir o servidor pode apagar de vez o que o sistema criou.
 */
export class GDriveBackupDestination implements BackupDestination {
  id = "gdrive" as const;
  private access: { token: string; until: number } | null = null;
  constructor(private readonly cfg: { clientId: string; clientSecret: string; refreshToken: string; folderId: string }, private readonly http: Fetch = fetch) {
    if (!ID.test(cfg.folderId)) throw new Error("BACKUP_GDRIVE_FOLDER_ID inválido (só o identificador da pasta, sem a URL)");
  }

  private async token() {
    if (this.access && Date.now() < this.access.until) return this.access.token;
    const r = await this.http(TOKEN_URL, { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ client_id: this.cfg.clientId, client_secret: this.cfg.clientSecret, refresh_token: this.cfg.refreshToken, grant_type: "refresh_token" }) });
    const j = (await r.json().catch(() => ({}))) as { access_token?: string; expires_in?: number; error?: string; scope?: string };
    if (!r.ok || !j.access_token) throw new Error(`Google recusou a autorização do backup (${j.error ?? r.status}) — refaça a autorização (Manual)`);
    const scopes = String(j.scope ?? "").split(" ").map((x) => x.trim()).filter(Boolean);
    if (scopes.length !== 1 || scopes[0] !== DRIVE_FILE_SCOPE)
      throw new Error("a autorização do Google Drive tem escopo diferente de drive.file (acesso amplo demais ao Drive do dono) — refaça com pnpm ops:backup-gdrive-auth");
    this.access = { token: j.access_token, until: Date.now() + Math.max(60, (j.expires_in ?? 3600) - 60) * 1000 };
    return this.access.token;
  }
  private async call(url: string, init: RequestInit & { duplex?: "half" } = {}, what = "chamada") {
    const r = await this.http(url, { ...init, headers: { ...(init.headers as Record<string, string> | undefined), Authorization: `Bearer ${await this.token()}` } });
    if (!r.ok) {
      const j = (await r.json().catch(() => ({}))) as { error?: { message?: string; errors?: { reason?: string }[] } };
      // cota de ARMAZENAMENTO cheia (403 `storageQuotaExceeded`, ou a mensagem "storage quota" sem a razão estruturada): erro tipado, em
      // português. Limite de pedidos (`userRateLimitExceeded`/429) e permissão NÃO entram aqui: continuam na mensagem genérica.
      if (r.status === 403 && (j.error?.errors?.some((e) => e.reason === "storageQuotaExceeded") || /storage quota/i.test(j.error?.message ?? ""))) throw new DestinationFullError("gdrive");
      throw new Error(`Google Drive respondeu ${r.status} (${what})${j.error?.message ? `: ${j.error.message.slice(0, 120)}` : ""}`);
    }
    return r;
  }
  /** Revisão M-7: para a LIXEIRA (o dono recupera por 30 dias), nunca DELETE. */
  private async trash(id: string, what: string) {
    await this.call(`${API}/files/${encodeURIComponent(id)}`, { method: "PATCH", headers: { "Content-Type": "application/json; charset=UTF-8" }, body: JSON.stringify({ trashed: true }) }, what);
  }
  private async findAll(): Promise<{ id: string; key: string; size: number; createdTime: string }[]> {
    const out: { id: string; key: string; size: number; createdTime: string }[] = []; let page: string | undefined;
    do {
      const q = `'${this.cfg.folderId}' in parents and trashed = false`;
      const u = `${API}/files?${new URLSearchParams({ q, fields: "nextPageToken,files(id,name,size,createdTime,appProperties)", pageSize: "1000", ...(page ? { pageToken: page } : {}) })}`;
      const j = (await (await this.call(u, {}, "listar")).json()) as { nextPageToken?: string; files?: { id: string; size?: string; createdTime: string; appProperties?: { infinityKey?: string } }[] };
      for (const f of j.files ?? []) if (f.appProperties?.infinityKey) out.push({ id: f.id, key: f.appProperties.infinityKey, size: Number(f.size ?? 0), createdTime: f.createdTime });
      page = j.nextPageToken;
    } while (page);
    return out;
  }
  /** 2ª conferência N-6: com o token do servidor dá para plantar outro arquivo com o mesmo nome — duplicata = recusa, nunca "o 1º". */
  private async idOf(key: string) {
    const all = (await this.findAll()).filter((x) => x.key === key);
    if (!all.length) throw new Error("backup não encontrado no Google Drive");
    if (all.length > 1) throw new Error("há mais de um arquivo com o mesmo nome do backup no Google Drive — possível adulteração; confira no Drive (nada foi feito)");
    return all[0]!.id;
  }

  async put(key: string, filePath: string, info: { bytes: number; md5: Buffer }) {
    if ((await this.findAll()).some((x) => x.key === key)) throw new Error("já existe um backup com esse nome no Google Drive — nada foi enviado");
    const init = await this.call(`${UPLOAD}/files?uploadType=resumable&fields=id,md5Checksum,size`, { method: "POST",
      headers: { "Content-Type": "application/json; charset=UTF-8", "X-Upload-Content-Type": "application/octet-stream", "X-Upload-Content-Length": String(info.bytes) },
      body: JSON.stringify({ name: key.split("/").pop(), parents: [this.cfg.folderId], appProperties: { infinityKey: key } }) }, "iniciar envio");
    const session = init.headers.get("location");
    if (!session || !session.startsWith(`${UPLOAD}/`)) throw new Error("Google Drive não devolveu o endereço do envio");
    const done = await this.call(session, { method: "PUT", headers: { "Content-Length": String(info.bytes), "Content-Type": "application/octet-stream" },
      body: Readable.toWeb(createReadStream(filePath)) as unknown as BodyInit, duplex: "half" }, "enviar");
    const f = (await done.json()) as { id?: string; md5Checksum?: string; size?: string };
    if (!f.id || f.md5Checksum !== info.md5.toString("hex") || Number(f.size) !== info.bytes) {
      if (f.id) await this.trash(f.id, "desfazer envio errado").catch(() => undefined);
      throw new Error("o arquivo gravado no Google Drive não confere (MD5/tamanho) — envio desfeito");
    }
  }
  async list(prefix: string): Promise<BackupObject[]> {
    return (await this.findAll()).filter((f) => f.key.startsWith(prefix))
      .map((f) => ({ key: f.key, bytes: f.size, createdAt: parseBackupKey(f.key) ?? new Date(f.createdTime), writtenAt: new Date(f.createdTime) }));
  }
  async get(key: string, outPath: string, opts: { versionId?: string } = {}) {
    if (opts.versionId) throw new Error(NO_VERSIONS("O Google Drive"));
    const r = await this.call(`${API}/files/${encodeURIComponent(await this.idOf(key))}?alt=media`, {}, "baixar");
    if (!r.body) throw new Error("Google Drive não devolveu o conteúdo do backup");
    await pipeline(Readable.fromWeb(r.body as never), createWriteStream(outPath));
  }
  async delete(key: string) { await this.trash(await this.idOf(key), "mandar para a lixeira"); }
}
