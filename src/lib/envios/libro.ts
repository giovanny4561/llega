import type { Db } from "@/lib/db";
import type { Billetera, Cobro, Pata, ResultadoTransferencia, TipoPata } from "@/lib/tipos";
import type { Deps } from "./deps";

// La firma EIP-3009 vale 5 minutos; pasado ese margen, nadie puede liquidarla ya.
export const VENTANA_FIRMA_MS = 6 * 60_000;

/** "barrido" es interno (devuelve a tesorería lo que custodia); nunca aparece en un Envio. */
export type TipoMovimiento = TipoPata | "barrido";

// En la demo la tesorería actúa como custodio: la plata de cada persona vive en `custodia:<cuenta>` hasta que se mueve.
export const custodia = (cuenta: string) => `custodia:${cuenta}`;

export interface PataNueva {
  tipo: TipoMovimiento;
  envioId?: string;
  /** Monto mostrado (el del libro). */
  centavos: number;
  /** Lo que viaja por la cadena; por defecto, centavos × escala. */
  montoCadena?: string;
  origen: Billetera | "tesoreria";
  desde: `0x${string}`;
  hacia: `0x${string}`;
  cuentaDesde: string;
  cuentaHacia: string;
  /** El barrido puede repetirse; las demás patas son únicas por envío. */
  repetible?: boolean;
  /** Cómo quiso cobrar Carmen: viaja con la pata por si se confirma después. */
  cobro?: Cobro;
}

export interface FilaPata {
  id: string;
  envio_id: string | null;
  tipo: TipoMovimiento;
  monto: string;
  monto_cadena: string;
  desde: string;
  hacia: string;
  cuenta_desde: string;
  cuenta_hacia: string;
  ok: boolean;
  /** Pendiente: reservada y sin cerrar (en curso, o la cadena no pudo confirmar). */
  incierto: boolean;
  nonce: `0x${string}` | null;
  firmante: `0x${string}` | null;
  resultado: ResultadoTransferencia;
  cobro: Cobro | null;
  creado_en: Date | string;
}

/** Pata con el monto mostrado y el que viajó por la cadena (escala de demo). */
export type PataPublica = Pata & { montoCadenaUsd: string };

export function pataPublica(f: FilaPata): PataPublica {
  return {
    tipo: f.tipo as TipoPata,
    montoUsd: f.monto,
    montoCadenaUsd: f.monto_cadena,
    desde: f.desde,
    hacia: f.hacia,
    resultado: f.resultado,
    creadoEn: new Date(f.creado_en).toISOString(),
  };
}

/** ¿Ya hay una pata exitosa de este tipo en el envío? (idempotencia: nunca se repite una que ya salió bien). */
export async function pataExitosa(tx: Db, tipo: TipoMovimiento, envioId: string): Promise<FilaPata | undefined> {
  const [f] = await tx.query<FilaPata>("select * from patas where envio_id = $1 and tipo = $2 and ok", [envioId, tipo]);
  return f;
}

/** Dos asientos que se compensan: lo que entra a una cuenta sale de otra. */
export async function asentar(
  tx: Db,
  d: Deps,
  a: { pataId?: string; concepto?: string; monto: string; desde: string; hacia: string },
) {
  await tx.query(
    `insert into asientos (pata_id, concepto, cuenta, debe, haber, creado_en) values
     ($1, $2, $3, $5::numeric, 0, $6::timestamptz), ($1, $2, $4, 0, $5::numeric, $6::timestamptz)`,
    [a.pataId ?? null, a.concepto ?? null, a.hacia, a.desde, a.monto, d.reloj().toISOString()],
  );
}

/** "1.5" → 1500000n (micro-USDC). */
export function aMicro(s: string): bigint {
  const m = /^(-?)(\d+)(?:\.(\d+))?$/.exec(s.trim());
  if (!m) throw new Error(`Monto inválido: ${s}`);
  const v = BigInt(m[2]) * BigInt(1_000_000) + BigInt((m[3] ?? "").slice(0, 6).padEnd(6, "0"));
  return m[1] ? -v : v;
}

/** 1500000n → "1.500000" */
export function deMicro(v: bigint): string {
  const millon = BigInt(1_000_000);
  return `${v / millon}.${String(v % millon).padStart(6, "0")}`;
}

export const esTesoreria = (d: Deps, dir: string) => dir.toLowerCase() === d.config.tesoreria.toLowerCase();

/** Lo que el libro dice que hay en cadena en una billetera custodial: lo que entró menos lo que salió. */
export async function esperadoEnCadena(tx: Db, dir: string): Promise<bigint> {
  const [e] = await tx.query<{ s: string }>(
    `select coalesce(sum(case when lower(hacia) = lower($1) then monto_cadena else -monto_cadena end), 0)::text as s
     from patas where ok and (lower(hacia) = lower($1) or lower(desde) = lower($1))`,
    [dir],
  );
  return aMicro(e.s);
}

/** Saldo de una cuenta del libro en centavos (debe − haber). */
export async function saldoCentavos(tx: Db, cuenta: string): Promise<number> {
  const [f] = await tx.query<{ s: string }>(
    "select coalesce(sum(debe) - sum(haber), 0)::text as s from asientos where cuenta = $1",
    [cuenta],
  );
  return Math.round(Number(f.s) * 100);
}

/** Lo que una persona tiene en total: en su billetera más lo que la tesorería le custodia. */
export async function saldoDe(tx: Db, cuenta: string): Promise<number> {
  return (await saldoCentavos(tx, cuenta)) + (await saldoCentavos(tx, custodia(cuenta)));
}
