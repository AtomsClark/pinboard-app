/**
 * D1 type shim — narrows what we use so source files don't pull
 * @cloudflare/workers-types and Astro's runtime typings agree.
 */

export interface D1Result<T = unknown> {
  results: T[];
  success: boolean;
  meta?: { changes?: number; duration?: number; last_row_id?: number };
}

export interface D1PreparedStatement {
  bind(...args: unknown[]): D1PreparedStatement;
  all<T = unknown>(): Promise<D1Result<T>>;
  first<T = unknown>(): Promise<T | null>;
  run(): Promise<D1Result>;
}

export interface D1Database {
  prepare(sql: string): D1PreparedStatement;
  exec(sql: string): Promise<D1Result>;
  /** Bundle prepared statements into ONE round-trip. Crucial for staying
   *  under the Cloudflare Workers subrequest limit when ingesting hundreds
   *  of events per source. */
  batch<T = unknown>(statements: D1PreparedStatement[]): Promise<D1Result<T>[]>;
}
