import { randomUUID } from "node:crypto";
import type { Db } from "@/lib/db";
import type { Billetera, Cobro, Pata, ResultadoTransferencia, TipoPata } from "@/lib/tipos";
import { deCentavos, montoCadena, type Deps } from "./deps";

// La firma EIP-3009 vale 5 minutos; pasado ese margen, el saldo en cadena ya no puede cambiar por ella.
export const VENTANA_FIRMA_MS = 6 * 60_000;

/** "barrido" es interno (devuelve a tesorería lo que custodia); nunca aparece en un Envio. */
export type TipoMovimiento = TipoPata | "barrido";

export const RECALCULAR = "Se acaba de confirmar un movimiento que estaba pendiente. Intenta de nuevo.";

// En la demo la tesorería actúa como custodio: la plata de cada persona vive en `custodia:<cuenta>` hasta que se mueve.
export const custodia = (cuenta: string) => `custodia:${cuenta}`;

export interface PataNueva {
  tipo: TipoMovimiento;
  envioId?: string;
  centavos: number;
  origen: Billetera | "tesoreria";
  desde: string;
  hacia: `0x${string}`;
  cuentaDesde: string;
  cuentaHacia: string;
  /** El barrido puede repetirse; las demás patas son únicas por envío. */
  repetible?: boolean;
  /** Cómo quiso cobrar Carmen: se guarda con la pata por si queda incierta y se confirma después. */
  cobro?: Cobro;
}

export interface FilaPata {
  id: string;
  tipo: TipoPata;
  monto: string;
  monto_cadena: string;
  desde: string;
  hacia: string;
  cuenta_desde: string;
  cuenta_hacia: string;
  ok: boolean;
  incierto: boolean;
  resultado: ResultadoTransferencia;
  creado_en: Date | string;
}

/** Pata con el monto mostrado y el que viajó por la cadena (escala de demo). */
export type PataPublica = Pata & { montoCadenaUsd: string };

export function pataPublica(f: FilaPata): PataPublica {
  return {
    tipo: f.tipo,
    montoUsd: f.monto,
    montoCadenaUsd: f.monto_cadena,
    desde: f.desde,
    hacia: f.hacia,
    resultado: f.resultado,
    creadoEn: new Date(f.creado_en).toISOString(),
  };
}

