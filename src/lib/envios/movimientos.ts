// Ciclo de vida de una pata, en tres pasos para que ninguna plata quede en una dirección sin llave:
//  (a) dentro de una transacción corta, con la fila dueña bloqueada: se reserva la pata como pendiente
//      (la billetera de destino y su llave ya quedan guardadas);
//  (b) transferir() sin transacción abierta ni conexión retenida;
//  (c) otra transacción la cierra (ok o fallo) y escribe asientos y estado.
// Si algo muere a mitad, la pata sigue pendiente y bloquea todo movimiento sobre esas billeteras
// hasta que el resolvedor la cierre.
import { randomUUID } from "node:crypto";
import type { Db } from "@/lib/db";
import type { Cobro, Comparativa, Destinatario, EstadoEnvio, ResultadoRiesgo, ResultadoTransferencia, Retencion } from "@/lib/tipos";
import { deCentavos, montoCadena, type Deps } from "./deps";
import {
  aMicro,
  asentar,
  custodia,
  esperadoEnCadena,
  esTesoreria,
  pataExitosa,
  VENTANA_FIRMA_MS,
  type FilaPata,
  type PataNueva,
} from "./libro";

export interface FilaEnvio {
  id: string;
  codigo: string;
  usuario_id: string;
  destinatario: Destinatario;
  destinatario_id: string | null;
  monto: string;
  comision: string;
  estado: EstadoEnvio;
  retencion: Retencion;
  retencion_hasta: Date | null;
  riesgo: ResultadoRiesgo;
  comparativa: Comparativa;
  garantia_dir: `0x${string}`;
  garantia_llave_cifrada: string;
  otp_hash: string;
  otp_intentos: number;
  otp_ventana_desde: Date | null;
  telefono_verificado: boolean;
  cobro: Cobro | null;
  vence_en: Date;
  creado_en: Date;
}

// ---------- máquina de estados ----------

const TRANSICIONES: Record<EstadoEnvio, EstadoEnvio[]> = {
  revisado: ["frenado", "en_garantia"],
  frenado: ["en_garantia"], // solo si María insiste con confirmación escrita
  en_garantia: ["reclamado", "devuelto"],
  reclamado: ["pagado", "guardado"],
  pagado: [],
  guardado: [],
  devuelto: [],
};

export function puedePasar(de: EstadoEnvio, a: EstadoEnvio): boolean {
  return TRANSICIONES[de].includes(a);
}

export async function mover(tx: Db, d: Deps, e: FilaEnvio, a: EstadoEnvio): Promise<void> {
  if (!puedePasar(e.estado, a)) throw new Error(`Transición no permitida: ${e.estado} → ${a}`);
  const filas = await tx.query(
    "update envios set estado = $3, ultimo_error = null, actualizado_en = $4::timestamptz where id = $1 and estado = $2 returning id",
    [e.id, e.estado, a, d.reloj().toISOString()],
  );
  if (!filas.length) throw new Error(`El envío ${e.id} cambió de estado mientras se procesaba`);
  e.estado = a;
}

export async function anotarError(tx: Db, d: Deps, envioId: string, error?: string) {
  await tx.query("update envios set ultimo_error = $2, actualizado_en = $3::timestamptz where id = $1", [
    envioId,
    error ?? "error desconocido",
    d.reloj().toISOString(),
  ]);
}

// ---------- (a) reservar ----------

export type Reserva =
  | { tipo: "nueva"; pataId: string; p: PataNueva; montoCadena: string }
  | { tipo: "hecha"; fila: FilaPata }
  | { tipo: "ocupada"; fila: FilaPata };

