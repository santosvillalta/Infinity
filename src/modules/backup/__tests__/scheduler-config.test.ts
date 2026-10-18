/**
 * R-04 — quando o serviço de backup roda e o que a configuração exige (docs/07-lancamento/R-04_BACKUP_FORA_DO_PC.md §2.1 e §2.4).
 */
import { describe, expect, it } from "vitest";
import { backupDue, spDayStart } from "../scheduler";
import { retentionFromEnv } from "../config";
import { backupHour, BackupConfigError, destinationFromEnv } from "../setup";

describe("agendamento (horário de Brasília)", () => {
  const at = (iso: string) => new Date(iso);
  it("antes da hora não roda; depois, roda se não houve sucesso no dia e houve menos de 3 falhas", () => {
    expect(backupDue({ now: at("2026-10-17T05:59:00Z"), hour: 3, succeededToday: false, failuresToday: 0 })).toBe(false);   // 02:59 em Brasília
    expect(backupDue({ now: at("2026-10-17T06:00:00Z"), hour: 3, succeededToday: false, failuresToday: 0 })).toBe(true);
    expect(backupDue({ now: at("2026-10-17T15:00:00Z"), hour: 3, succeededToday: true, failuresToday: 0 })).toBe(false);
    expect(backupDue({ now: at("2026-10-17T15:00:00Z"), hour: 3, succeededToday: false, failuresToday: 2 })).toBe(true);
    expect(backupDue({ now: at("2026-10-17T15:00:00Z"), hour: 3, succeededToday: false, failuresToday: 3 })).toBe(false);
  });
  it("o dia começa à meia-noite de Brasília (03:00 UTC)", () => {
    expect(spDayStart(at("2026-10-17T02:59:00Z")).toISOString()).toBe("2026-10-16T03:00:00.000Z");
    expect(spDayStart(at("2026-10-17T03:00:00Z")).toISOString()).toBe("2026-10-17T03:00:00.000Z");
  });
  it("BACKUP_HOUR inválida volta ao padrão (3h)", () => {
    expect(backupHour({ BACKUP_HOUR: "1" })).toBe(1);
    for (const h of ["", "24", "-1", "x"]) expect(backupHour({ BACKUP_HOUR: h })).toBe(3);
  });
});

describe("configuração", () => {
  it("retenção: S3 → o provedor apaga (padrão); Drive → o comando apaga; números da janela", () => {
    expect(retentionFromEnv({}, "s3")).toEqual({ mode: "provider", daily: 14, weekly: 8, monthly: 12 });
    expect(retentionFromEnv({}, "gdrive").mode).toBe("app");
    expect(retentionFromEnv({ BACKUP_RETENTION: "app", BACKUP_KEEP_DAILY: "7", BACKUP_KEEP_WEEKLY: "x" }, "s3")).toEqual({ mode: "app", daily: 7, weekly: 8, monthly: 12 });
  });
  it("destino sem as variáveis → erro dizendo quais faltam; destino inválido → erro", () => {
    expect(() => destinationFromEnv({ BACKUP_TARGET: "s3", BACKUP_S3_ENDPOINT: "https://x" })).toThrow(/BACKUP_S3_BUCKET, BACKUP_S3_ACCESS_KEY, BACKUP_S3_SECRET_KEY/);
    expect(() => destinationFromEnv({ BACKUP_TARGET: "ftp" })).toThrow(BackupConfigError);
    expect(destinationFromEnv({ BACKUP_TARGET: "s3", BACKUP_S3_ENDPOINT: "https://x", BACKUP_S3_BUCKET: "b", BACKUP_S3_ACCESS_KEY: "a", BACKUP_S3_SECRET_KEY: "s" }).id).toBe("s3");
  });
});
