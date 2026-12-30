/**
 * PostgreSQL 连接与最小查询接口（可注入，便于测试）
 */
import { Pool, type QueryResultRow } from 'pg'

export interface Db {
  query<T extends QueryResultRow = QueryResultRow>(
    text: string,
    params?: unknown[]
  ): Promise<{ rows: T[]; rowCount: number | null }>
}

export function createDb(databaseUrl: string): { db: Db; close: () => Promise<void> } {
  const pool = new Pool({ connectionString: databaseUrl, max: 5 })
  const db: Db = {
    async query<T extends QueryResultRow = QueryResultRow>(text: string, params?: unknown[]) {
      const result = await pool.query<T>(text, params)
      return { rows: result.rows, rowCount: result.rowCount }
    },
  }
  return { db, close: () => pool.end() }
}