/** ¿Ya hay una pata exitosa de este tipo en el envío? (idempotencia: nunca se repite una que ya salió bien). */
export async function pataExitosa(tx: Db, tipo: TipoPata, envioId: string): Promise<FilaPata | undefined> {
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
function aMicro(s: string): bigint {
  const m = /^(-?)(\d+)(?:\.(\d+))?$/.exec(s.trim());
  if (!m) throw new Error(`Monto inválido: ${s}`);
  const v = BigInt(m[2]) * BigInt(1_000_000) + BigInt((m[3] ?? "").slice(0, 6).padEnd(6, "0"));
  return m[1] ? -v : v;
}

const esTesoreria = (d: Deps, dir: string) => dir.toLowerCase() === d.config.tesoreria.toLowerCase();

/** Lo que el libro dice que hay en cadena en una billetera custodial (micro-USDC). */
async function esperadoEnCadena(tx: Db, dir: string): Promise<bigint> {
  const [e] = await tx.query<{ s: string }>(
    `select coalesce(sum(case when lower(hacia) = lower($1) then monto_cadena else -monto_cadena end), 0)::text as s
     from patas where ok and (lower(hacia) = lower($1) or lower(desde) = lower($1))`,
    [dir],
  );
  return aMicro(e.s);
}

/**
 * Una pata incierta se resuelve mirando el saldo de una billetera que solo mueve Llega:
 * el origen, o el destino cuando el origen es tesorería (que recibe plata de afuera).
 */
async function resolverIncierta(tx: Db, d: Deps, f: FilaPata): Promise<"ok" | "fallo" | "incierto"> {
  if (d.reloj().getTime() - new Date(f.creado_en).getTime() < VENTANA_FIRMA_MS) return "incierto";
  const porDestino = esTesoreria(d, f.desde);
  const dir = (porDestino ? f.hacia : f.desde) as `0x${string}`;
  let real: bigint;
  try {
    real = aMicro(await d.cadena.saldoUsd(dir));
  } catch {
    return "incierto";
  }
  const esperado = await esperadoEnCadena(tx, dir);
  const monto = aMicro(f.monto_cadena);
  if (real === (porDestino ? esperado + monto : esperado - monto)) return "ok";
  if (real === esperado) return "fallo";
  return "incierto";
}

/**
 * Mueve la plata en la cadena y deja la pata registrada (con su error si falló).
 * Solo si salió bien escribe los dos asientos, siempre balanceados (debe = haber).
 * Una pata incierta NUNCA se vuelve a firmar: mientras alguna toque las mismas billeteras, no se firma nada;
 * pasada la vigencia de la firma se resuelve por saldo.
 * Debe llamarse con la fila dueña bloqueada, para que nadie más la ejecute en paralelo.
 */
export async function ejecutarPata(tx: Db, d: Deps, p: PataNueva): Promise<ResultadoTransferencia> {
  if (!p.repetible && p.envioId) {
    const previa = await pataExitosa(tx, p.tipo as TipoPata, p.envioId);
    if (previa) return previa.resultado;
  }

  const [b1, b2 = b1] = [p.desde, p.hacia].filter((x) => !esTesoreria(d, x));
  const dudosas = await tx.query<FilaPata>(
    `select * from patas where incierto and not ok
     and (lower(desde) in (lower($1), lower($2)) or lower(hacia) in (lower($1), lower($2))) order by orden`,
    [b1, b2],
  );
  let resueltaOk: ResultadoTransferencia | undefined;
  for (const f of dudosas) {
    const veredicto = await resolverIncierta(tx, d, f);
    if (veredicto === "incierto") return f.resultado;
    const resultado = { ...f.resultado, ok: veredicto === "ok", incierto: false };
    await tx.query("update patas set ok = $2, incierto = false, resultado = $3::text::jsonb where id = $1", [
      f.id,
      resultado.ok,
      JSON.stringify(resultado),
    ]);
    if (resultado.ok) {
      await asentar(tx, d, { pataId: f.id, monto: f.monto, desde: f.cuenta_desde, hacia: f.cuenta_hacia });
      resueltaOk ??= resultado;
    }
  }
  // Lo resuelto cambió los saldos que quien llama usó para calcular el monto: que lo intente de nuevo.
  if (resueltaOk) {
    const misma = !p.repetible && p.envioId ? await pataExitosa(tx, p.tipo as TipoPata, p.envioId) : undefined;
    if (misma) return misma.resultado;
    // Salió otra pata que estaba pendiente: nada nuevo se firma hasta que quien llama ponga el estado al día.
    return { ...resueltaOk, ok: false, txHash: undefined, enlace: undefined, error: RECALCULAR };
  }

  const enCadena = montoCadena(p.centavos, d.config.escala);
  const inicio = Date.now();
  let r: ResultadoTransferencia;
  try {
    r = await d.cadena.transferir(p.origen, p.hacia, enCadena);
  } catch (e) {
    // Una excepción después de firmar no prueba que no se movió: se trata como incierta.
    r = {
      ok: false,
      incierto: true,
      modo: d.cadena.modo,
      red: d.cadena.red,
      error: e instanceof Error ? e.message : String(e),
      ms: Date.now() - inicio,
    };
  }

  const id = randomUUID();
  await tx.query(
    `insert into patas (id, envio_id, tipo, monto, monto_cadena, desde, hacia, cuenta_desde, cuenta_hacia,
       ok, incierto, resultado, cobro, creado_en)
     values ($1, $2, $3, $4::numeric, $5::numeric, $6, $7, $8, $9, $10, $11, $12::text::jsonb, $13::text::jsonb, $14::timestamptz)`,
    [
      id,
      p.envioId ?? null,
      p.tipo,
      deCentavos(p.centavos),
      enCadena,
      p.desde,
      p.hacia,
      p.cuentaDesde,
      p.cuentaHacia,
      r.ok,
      !r.ok && !!r.incierto,
      JSON.stringify(r),
      p.cobro ? JSON.stringify(p.cobro) : null,
      d.reloj().toISOString(),
    ],
  );
  if (r.ok) await asentar(tx, d, { pataId: id, monto: deCentavos(p.centavos), desde: p.cuentaDesde, hacia: p.cuentaHacia });
  return r;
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