/** Dentro de la transacción del llamador, con la fila dueña (envío o billetera) bloqueada. */
export async function reservar(tx: Db, d: Deps, p: PataNueva): Promise<Reserva> {
  if (!p.repetible && p.envioId) {
    const hecha = await pataExitosa(tx, p.tipo, p.envioId);
    if (hecha) return { tipo: "hecha", fila: hecha };
  }
  // Nada nuevo se firma mientras haya una pata pendiente sobre el mismo envío o las mismas billeteras.
  const [b1, b2 = b1] = [p.desde, p.hacia].filter((x) => !esTesoreria(d, x));
  const [ocupada] = await tx.query<FilaPata>(
    `select * from patas where incierto and not ok
     and (envio_id = $3 or lower(desde) in (lower($1), lower($2)) or lower(hacia) in (lower($1), lower($2)))
     order by orden limit 1`,
    [b1, b2, p.envioId ?? null],
  );
  if (ocupada) return { tipo: "ocupada", fila: ocupada };

  const enCadena = p.montoCadena ?? montoCadena(p.centavos, d.config.escala);
  const pendiente: ResultadoTransferencia = { ok: false, incierto: true, modo: d.cadena.modo, red: d.cadena.red, ms: 0 };
  const pataId = randomUUID();
  await tx.query(
    `insert into patas (id, envio_id, tipo, monto, monto_cadena, desde, hacia, cuenta_desde, cuenta_hacia,
       ok, incierto, resultado, cobro, creado_en)
     values ($1, $2, $3, $4::numeric, $5::numeric, $6, $7, $8, $9, false, true, $10::text::jsonb, $11::text::jsonb, $12::timestamptz)`,
    [
      pataId,
      p.envioId ?? null,
      p.tipo,
      deCentavos(p.centavos),
      enCadena,
      p.desde,
      p.hacia,
      p.cuentaDesde,
      p.cuentaHacia,
      JSON.stringify(pendiente),
      p.cobro ? JSON.stringify(p.cobro) : null,
      d.reloj().toISOString(),
    ],
  );
  return { tipo: "nueva", pataId, p, montoCadena: enCadena };
}

// ---------- (b) + (c) ejecutar ----------

/** Fuera de toda transacción: mueve la plata y cierra la pata. */
export async function ejecutar(d: Deps, r: Extract<Reserva, { tipo: "nueva" }>): Promise<ResultadoTransferencia> {
  const inicio = Date.now();
  let res: ResultadoTransferencia;
  try {
    res = await d.cadena.transferir(r.p.origen, r.p.hacia, r.montoCadena);
  } catch (e) {
    // Una excepción después de firmar no prueba que no se movió.
    res = {
      ok: false,
      incierto: true,
      modo: d.cadena.modo,
      red: d.cadena.red,
      error: e instanceof Error ? e.message : String(e),
      ms: Date.now() - inicio,
    };
  }
  // Segunda opinión barata: si la cadena dice que falló pero el nonce ya se usó, la plata sí se movió.
  if (!res.ok && !res.incierto && res.nonce && res.desde) {
    const estado = await d.cadena.estadoAutorizacion(res.desde, res.nonce).catch(() => "desconocido" as const);
    if (estado === "usada") res = { ...res, ok: true, error: undefined };
    else if (estado === "desconocido") res = { ...res, incierto: true };
  }
  await d.db.transaccion(async (tx) => {
    const [f] = await tx.query<FilaPata>(
      `update patas set ok = $2, incierto = $3, resultado = $4::text::jsonb,
         nonce = coalesce($5, nonce), firmante = coalesce($6, firmante)
       where id = $1 and incierto and not ok returning *`,
      [r.pataId, res.ok, !res.ok && !!res.incierto, JSON.stringify(res), res.nonce ?? null, res.desde ?? null],
    );
    if (!f) return; // el resolvedor ya la cerró
    if (f.ok) await aplicar(tx, d, f);
    else if (f.envio_id) await anotarError(tx, d, f.envio_id, res.error);
  });
  return res;
}

// ---------- efectos de una pata que salió bien ----------

