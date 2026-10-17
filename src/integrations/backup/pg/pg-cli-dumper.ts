import { spawn } from "node:child_process";
import { createReadStream, createWriteStream } from "node:fs";
import type { DbDumper } from "@/modules/backup/ports/db-dumper";
import { libpqUrl } from "@/modules/backup/db-url";

/** Revisão (B-5): o processo filho recebe só o ambiente de que precisa (nunca os segredos da loja). */
const CHILD_ENV_KEYS = ["PATH", "HOME", "LANG", "LC_ALL", "TZ", "SYSTEMROOT", "TEMP", "TMP", "PGSSLROOTCERT"];

/**
 * `pg_dump`/`pg_restore` (cliente do PostgreSQL 16 — a imagem `tools` o instala; R-04). A SENHA nunca vai na linha de comando
 * (apareceria na lista de processos): vai em `PGPASSWORD` no ambiente do processo filho. Sem shell (sem interpretação de texto).
 * A restauração é TUDO OU NADA (`--single-transaction`, revisão M-1).
 * `dockerContainer` (só para teste no Windows, sem o cliente instalado): roda os binários do container do Postgres local por
 * `docker exec -e PGPASSWORD`; `mapUrl` troca host/porta para os de dentro do container.
 */
export class PgCliDumper implements DbDumper {
  constructor(private readonly opts: { dockerContainer?: string; mapUrl?: (url: string) => string } = {}) {}

  private conn(url: string) {
    const u = new URL((this.opts.mapUrl ?? ((x: string) => x))(libpqUrl(url)));
    const password = decodeURIComponent(u.password); u.password = "";
    return { dbname: u.href, password };
  }
  private run(tool: string, args: string[], password: string, io: { stdinFrom?: string; stdoutTo?: string }) {
    const docker = this.opts.dockerContainer;
    const [cmd, full] = docker ? ["docker", ["exec", "-i", "-e", "PGPASSWORD", docker, tool, ...args]] as const : [tool, args] as const;
    const base: Record<string, string | undefined> = docker ? { ...process.env } : Object.fromEntries(CHILD_ENV_KEYS.filter((k) => process.env[k] !== undefined).map((k) => [k, process.env[k]]));
    let written: Promise<void> = Promise.resolve();
    const proc = new Promise<void>((resolve, reject) => {
      const p = spawn(cmd, full, { env: { ...base, PGPASSWORD: password } as unknown as NodeJS.ProcessEnv, stdio: [io.stdinFrom ? "pipe" : "ignore", io.stdoutTo ? "pipe" : "ignore", "pipe"] });
      let err = "";
      p.stderr!.on("data", (d: Buffer) => { if (err.length < 2000) err += d.toString(); });
      if (io.stdoutTo) {
        const ws = createWriteStream(io.stdoutTo);
        written = new Promise<void>((ok, ko) => { ws.on("finish", () => ok()); ws.on("error", ko); });
        p.stdout!.pipe(ws);
      }
      if (io.stdinFrom) { const rs = createReadStream(io.stdinFrom); rs.on("error", reject); p.stdin!.on("error", () => undefined); rs.pipe(p.stdin!); }
      p.on("error", (e) => reject(new Error(`${tool} não pôde ser executado (${(e as NodeJS.ErrnoException).code ?? e.message}) — o cliente do PostgreSQL 16 está instalado?`)));
      p.on("close", (code) => code === 0 ? resolve() : reject(new Error(`${tool} falhou (saída ${code}): ${err.replace(/\s+/g, " ").trim().slice(0, 300)}`)));
    });
    return proc.then(() => written);
  }
  async dump(databaseUrl: string, snapshot: string, outPath: string) {
    if (!/^[0-9A-F-]+$/i.test(snapshot)) throw new Error("foto do banco inválida");
    const c = this.conn(databaseUrl);
    await this.run("pg_dump", ["--format=custom", "--no-owner", "--no-privileges", `--snapshot=${snapshot}`, `--dbname=${c.dbname}`], c.password, { stdoutTo: outPath });
  }
  async validate(dumpPath: string) { await this.run("pg_restore", ["--list"], "", { stdinFrom: dumpPath }); }
  async restore(dumpPath: string, targetDatabaseUrl: string) {
    const c = this.conn(targetDatabaseUrl);
    await this.run("pg_restore", ["--no-owner", "--no-privileges", "--exit-on-error", "--single-transaction", `--dbname=${c.dbname}`], c.password, { stdinFrom: dumpPath });
  }
}
