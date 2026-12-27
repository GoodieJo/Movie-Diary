export interface DbRow { [key: string]: unknown }

export interface DbStatement { sql:string; params?:unknown[] }
export interface DbBatchResult { rows:DbRow[]; changes:number }
export interface DbAdapter {
  query<T extends DbRow = DbRow>(sql: string, params?: unknown[]): Promise<T[]>;
  queryFirst<T extends DbRow = DbRow>(sql: string, params?: unknown[]): Promise<T | null>;
  execute(sql: string, params?: unknown[]): Promise<void>;
  batch(statements:DbStatement[]):Promise<DbBatchResult[]>;
}

function makeD1Adapter(db: D1Database): DbAdapter {
  return {
    async query<T extends DbRow>(sql: string, params: unknown[] = []) {
      const res = params.length
        ? await db.prepare(sql).bind(...params).all()
        : await db.prepare(sql).all();
      return (res.results ?? []) as T[];
    },
    async queryFirst<T extends DbRow>(sql: string, params: unknown[] = []) {
      const row = params.length
        ? await db.prepare(sql).bind(...params).first()
        : await db.prepare(sql).first();
      return (row ?? null) as T | null;
    },
    async execute(sql: string, params: unknown[] = []) {
      if (params.length) await db.prepare(sql).bind(...params).run();
      else await db.prepare(sql).run();
    },
    async batch(statements) {
      const result=await db.batch(statements.map(({sql,params=[]})=>params.length?db.prepare(sql).bind(...params):db.prepare(sql)));
      return result.map(item=>({rows:(item.results??[]) as DbRow[],changes:Number(item.meta?.changes??0)}));
    },
  };
}

export async function getDb(): Promise<DbAdapter | null> {
  try {
    const { getCloudflareContext } = await import("@opennextjs/cloudflare");
    const { env } = getCloudflareContext();
    const db = (env as unknown as { DB?: D1Database }).DB;
    return db ? makeD1Adapter(db) : null;
  } catch { return null; }
}
