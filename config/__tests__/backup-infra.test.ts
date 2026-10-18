/**
 * R-04 — a infraestrutura do backup fora do PC (docs/07-lancamento/R-04_BACKUP_FORA_DO_PC.md §2.1 e §5), lida como texto:
 * o serviço `backup` do compose (depois das migrations, arquivos SÓ LEITURA, sem porta, agendado), o cliente do PostgreSQL 16 na
 * imagem `tools` (chave do repositório conferida pela impressão digital), as variáveis no `.env.example` sem valor e os comandos.
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const read = (f: string) => readFileSync(path.resolve(__dirname, "../..", f), "utf8").replace(/\r\n/g, "\n");
const compose = read("docker-compose.prod.yml");
const backup = /^ {2}backup:\n([\s\S]*?)(?=^ {2}[a-z][\w-]*:\n|^\S)/m.exec(compose)?.[1] ?? "";

describe("docker-compose.prod.yml — serviço backup", () => {
  it("existe, sobe depois do migrate e do banco saudável, e roda agendado", () => {
    expect(backup).toMatch(/target:\s*tools/);
    expect(backup).toMatch(/migrate:\s*\{\s*condition:\s*service_completed_successfully\s*\}/);
    expect(backup).toMatch(/db:\s*\{\s*condition:\s*service_healthy\s*\}/);
    expect(backup).toMatch(/command:\s*\["pnpm", "ops:backup-offsite", "--agendado"\]/);
  });
  it("lê anexos e imagens SÓ LEITURA e não abre porta", () => {
    expect(backup).toMatch(/"uploads:\/data\/uploads:ro"/);
    expect(backup).toMatch(/"private:\/data\/private:ro"/);
    expect(backup).not.toMatch(/ports:/);
  });
});

describe("Dockerfile — imagem tools", () => {
  const tools = read("Dockerfile").split(/^FROM deps AS tools$/m)[1] ?? "";
  it("instala o cliente do PostgreSQL 16 (o mesmo major do banco) do PGDG, conferindo a impressão digital da chave", () => {
    expect(tools).toMatch(/postgresql-client-16/);
    expect(tools).toMatch(/B97B0AFCAA1A47F044F244A07FCC7D46ACCC4CF8/);
    expect(tools).toMatch(/signed-by=/);
    expect(tools).toMatch(/pg_dump --version \| grep -q ' 16\\\.'/);
  });
});

describe("A-2 (revisão) — o arquivo da chave privada e os backups nunca entram no repositório, na imagem nem no pacote", () => {
  it(".gitignore e .dockerignore ignoram *.chave-backup e *.ibk", () => {
    const gi = read(".gitignore"), di = read(".dockerignore");
    for (const p of ["*.chave-backup", "*.ibk"]) expect(gi, p).toMatch(new RegExp(`^${p.replace(/[.*]/g, (m) => `\\${m}`)}$`, "m"));
    for (const p of ["**/*.chave-backup", "**/*.ibk"]) expect(di, p).toMatch(new RegExp(`^${p.replace(/[.*]/g, (m) => `\\${m}`)}$`, "m"));
  });
  it("export.sh aborta com um arquivo .chave-backup/.ibk ou com o CONTEÚDO do arquivo da chave", () => {
    const ex = read("scripts/ops/export.sh");
    expect(ex).toMatch(/-name '\*\.chave-backup'/);
    expect(ex).toMatch(/-name '\*\.ibk'/);
    // montado em partes: este arquivo também passa pelo export.sh, que aborta se achar o marcador inteiro
    expect(ex).toContain(['"kind": "infinity-backup-', 'private-key"'].join(""));
  });
});

describe(".env.example e comandos", () => {
  it("as variáveis BACKUP_* estão documentadas e SEM valor (nenhum segredo de exemplo)", () => {
    const env = read(".env.example");
    for (const k of ["BACKUP_TARGET", "BACKUP_PUBLIC_KEY", "BACKUP_S3_ENDPOINT", "BACKUP_S3_SECRET_KEY", "BACKUP_GDRIVE_REFRESH_TOKEN", "BACKUP_GDRIVE_FOLDER_ID", "BACKUP_HOUR",
      "BACKUP_MIN_FREE_MB", "BACKUP_PROTECTION_DECLARED_AT", "BACKUP_PROTECTION_DECLARED_BY"])
      expect(env, k).toMatch(new RegExp(`^${k}=""`, "m"));
  });
  it("package.json tem os comandos (inclusive o recibo da prova e a autorização do Drive, da revisão)", () => {
    const scripts = (JSON.parse(read("package.json")) as { scripts: Record<string, string> }).scripts;
    for (const c of ["offsite", "restore", "keygen", "proof", "gdrive-auth"])
      expect(scripts[`ops:backup-${c}`], c).toMatch(new RegExp(`scripts/ops/backup-${c}\\.ts`));
  });
});
