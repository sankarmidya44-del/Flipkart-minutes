export interface QueryResultRow {
  [key: string]: unknown;
}

export interface DbClient {
  kind: 'postgres' | 'sqlite';
  query<T = QueryResultRow>(sql: string, params?: unknown[]): Promise<T[]>;
  execute(sql: string, params?: unknown[]): Promise<number>;
  forUpdate(): string;
  onAfterCommit(fn: () => void | Promise<void>): void;
}

export interface DbAdapter {
  kind: 'postgres' | 'sqlite';
  query<T = QueryResultRow>(sql: string, params?: unknown[]): Promise<T[]>;
  execute(sql: string, params?: unknown[]): Promise<number>;
  transaction<T>(fn: (tx: DbClient) => Promise<T>): Promise<T>;
  healthCheck(): Promise<{ ok: boolean; kind: 'postgres' | 'sqlite'; latencyMs: number; error?: string }>;
  close(): Promise<void>;
}