/** Asientos y estado del envío. Corre al cerrar la pata (c) o al resolverla después: una sola vez. */
async function aplicar(tx: Db, d: Deps, f: FilaPata): Promise<void> {
  await asentar(tx, d, { pataId: f.id, monto: f.monto, desde: f.cuenta_desde, hacia: f.cuenta_hacia });
  if (!f.envio_id) return;
  const [e] = await tx.query<FilaEnvio>("select * from envios where id = $1 for update", [f.envio_id]);
  if (f.tipo === "garantia") {
    if (e.estado !== "revisado" && e.estado !== "frenado") return;
    // La comisión no viaja por la cadena: se cobra en el libro cuando el envío queda en garantía.
    await asentar(tx, d, {
      concepto: `comision:${e.id}`,
      monto: e.comision,
      desde: custodia(`remitente:${e.usuario_id}`),
      hacia: "comisiones",
    });
    await tx.query("update envios set vence_en = $2::timestamptz where id = $1", [
      e.id,
      new Date(d.reloj().getTime() + d.config.vigenciaMs).toISOString(),
    ]);
    await mover(tx, d, e, "en_garantia");
  } else if (f.tipo === "reclamo" || f.tipo === "pago_local") {
    if (e.estado !== "en_garantia") return console.error(`[envios] ${f.tipo} ok sobre envío ${e.id} en ${e.estado}`);
    await tx.query("update envios set cobro = $2::text::jsonb, destinatario_id = $3 where id = $1", [
      e.id,
      JSON.stringify(f.cobro),
      f.tipo === "reclamo" ? f.cuenta_hacia.slice("destinatario:".length) : null,
    ]);
    await mover(tx, d, e, "reclamado");
    await mover(tx, d, e, f.tipo === "reclamo" ? "guardado" : "pagado");
  } else if (f.tipo === "devolucion") {
    if (e.estado === "en_garantia") await mover(tx, d, e, "devuelto");
  }
}

// ---------- resolver pendientes ----------

/** ¿Se movió? Por nonce cuando lo hay; si no, solo cuando la firma ya no puede liquidarse. */
async function decidir(d: Deps, f: FilaPata): Promise<"ok" | "fallo" | "incierto"> {
  const edad = d.reloj().getTime() - new Date(f.creado_en).getTime();
  if (f.nonce && f.firmante) {
    const estado = await d.cadena.estadoAutorizacion(f.firmante, f.nonce).catch(() => "desconocido" as const);
    if (estado === "usada") return "ok";
    return estado === "libre" && edad > VENTANA_FIRMA_MS ? "fallo" : "incierto";
  }
  if (edad <= VENTANA_FIRMA_MS) return "incierto"; // puede estar en curso en otra petición
  // shortcut: sin nonce (la función murió durante transferir) se decide por umbral de saldo sobre la billetera
  // custodial; un depósito ajeno ≥ monto puede engañarlo. Cambiar cuando cadena acepte un nonce generado antes de firmar.
  const sale = !esTesoreria(d, f.desde);
  const dir = (sale ? f.desde : f.hacia) as `0x${string}`;
  let real: bigint;
  try {
    real = aMicro(await d.cadena.saldoUsd(dir));
  } catch {
    return "incierto";
  }
  const esperado = await esperadoEnCadena(d.db, dir);
  if (sale) return real < esperado ? "ok" : "fallo";
  return real >= esperado + aMicro(f.monto_cadena) ? "ok" : "fallo";
}

/**
 * Cierra las patas pendientes que ya se pueden decidir. Las consultas a la cadena van sin transacción;
 * el cierre usa `where incierto` para que dos resolvedores a la vez no asienten dos veces.
 */
export async function resolverPendientes(d: Deps, filtro: { envioId?: string } = {}) {
  const filas = filtro.envioId
    ? await d.db.query<FilaPata>("select * from patas where incierto and not ok and envio_id = $1 order by orden", [
        filtro.envioId,
      ])
    : await d.db.query<FilaPata>("select * from patas where incierto and not ok order by orden");
  let resueltas = 0;
  let pendientes = 0;
  for (const f of filas) {
    const veredicto = await decidir(d, f);
    if (veredicto === "incierto") {
      pendientes++;
      continue;
    }
    const ok = veredicto === "ok";
    const cerrada = await d.db.transaccion(async (tx) => {
      const [g] = await tx.query<FilaPata>(
        `update patas set ok = $2, incierto = false, resultado = resultado || $3::text::jsonb
         where id = $1 and incierto and not ok returning *`,
        [f.id, ok, JSON.stringify({ ok, incierto: false, resueltoEn: d.reloj().toISOString() })],
      );
      if (!g) return false;
      if (g.ok) await aplicar(tx, d, g);
      else if (g.envio_id) await anotarError(tx, d, g.envio_id, "El movimiento no se hizo; se puede intentar de nuevo.");
      return true;
    });
    if (cerrada) resueltas++;
  }
  return { resueltas, pendientes };
}
