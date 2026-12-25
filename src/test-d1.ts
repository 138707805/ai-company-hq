import type { DB } from '../functions/api/live'

interface Sqlite {
  exec(sql: string): void
  prepare(sql: string): { all(...values: unknown[]): Record<string, unknown>[] }
}

// jsdom에서는 Vite가 node 모듈을 import하지 못하게 막는다. Node 22.13부터 옵션 없이 쓸 수 있다.
const { process } = globalThis as unknown as { process: { getBuiltinModule(id: 'node:sqlite'): { DatabaseSync: new (path: string) => Sqlite } } }

/** D1과 같은 SQLite로 SQL까지 확인한다. batch가 한 트랜잭션인 것도 흉내 낸다. */
export function fakeD1() {
  const sqlite = new (process.getBuiltinModule('node:sqlite').DatabaseSync)(':memory:')
  const make = (sql: string, values: unknown[] = []) => ({ sql, values, bind: (...next: unknown[]) => make(sql, next) })
  const db: DB = {
    prepare: make,
    batch: async (list) => {
      sqlite.exec('BEGIN')
      try {
        const results = (list as ReturnType<typeof make>[]).map(({ sql, values }) => ({ results: sqlite.prepare(sql).all(...values) }))
        sqlite.exec('COMMIT')
        return results
      } catch (error) {
        sqlite.exec('ROLLBACK')
        throw error
      }
    },
  }
  return { db, sqlite }
}
