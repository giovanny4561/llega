import { ESQUEMA } from "./esquema";

export type Fila = Record<string, unknown>;

/** Lo mínimo que usan los servicios: el mismo SQL ($1, $2…) corre en `postgres` y en PGlite. */
export interface Db {
  tipo: "postgres" | "pglite";
  query<T = Fila>(sql: string, params?: unknown[]): Promise<T[]>;
  /** Varias sentencias sin parámetros (esquema). */
  ejecutar(sql: string): Promise<void>;
  /** Dentro de `fn` usa SOLO el `tx` recibido: en PGlite la conexión de afuera queda bloqueada hasta el final. */
  transaccion<T>(fn: (tx: Db) => Promise<T>): Promise<T>;
  cerrar(): Promise<void>;
}

type Pg = import("postgres").Sql;
type PgTx = import("postgres").TransactionSql;

function dePostgres(sql: Pg | PgTx, raiz: Pg): Db {
  return {
    tipo: "postgres",
    query: async <T>(texto: string, params: unknown[] = []) =>
      (await sql.unsafe(texto, params as never[])) as unknown as T[],
    ejecutar: async (texto) => {
      await sql.unsafe(texto);
    },
    transaccion: (fn) =>
      sql === raiz
        ? (raiz.begin((tx) => fn(dePostgres(tx, raiz))) as Promise<never>)
        : fn(dePostgres(sql, raiz)),
    cerrar: () => raiz.end(),
  };
}

type Lite = import("@electric-sql/pglite").PGlite;
type LiteTx = import("@electric-sql/pglite").Transaction;

function dePglite(pg: Lite | LiteTx, raiz: Lite): Db {
  return {
    tipo: "pglite",
    query: async <T>(texto: string, params: unknown[] = []) => (await pg.query<T>(texto, params)).rows,
    ejecutar: async (texto) => {
      await pg.exec(texto);
    },
    transaccion: (fn) => (pg === raiz ? raiz.transaction((tx) => fn(dePglite(tx, raiz))) : fn(dePglite(pg, raiz))),
    cerrar: () => raiz.close(),
  };
}

export async function aplicarEsquema(db: Db): Promise<void> {
  // El candado evita que dos instancias arrancando a la vez choquen creando las mismas tablas.
  await db.transaccion(async (tx) => {
    await tx.query("select pg_advisory_xact_lock(724203)");
    await tx.ejecutar(ESQUEMA);
  });
}

/** PGlite con el esquema aplicado: en memoria (pruebas) o en una carpeta (desarrollo sin DATABASE_URL). */
export async function crearDbMemoria(carpeta?: string): Promise<Db> {
  const { PGlite } = await import("@electric-sql/pglite");
  const pg = new PGlite(carpeta);
  const db = dePglite(pg, pg);
  await aplicarEsquema(db);
  return db;
}

export async function crearDbPostgres(url: string): Promise<Db> {
  const { default: postgres } = await import("postgres");
  // prepare:false para que funcione también detrás de un pooler en modo transacción.
  const sql = postgres(url, { max: 5, prepare: false, onnotice: () => {} });
  const db = dePostgres(sql, sql);
  await aplicarEsquema(db);
  return db;
}

const global = globalThis as unknown as { __llegaDb?: Promise<Db> };

/** Una sola conexión por proceso (sobrevive a la recarga en caliente de `next dev`). */
export function obtenerDb(): Promise<Db> {
  if (!global.__llegaDb) {
    const url = process.env.DATABASE_URL;
    // En desarrollo se guarda en disco: las llaves cifradas de las billeteras no pueden perderse al reiniciar
    // (con la cadena real, una billetera sin su llave deja la plata varada).
    const carpeta = process.env.NODE_ENV === "production" ? undefined : ".llega-pglite";
    if (!url && !carpeta) console.warn("[llega] Sin DATABASE_URL: base en memoria, se pierde al reiniciar.");
    global.__llegaDb = (url ? crearDbPostgres(url) : crearDbMemoria(carpeta)).catch((e) => {
      global.__llegaDb = undefined;
      throw e;
    });
  }
  return global.__llegaDb;
}
