/**
 * sql.js wrapper with IndexedDB persistence.
 * Provides an async-compatible interface that mirrors expo-sqlite's API.
 */
import initSqlJs, { Database, SqlJsStatic } from 'sql.js';

// Vite ?url import for the WASM file
// @ts-ignore
import sqlWasmUrl from 'sql.js/dist/sql-wasm.wasm?url';

const IDB_NAME = 'uploaded_intelligence';
const IDB_STORE = 'databases';
const IDB_KEY = 'main_db';

let _sqlJs: SqlJsStatic | null = null;
let _db: WrappedDb | null = null;

async function getSqlJs(): Promise<SqlJsStatic> {
  if (_sqlJs) return _sqlJs;
  _sqlJs = await initSqlJs({ locateFile: () => sqlWasmUrl });
  return _sqlJs;
}

function openIdb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(IDB_NAME, 1);
    req.onupgradeneeded = () => {
      req.result.createObjectStore(IDB_STORE);
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function loadDbBytes(): Promise<Uint8Array | null> {
  try {
    const idb = await openIdb();
    return new Promise((resolve, reject) => {
      const tx = idb.transaction(IDB_STORE, 'readonly');
      const req = tx.objectStore(IDB_STORE).get(IDB_KEY);
      req.onsuccess = () => resolve((req.result as Uint8Array | undefined) ?? null);
      req.onerror = () => reject(req.error);
    });
  } catch {
    return null;
  }
}

async function saveDbBytes(data: Uint8Array): Promise<void> {
  const idb = await openIdb();
  return new Promise((resolve, reject) => {
    const tx = idb.transaction(IDB_STORE, 'readwrite');
    const req = tx.objectStore(IDB_STORE).put(data, IDB_KEY);
    req.onsuccess = () => resolve();
    req.onerror = () => reject(req.error);
  });
}

export class WrappedDb {
  private raw: Database;
  private saveTimer: ReturnType<typeof setTimeout> | null = null;

  constructor(raw: Database) {
    this.raw = raw;
  }

  /** Execute DDL / multi-statement SQL with no return value. */
  exec(sql: string): void {
    this.raw.run(sql);
    this.scheduleSave();
  }

  /** Execute a single parameterised statement (INSERT/UPDATE/DELETE). */
  run(sql: string, params?: (string | number | null | undefined)[]): void {
    this.raw.run(sql, (params ?? []) as (string | number | null)[]);
    this.scheduleSave();
  }

  /** Return the first matching row, or null. */
  getFirst<T extends Record<string, unknown>>(
    sql: string,
    params?: (string | number | null | undefined)[]
  ): T | null {
    const stmt = this.raw.prepare(sql);
    try {
      if (params?.length) stmt.bind(params as (string | number | null)[]);
      if (stmt.step()) return stmt.getAsObject() as T;
      return null;
    } finally {
      stmt.free();
    }
  }

  /** Return all matching rows. */
  getAll<T extends Record<string, unknown>>(
    sql: string,
    params?: (string | number | null | undefined)[]
  ): T[] {
    const stmt = this.raw.prepare(sql);
    const results: T[] = [];
    try {
      if (params?.length) stmt.bind(params as (string | number | null)[]);
      while (stmt.step()) results.push(stmt.getAsObject() as T);
    } finally {
      stmt.free();
    }
    return results;
  }

  /** Persist to IndexedDB immediately (used before unload). */
  async flush(): Promise<void> {
    if (this.saveTimer) {
      clearTimeout(this.saveTimer);
      this.saveTimer = null;
    }
    await saveDbBytes(this.raw.export());
  }

  private scheduleSave() {
    if (this.saveTimer) clearTimeout(this.saveTimer);
    this.saveTimer = setTimeout(() => {
      saveDbBytes(this.raw.export()).catch(console.error);
    }, 500);
  }
}

export async function getDb(): Promise<WrappedDb> {
  if (_db) return _db;
  const sql = await getSqlJs();
  const saved = await loadDbBytes();
  const raw = saved ? new sql.Database(saved) : new sql.Database();
  _db = new WrappedDb(raw);
  return _db;
}
