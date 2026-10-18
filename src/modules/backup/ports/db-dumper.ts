/** Porta do dump/restauração do banco (R-04). Adapter padrão: `pg_dump`/`pg_restore` do PostgreSQL 16 (src/integrations/backup/pg). */
export interface DbDumper {
  /** Dump em formato custom usando a FOTO exportada (`pg_export_snapshot()`) — banco e contagens no mesmo instante. */
  dump(databaseUrl: string, snapshot: string, outPath: string): Promise<void>;
  /** Confere que o dump é legível (`pg_restore --list`). */
  validate(dumpPath: string): Promise<void>;
  /** Restaura num banco (vazio — quem chama confere antes). */
  restore(dumpPath: string, targetDatabaseUrl: string): Promise<void>;
}
