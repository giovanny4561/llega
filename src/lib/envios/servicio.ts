import { createHmac, randomBytes, randomUUID, timingSafeEqual } from "node:crypto";
import type { Db } from "@/lib/db";
import type {
  Billetera,
  Cobro,
  Comparativa,
  Destinatario,
  EntradaRiesgo,
  Envio,
  ReclamoPublico,
  ResultadoRiesgo,
  ResultadoTransferencia,
  Retencion,
  Revision,
} from "@/lib/tipos";
import { aCentavos, deCentavos, ErrorLlega, montoCadena, usd, type Deps } from "./deps";
import {
  aMicro,
  asentar,
  custodia,
  deMicro,
  esperadoEnCadena,
  pataExitosa,
  pataPublica,
  saldoCentavos,
  saldoDe,
  type FilaPata,
  type PataNueva,
  type PataPublica,
} from "./libro";
import { ejecutar, mover, reservar, resolverPendientes, type FilaEnvio, type Reserva } from "./movimientos";

export { puedePasar } from "./movimientos";

// ---------- reglas ----------

const COMISION = 1; // centavos: US$0,01 por envío
const HORA = 3600_000;
const DIA = 24 * HORA;
const RETENCION_MS = 24 * HORA;
const SESION_MS = 7 * DIA;
const MAX_INTENTOS_OTP = 5;
const VENTANA_OTP_MS = 15 * 60_000;

export const LIMITES = {
  porEnvio: 50_000,
  mensual: 200_000, // ventana móvil de 30 días
  demoPorEnvio: 30_000,
  // Los cupos de demo van por IP (IPv6 agrupada por /64) y se cuentan de forma atómica.
  demoEnviosDiaIp: 30,
  demoRevisionesDiaSesion: 40,
  demoRevisionesDiaIp: 200,
  demoSesionesDiaIp: 30,
};

const ERROR_CADENA = "No pudimos mover la plata en la red en este momento. Intenta de nuevo en un rato.";
const ERROR_TESORERIA = "La demo se quedó sin dólares de prueba por ahora. Intenta de nuevo en un rato.";
const ERROR_INCIERTO =
  "Estamos confirmando tu movimiento en la red. Revisa de nuevo en unos minutos; no se cobrará dos veces.";
const ERROR_EN_CURSO = "Estamos moviendo esta plata en la red. Espera un momento y vuelve a revisar; no se cobrará dos veces.";
const ERROR_OCUPADA = "La demo está ocupada: hay muchos envíos esperando que los cobren. Prueba en unos minutos.";

/** Un movimiento que no salió, en palabras simples. */
function errorDe(r: ResultadoTransferencia, desdeTesoreria = false): ErrorLlega {
  if (r.incierto) return new ErrorLlega(ERROR_INCIERTO, 503);
  // Solo el mensaje exacto de falta de saldo: «Revisa el saldo…» (el del incierto) no es eso.
  if (desdeTesoreria && /no hay saldo suficiente|insufficient/i.test(r.error ?? "")) return new ErrorLlega(ERROR_TESORERIA, 502);
  return new ErrorLlega(r.error ?? ERROR_CADENA, 502);
}

/** Otra pata sobre la misma plata sigue abierta: recién empezada (en curso) o sin confirmar. */
function errorOcupada(d: Deps, f: FilaPata): ErrorLlega {
  const reciente = !f.nonce && d.reloj().getTime() - new Date(f.creado_en).getTime() < 2 * 60_000;
  return reciente ? new ErrorLlega(ERROR_EN_CURSO, 409) : new ErrorLlega(ERROR_INCIERTO, 503);
}

/** Fase (a) dentro de una transacción; (b) y (c) afuera. Devuelve undefined si no había nada que mover. */
async function moverPlata(
  d: Deps,
  fase: (tx: Db) => Promise<Reserva | undefined>,
  desdeTesoreria = false,
): Promise<ResultadoTransferencia | undefined> {
  const r = await d.db.transaccion(fase);
  if (!r) return undefined;
  if (r.tipo === "hecha") return r.fila.resultado;
  if (r.tipo === "ocupada") throw errorOcupada(d, r.fila);
  const res = await ejecutar(d, r);
  if (!res.ok) throw errorDe(res, desdeTesoreria);
  return res;
}

// ---------- filas ----------

interface FilaUsuario {
  id: string;
  nombre: string;
  historial: EntradaRiesgo["historial"];
}

const billetera = (direccion: `0x${string}`, llaveCifrada: string): Billetera => ({ direccion, llaveCifrada });

async function usuario(tx: Db, id: string, bloquear = false): Promise<FilaUsuario> {
  const [u] = await tx.query<FilaUsuario>(`select * from usuarios where id = $1${bloquear ? " for update" : ""}`, [id]);
  if (!u) throw new ErrorLlega("Tu sesión venció. Empieza de nuevo.", 401);
  return u;
}

async function bloquearEnvio(tx: Db, por: { id?: string; codigo?: string; usuarioId?: string }): Promise<FilaEnvio> {
  const [e] = por.id
    ? await tx.query<FilaEnvio>("select * from envios where id = $1 and usuario_id = $2 for update", [por.id, por.usuarioId])
    : await tx.query<FilaEnvio>("select * from envios where codigo = $1 for update", [por.codigo]);
  // Carmen no debe enterarse de envíos que María nunca soltó.
  if (!e || (por.codigo && (e.estado === "revisado" || e.estado === "frenado")))
    throw new ErrorLlega(por.codigo ? "Este link no existe o ya no está activo." : "No encontramos ese envío.", 404);
  return e;
}

function retencionVigente(e: FilaEnvio, ahora: Date): Retencion {
  if (e.retencion === "24h" && e.retencion_hasta && new Date(e.retencion_hasta) <= ahora) return "ninguna";
  return e.retencion;
}

/** Lo que viajó en la garantía: las patas que la vacían mueven exactamente eso. */
async function montoGarantia(tx: Db, envioId: string): Promise<string> {
  const g = await pataExitosa(tx, "garantia", envioId);
  if (!g) throw new Error(`El envío ${envioId} no tiene garantía`);
  return g.monto_cadena;
}

// ---------- utilidades ----------

function hmac(secreto: string, texto: string): string {
  return createHmac("sha256", secreto).update(texto).digest("hex");
}

const BASE62 = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz";

/** 22 caracteres base62 ≈ 131 bits; se descartan bytes ≥ 248 para no sesgar el módulo. */
export function codigoReclamo(): string {
  let s = "";
  while (s.length < 22) for (const b of randomBytes(32)) if (b < 248 && s.length < 22) s += BASE62[b % 62];
  return s;
}

/** Código de 6 dígitos derivado del secreto: el mismo en cada lectura, sin guardarlo en claro. */
function otpDe(d: Deps, envioId: string): string {
  return String(parseInt(hmac(d.config.secreto, `otp:${envioId}`).slice(0, 12), 16) % 1_000_000).padStart(6, "0");
}

const hashOtp = (d: Deps, envioId: string, codigo: string) => hmac(d.config.secreto, `otp-hash:${envioId}:${codigo}`);

export const enmascararTelefono = (t: string) => `${t.slice(0, 3)} ••• ••• ${t.slice(-4)}`;

function enmascararCuenta(datos: Record<string, string>): string {
  const principal = Object.values(datos).sort((a, b) => b.length - a.length)[0] ?? "";
  return `•••• ${principal.replace(/\s/g, "").slice(-4)}`;
}

/** "María Fernanda Rojas" → "María R." (lo justo para que Carmen la reconozca). */
function nombreCorto(nombre: string): string {
  const partes = nombre.trim().split(/\s+/);
  return partes.length > 1 ? `${partes[0]} ${partes[partes.length - 1][0]}.` : partes[0];
}

const iso = (f: Date | string) => new Date(f).toISOString();

// ---------- cupos y límites ----------

async function contar(tx: Db, sql: string, params: unknown[]): Promise<number> {
  const [f] = await tx.query<{ n: number }>(sql, params);
  return Number(f.n);
}

/**
 * Cuenta y anota en la misma transacción, con un candado por clave: cien peticiones en paralelo
 * no pueden pasar todas un cupo de treinta. Dentro de otra transacción, el candado dura hasta su commit.
 */
export async function consumirCupo(db: Db, d: Deps, clave: string, limite: number, ventanaMs: number): Promise<boolean> {
  return db.transaccion(async (tx) => {
    await tx.query("select pg_advisory_xact_lock(hashtext($1))", [`cupo:${clave}`]);
    const ahora = d.reloj();
    const usados = await contar(tx, "select count(*)::int as n from cupos where clave = $1 and creado_en > $2::timestamptz", [
      clave,
      new Date(ahora.getTime() - ventanaMs).toISOString(),
    ]);
    if (usados >= limite) return false;
    await tx.query("insert into cupos (clave, creado_en) values ($1, $2::timestamptz)", [clave, ahora.toISOString()]);
    return true;
  });
}

// Un envío «movió plata» si tiene su garantía hecha o en curso (los devueltos también cuentan).
const MOVIO = `exists (select 1 from patas p where p.envio_id = envios.id and p.tipo = 'garantia' and (p.ok or p.incierto))`;

async function verificarLimites(tx: Db, d: Deps, usuarioId: string, centavos: number) {
  if (centavos > LIMITES.porEnvio) throw new ErrorLlega(`Puedes enviar hasta ${usd(LIMITES.porEnvio)} por envío.`);
  if (d.config.demo && centavos > LIMITES.demoPorEnvio)
    throw new ErrorLlega(`En la demo puedes enviar hasta ${usd(LIMITES.demoPorEnvio)} por envío.`);
  const [f] = await tx.query<{ s: string }>(
    `select coalesce(sum(monto), 0)::text as s from envios
     where usuario_id = $1 and estado <> 'devuelto' and ${MOVIO} and creado_en > $2::timestamptz`,
    [usuarioId, new Date(d.reloj().getTime() - 30 * DIA).toISOString()],
  );
  const usado = Math.round(Number(f.s) * 100);
  if (usado + centavos > LIMITES.mensual)
    throw new ErrorLlega(
      `Con este envío pasarías el límite de ${usd(LIMITES.mensual)} en 30 días. Te quedan ${usd(Math.max(0, LIMITES.mensual - usado))}.`,
    );
}

/** Saldo de María menos lo que ya está saliendo en garantías todavía sin confirmar. */
async function saldoDisponible(tx: Db, usuarioId: string): Promise<number> {
  const [r] = await tx.query<{ s: string; n: number }>(
    `select coalesce(sum(p.monto), 0)::text as s, count(*)::int as n from patas p join envios e on e.id = p.envio_id
     where e.usuario_id = $1 and p.tipo = 'garantia' and p.incierto and not p.ok`,
    [usuarioId],
  );
  return (await saldoDe(tx, `remitente:${usuarioId}`)) - Math.round(Number(r.s) * 100) - Number(r.n) * COMISION;
}

/** USDC de prueba que hoy están afuera, en garantías abiertas. */
async function enGarantias(tx: Db): Promise<bigint> {
  const [f] = await tx.query<{ s: string }>(
    `select coalesce(sum(p.monto_cadena), 0)::text as s from patas p join envios e on e.id = p.envio_id
     where p.tipo = 'garantia' and (p.ok or p.incierto) and e.estado in ('revisado','frenado','en_garantia')`,
  );
  return aMicro(f.s);
}

// ---------- sesión demo ----------

// Envíos previos sintéticos: le dan al escudo contra qué comparar («mamá, cambié de número»).
const HISTORIAL_DEMO = [
  { nombre: "Carmen Rojas", relacion: "mamá", telefono: "+584121234567", montoUsd: "150.00", dias: 32 },
  { nombre: "Carmen Rojas", relacion: "mamá", telefono: "+584121234567", montoUsd: "140.00", dias: 63 },
  { nombre: "Carmen Rojas", relacion: "mamá", telefono: "+584121234567", montoUsd: "160.00", dias: 94 },
];

export interface SesionDemo {
  token: string;
  usuario: { nombre: string };
  saldoUsd: string;
}

const hashSesion = (d: Deps, token: string) => hmac(d.config.secreto, `sesion:${token}`);

export async function usuarioDeSesion(d: Deps, token?: string): Promise<string | null> {
  if (!token) return null;
  const [s] = await d.db.query<{ usuario_id: string }>(
    "select usuario_id from sesiones where id = $1 and expira_en > $2::timestamptz",
    [hashSesion(d, token), d.reloj().toISOString()],
  );
  return s?.usuario_id ?? null;
}

/**
 * Crea a María (sintética) con su saldo de prueba. Como en una cuenta Belo, su plata vive en custodia de la
 * tesorería (solo en el libro); cada envío la mueve en cadena directo de tesorería a la garantía.
 * Con una sesión válida, la reutiliza.
 */
export async function crearSesionDemo(d: Deps, ctx: { ip: string; token?: string }): Promise<SesionDemo> {
  const ahora = d.reloj();
  let token = ctx.token;
  let usuarioId = await usuarioDeSesion(d, token);

  if (!usuarioId) {
    if (d.config.demo && !(await consumirCupo(d.db, d, `sesion:${ctx.ip}`, LIMITES.demoSesionesDiaIp, DIA)))
      throw new ErrorLlega("Ya se crearon muchas sesiones de prueba desde tu red hoy. Vuelve mañana.", 429);
    const uid = randomUUID();
    token = randomBytes(32).toString("base64url");
    const historial = HISTORIAL_DEMO.map(({ dias, ...h }) => ({
      ...h,
      fecha: new Date(ahora.getTime() - dias * DIA).toISOString(),
    }));
    await d.db.transaccion(async (tx) => {
      await tx.query(
        `insert into usuarios (id, nombre, historial, creado_en) values ($1, $2, $3::text::jsonb, $4::timestamptz)`,
        [uid, "María Fernanda Rojas", JSON.stringify(historial), ahora.toISOString()],
      );
      await tx.query(
        `insert into sesiones (id, usuario_id, ip, creado_en, expira_en) values ($1, $2, $3, $4::timestamptz, $5::timestamptz)`,
        [hashSesion(d, token!), uid, ctx.ip, ahora.toISOString(), new Date(ahora.getTime() + SESION_MS).toISOString()],
      );
      await asentar(tx, d, {
        concepto: "saldo_inicial",
        monto: deCentavos(aCentavos(d.config.cargaUsd)),
        desde: "tesoreria",
        hacia: custodia(`remitente:${uid}`),
      });
    });
    usuarioId = uid;
  }

  const u = await usuario(d.db, usuarioId);
  return { token: token!, usuario: { nombre: u.nombre }, saldoUsd: deCentavos(await saldoDe(d.db, `remitente:${u.id}`)) };
}

// ---------- revisar ----------

export interface EntradaRevision {
  destinatario: Destinatario;
  montoUsd: string;
  mensaje?: string;
}

export async function revisar(d: Deps, ctx: { usuarioId: string; ip: string }, inp: EntradaRevision): Promise<Revision> {
  const centavos = aCentavos(inp.montoUsd);
  if (centavos <= 0) throw new ErrorLlega("El monto debe ser mayor que cero.");
  const montoUsd = deCentavos(centavos);
  const u = await usuario(d.db, ctx.usuarioId);
  await verificarLimites(d.db, d, u.id, centavos);

  let sinIa = false;
  if (d.config.demo) {
    const pasa =
      (await consumirCupo(d.db, d, `revision:${u.id}`, LIMITES.demoRevisionesDiaSesion, DIA)) &&
      (await consumirCupo(d.db, d, `revision:${ctx.ip}`, LIMITES.demoRevisionesDiaIp, DIA));
    if (!pasa) throw new ErrorLlega("Llegaste al máximo de revisiones de prueba por hoy. Vuelve mañana.", 429);
    // El cupo de IA se reserva antes de llamarla; sin cupo, el escudo decide solo con reglas.
    if (inp.mensaje?.trim()) sinIa = !(await consumirCupo(d.db, d, "ia", d.config.iaDiaria, DIA));
  }

  const previos = await d.db.query<{ destinatario: Destinatario; monto: string; creado_en: Date }>(
    `select destinatario, monto::text as monto, creado_en from envios
     where usuario_id = $1 and estado in ('en_garantia','reclamado','pagado','guardado') order by creado_en desc limit 20`,
    [u.id],
  );
  // nombre y relación van de más: le permiten al escudo notar «mismo familiar, número distinto».
  const historial = [
    ...previos.map((p) => ({
      telefono: p.destinatario.telefono,
      montoUsd: p.monto,
      fecha: iso(p.creado_en),
      nombre: p.destinatario.nombre,
      relacion: p.destinatario.relacion,
    })),
    ...u.historial,
  ];
  const entrada: EntradaRiesgo = {
    montoUsd,
    destinatario: inp.destinatario,
    mensaje: inp.mensaje,
    historial,
    ahora: d.reloj().toISOString(),
  };

  let riesgo: ResultadoRiesgo, comparativa: Comparativa;
  try {
    [riesgo, comparativa] = await Promise.all([
      d.riesgo(entrada, { sinIa }),
      d.rutas({ montoUsd, destino: inp.destinatario.pais }),
    ]);
  } catch (e) {
    console.error("revisar: riesgo o rutas fallaron", e);
    throw new ErrorLlega("No pudimos revisar el envío en este momento. Intenta de nuevo.", 503);
  }

  const revisionId = randomUUID();
  await d.db.query(
    `insert into revisiones (id, usuario_id, ip, entrada, riesgo, comparativa, creado_en)
     values ($1, $2, $3, $4::text::jsonb, $5::text::jsonb, $6::text::jsonb, $7::timestamptz)`,
    [
      revisionId,
      u.id,
      ctx.ip,
      JSON.stringify({ destinatario: inp.destinatario, montoUsd, mensaje: inp.mensaje }),
      JSON.stringify(riesgo),
      JSON.stringify(comparativa),
      d.reloj().toISOString(),
    ],
  );
  return { revisionId, riesgo, comparativa };
}

// ---------- confirmar: una sola pata, de tesorería a la garantía ----------

export interface Contexto {
  usuarioId: string;
  ip: string;
  origen: string;
}

export async function confirmar(
  d: Deps,
  ctx: Contexto,
  inp: { revisionId: string; insistir?: boolean; confirmacionTexto?: string },
): Promise<Envio> {
  const [previo] = await d.db.query<{ id: string }>("select id from envios where revision_id = $1", [inp.revisionId]);
  if (previo) await resolverPendientes(d, { envioId: previo.id });

  let envioId = "";
  await moverPlata(
    d,
    async (tx) => {
      // Bloquear a María serializa sus envíos: el saldo y los límites no se pueden saltar en paralelo.
      const u = await usuario(tx, ctx.usuarioId, true);
      const [rev] = await tx.query<{ id: string; entrada: EntradaRevision; riesgo: ResultadoRiesgo; comparativa: Comparativa }>(
        "select * from revisiones where id = $1 and usuario_id = $2",
        [inp.revisionId, u.id],
      );
      if (!rev) throw new ErrorLlega("No encontramos esa revisión. Revisa el envío de nuevo.", 404);

      const decision = rev.riesgo.accion === "frenar" ? (inp.insistir ? "insistir" : "frenar") : rev.riesgo.accion;
      const texto = inp.confirmacionTexto?.trim();
      if (decision === "insistir" && !texto)
        throw new ErrorLlega("Para seguir con este envío, escribe con tus palabras que entiendes el riesgo.");

      let [e] = await tx.query<FilaEnvio>("select * from envios where revision_id = $1 for update", [rev.id]);
      if (e) envioId = e.id;
      // Idempotente: repetir la confirmación devuelve el mismo envío sin mover plata otra vez.
      if (e && e.estado !== "revisado" && !(e.estado === "frenado" && decision === "insistir")) return undefined;
      if (e) {
        const [pendiente] = await tx.query<FilaPata>("select * from patas where envio_id = $1 and incierto and not ok", [e.id]);
        if (pendiente) throw errorOcupada(d, pendiente);
      }

      const centavos = aCentavos(rev.entrada.montoUsd);
      if (decision !== "frenar") {
        await verificarLimites(tx, d, u.id, centavos);
        const necesita = centavos + COMISION;
        const saldo = await saldoDisponible(tx, u.id);
        if (saldo < necesita)
          throw new ErrorLlega(
            `No te alcanza el saldo: tienes ${usd(saldo)} y este envío necesita ${usd(necesita)} (incluye la comisión de ${usd(COMISION)}).`,
          );
      }

      const ahora = d.reloj();
      if (!e) {
        const id = randomUUID();
        // La billetera de garantía y su llave quedan guardadas ANTES de que llegue plata.
        const g = d.cadena.crearBilletera();
        [e] = await tx.query<FilaEnvio>(
          `insert into envios (id, codigo, usuario_id, revision_id, ip, destinatario, monto, comision, estado, retencion,
             riesgo, comparativa, garantia_dir, garantia_llave_cifrada, otp_hash, vence_en, creado_en, actualizado_en)
           values ($1, $2, $3, $4, $5, $6::text::jsonb, $7::numeric, $8::numeric, 'revisado', 'ninguna',
             $9::text::jsonb, $10::text::jsonb, $11, $12, $13, $14::timestamptz, $15::timestamptz, $15::timestamptz)
           returning *`,
          [
            id,
            codigoReclamo(),
            u.id,
            rev.id,
            ctx.ip,
            JSON.stringify(rev.entrada.destinatario),
            deCentavos(centavos),
            deCentavos(COMISION),
            JSON.stringify(rev.riesgo),
            JSON.stringify(rev.comparativa),
            g.direccion,
            g.llaveCifrada,
            hashOtp(d, id, otpDe(d, id)),
            new Date(ahora.getTime() + d.config.vigenciaMs).toISOString(),
            ahora.toISOString(),
          ],
        );
        envioId = e.id;
      }
      if (decision === "frenar") {
        if (e.estado === "revisado") await mover(tx, d, e, "frenado");
        return undefined;
      }

      const pata: PataNueva = {
        tipo: "garantia",
        envioId: e.id,
        centavos,
        origen: "tesoreria",
        desde: d.config.tesoreria,
        hacia: e.garantia_dir,
        cuentaDesde: custodia(`remitente:${u.id}`),
        cuentaHacia: `garantia:${e.id}`,
      };
      if (d.config.demo) {
        // La tesorería de prueba es chica: con muchas garantías abiertas, la demo espera a que se cobren.
        await tx.query("select pg_advisory_xact_lock(hashtext('tope:garantias'))");
        const despues = (await enGarantias(tx)) + aMicro(montoCadena(centavos, d.config.escala));
        if (despues > aMicro(d.config.topeGarantiasUsdc)) throw new ErrorLlega(ERROR_OCUPADA, 503);
        const primera = !(await tx.query("select 1 from patas where envio_id = $1 and tipo = 'garantia'", [e.id])).length;
        if (primera && !(await consumirCupo(tx, d, `envio:${ctx.ip}`, LIMITES.demoEnviosDiaIp, DIA)))
          throw new ErrorLlega("Llegaste al máximo de envíos de prueba por hoy desde esta red. Vuelve mañana.", 429);
      }
      // Qué retención le toca queda escrito antes de mover: si la pata se confirma después, ya se sabe.
      await tx.query(
        `update envios set retencion = $2, retencion_hasta = $3::timestamptz, confirmacion_texto = $4 where id = $1`,
        [
          e.id,
          decision === "retener" ? "confirmar_familiar" : decision === "insistir" ? "24h" : "ninguna",
          decision === "insistir" ? new Date(ahora.getTime() + RETENCION_MS).toISOString() : null,
          decision === "insistir" ? texto : null,
        ],
      );
      return reservar(tx, d, pata);
    },
    true,
  );
  return obtenerEnvio(d, ctx, envioId);
}

// ---------- lecturas para María (no mueven plata: el vencimiento lo hace el barrido) ----------

async function presentar(tx: Db, d: Deps, e: FilaEnvio, origen: string): Promise<Envio> {
  const patas = await tx.query<FilaPata>("select * from patas where envio_id = $1 order by orden", [e.id]);
  return {
    id: e.id,
    codigo: e.codigo,
    estado: e.estado,
    retencion: retencionVigente(e, d.reloj()),
    retencionHasta: e.retencion === "24h" && e.retencion_hasta ? iso(e.retencion_hasta) : undefined,
    montoUsd: e.monto,
    comisionUsd: e.comision,
    destinatario: e.destinatario,
    riesgo: e.riesgo,
    comparativa: e.comparativa,
    patas: patas.map(pataPublica),
    linkReclamo: `${origen}/r/${e.codigo}`,
    direccionGarantia: e.garantia_dir,
    enlaceGarantia: d.cadena.enlaceDireccion(e.garantia_dir),
    cobro: e.cobro ?? undefined,
    venceEn: iso(e.vence_en),
    creadoEn: iso(e.creado_en),
  };
}

export async function obtenerEnvio(d: Deps, ctx: { usuarioId: string; origen: string }, id: string): Promise<Envio> {
  const [e] = await d.db.query<FilaEnvio>("select * from envios where id = $1 and usuario_id = $2", [id, ctx.usuarioId]);
  if (!e) throw new ErrorLlega("No encontramos ese envío.", 404);
  return presentar(d.db, d, e, ctx.origen);
}

export async function confirmarFamiliar(d: Deps, ctx: Contexto, id: string): Promise<Envio> {
  await d.db.transaccion(async (tx) => {
    const e = await bloquearEnvio(tx, { id, usuarioId: ctx.usuarioId });
    if (e.estado !== "en_garantia") throw new ErrorLlega("Este envío ya no está en garantía.", 409);
    if (e.retencion === "24h") throw new ErrorLlega("Esta retención es de 24 horas por seguridad y se levanta sola.", 409);
    if (e.retencion === "confirmar_familiar")
      await tx.query("update envios set retencion = 'ninguna', actualizado_en = $2::timestamptz where id = $1", [
        id,
        d.reloj().toISOString(),
      ]);
  });
  return obtenerEnvio(d, ctx, id);
}

// ---------- devolución ----------

/** Fase (a) de la devolución: de la garantía a tesorería; en el libro, de vuelta a la custodia de María. */
async function reservarDevolucion(tx: Db, d: Deps, e: FilaEnvio): Promise<Reserva> {
  return reservar(tx, d, {
    tipo: "devolucion",
    envioId: e.id,
    centavos: aCentavos(e.monto),
    montoCadena: await montoGarantia(tx, e.id),
    origen: billetera(e.garantia_dir, e.garantia_llave_cifrada),
    desde: e.garantia_dir,
    hacia: d.config.tesoreria,
    cuentaDesde: `garantia:${e.id}`,
    cuentaHacia: custodia(`remitente:${e.usuario_id}`),
  });
}

export async function cancelar(d: Deps, ctx: Contexto, id: string): Promise<Envio> {
  // Una garantía que quedó sin confirmar se resuelve antes de decir «no hay nada que devolver».
  await resolverPendientes(d, { envioId: id });
  await moverPlata(d, async (tx) => {
    const e = await bloquearEnvio(tx, { id, usuarioId: ctx.usuarioId });
    if (e.estado === "devuelto") return undefined;
    if (e.estado === "reclamado" || e.estado === "pagado" || e.estado === "guardado")
      throw new ErrorLlega(`${e.destinatario.nombre} ya reclamó esta plata; ya no se puede cancelar.`, 409);
    const [pendiente] = await tx.query<FilaPata>("select * from patas where envio_id = $1 and incierto and not ok", [id]);
    if (pendiente) throw errorOcupada(d, pendiente);
    if (e.estado !== "en_garantia")
      throw new ErrorLlega("Este envío no tiene plata en garantía; no hay nada que devolver.", 409);
    return reservarDevolucion(tx, d, e);
  });
  return obtenerEnvio(d, ctx, id);
}

// ---------- reclamo (Carmen) ----------

export type ReclamoVista = ReclamoPublico & { telefonoEnmascarado: string };

function motivoRetencion(r: Retencion, remitente: string): string | undefined {
  if (r === "confirmar_familiar")
    return `Esta plata se libera cuando ${remitente} confirme que habló contigo por el número de siempre.`;
  if (r === "24h") return "Por seguridad, esta plata queda retenida 24 horas antes de poder cobrarla.";
}

async function vistaReclamo(tx: Db, d: Deps, e: FilaEnvio): Promise<ReclamoVista> {
  const u = await usuario(tx, e.usuario_id);
  const remitente = nombreCorto(u.nombre);
  const retencion = e.estado === "en_garantia" ? retencionVigente(e, d.reloj()) : "ninguna";
  const local = e.comparativa.opciones.find((o) => o.id === "llega_local");
  return {
    codigo: e.codigo,
    remitenteNombre: remitente,
    montoUsd: e.monto,
    estado: e.estado,
    retenida: retencion !== "ninguna",
    motivoRetencion: motivoRetencion(retencion, remitente),
    pais: e.destinatario.pais,
    rieles: d.rieles.rielesDe(e.destinatario.pais),
    cotizacionLocal: local
      ? { monto: local.recibe.monto, moneda: local.recibe.moneda, fuente: local.fuente }
      : { monto: e.monto, moneda: "USD", fuente: "Sin cotización local disponible" },
    telefonoVerificado: e.telefono_verificado,
    otpDemo: d.config.demo && !e.telefono_verificado ? otpDe(d, e.id) : undefined,
    venceEn: iso(e.vence_en),
    telefonoEnmascarado: enmascararTelefono(e.destinatario.telefono),
  };
}

export async function reclamoPublico(d: Deps, codigo: string): Promise<ReclamoVista> {
  const [e] = await d.db.query<FilaEnvio>("select * from envios where codigo = $1", [codigo]);
  if (!e || e.estado === "revisado" || e.estado === "frenado")
    throw new ErrorLlega("Este link no existe o ya no está activo.", 404);
  return vistaReclamo(d.db, d, e);
}

/** 5 intentos cada 15 minutos: frena la fuerza bruta sin dejar a Carmen bloqueada para siempre. */
export async function verificarOtp(d: Deps, codigo: string, otp: string): Promise<ReclamoVista> {
  if (!/^\d{6}$/.test(otp)) throw new ErrorLlega("El código tiene 6 dígitos.");
  const res = await d.db.transaccion(async (tx) => {
    const e = await bloquearEnvio(tx, { codigo });
    if (e.telefono_verificado) return { quedan: -1 };
    const ahora = d.reloj();
    const ventanaNueva =
      !e.otp_ventana_desde || ahora.getTime() - new Date(e.otp_ventana_desde).getTime() >= VENTANA_OTP_MS;
    const intentos = ventanaNueva ? 0 : e.otp_intentos;
    if (intentos >= MAX_INTENTOS_OTP)
      throw new ErrorLlega("Hiciste demasiados intentos con el código. Espera 15 minutos y vuelve a intentarlo.", 429);
    const esperado = Buffer.from(e.otp_hash, "hex");
    const dado = Buffer.from(hashOtp(d, e.id, otp), "hex");
    if (!timingSafeEqual(esperado, dado)) {
      // El intento fallido se guarda (no se lanza aquí: lanzar desharía el conteo).
      await tx.query("update envios set otp_intentos = $2, otp_ventana_desde = $3::timestamptz where id = $1", [
        e.id,
        intentos + 1,
        ventanaNueva ? ahora.toISOString() : iso(e.otp_ventana_desde!),
      ]);
      return { quedan: MAX_INTENTOS_OTP - intentos - 1 };
    }
    await tx.query("update envios set telefono_verificado = true, actualizado_en = $2::timestamptz where id = $1", [
      e.id,
      ahora.toISOString(),
    ]);
    return { quedan: -1 };
  });
  if (res.quedan > 0)
    throw new ErrorLlega(`El código no coincide. Te quedan ${res.quedan} ${res.quedan === 1 ? "intento" : "intentos"}.`);
  if (res.quedan === 0)
    throw new ErrorLlega("El código no coincide y ya no quedan intentos por ahora. Espera 15 minutos.", 429);
  return reclamoPublico(d, codigo);
}

export interface EntradaCobro {
  modo: "local" | "dolares";
  riel?: string;
  cuenta?: Record<string, string>;
}

/**
 * Un solo movimiento por cobro, siempre desde la garantía: en dólares va a la billetera de Carmen;
 * en moneda local la rampa (simulada) compra los USDC y la plata vuelve a tesorería.
 */
export async function cobrar(
  d: Deps,
  codigo: string,
  inp: EntradaCobro,
): Promise<{ reclamo: ReclamoVista; cobro: Cobro; patas: PataPublica[] }> {
  const [previo] = await d.db.query<{ id: string }>("select id from envios where codigo = $1", [codigo]);
  if (previo) await resolverPendientes(d, { envioId: previo.id });

  let envioId = "";
  await moverPlata(d, async (tx) => {
    const e = await bloquearEnvio(tx, { codigo });
    envioId = e.id;
    const remitente = nombreCorto((await usuario(tx, e.usuario_id)).nombre);

    // Idempotente: un segundo toque con el mismo modo devuelve el mismo cobro, sin mover plata.
    if (e.estado === "pagado" || e.estado === "guardado") {
      if (e.cobro?.modo === inp.modo) return undefined;
      throw new ErrorLlega("Esta plata ya fue cobrada.", 409);
    }
    if (e.estado === "devuelto") throw new ErrorLlega(`Esta plata ya volvió a ${remitente}.`, 409);
    if (!e.telefono_verificado) throw new ErrorLlega("Primero verifica tu teléfono con el código.", 403);
    const ahora = d.reloj();
    if (new Date(e.vence_en) <= ahora) throw new ErrorLlega("Este envío venció y la plata vuelve a quien te la mandó.", 409);
    if (retencionVigente(e, ahora) !== "ninguna") throw new ErrorLlega("Esta plata todavía está retenida por seguridad.", 409);

    let cobro: Cobro;
    if (inp.modo === "local") {
      const riel = d.rieles.rielesDe(e.destinatario.pais).find((r) => r.id === inp.riel);
      if (!riel) throw new ErrorLlega("Ese medio de cobro no está disponible en tu país.");
      const v = d.rieles.validarCuenta(riel.id, inp.cuenta ?? {});
      if (!v.ok) throw new ErrorLlega(v.problemas.join(" ") || "Revisa los datos de tu cuenta.", 400, v.problemas);
      const local = e.comparativa.opciones.find((o) => o.id === "llega_local");
      cobro = {
        modo: "local",
        riel: riel.id,
        cuentaEnmascarada: enmascararCuenta(v.normalizada ?? inp.cuenta ?? {}),
        recibe: local?.recibe ?? { monto: e.monto, moneda: riel.moneda },
      };
    } else {
      cobro = { modo: "dolares", recibe: { monto: e.monto, moneda: "USD" } };
    }

    let hacia: `0x${string}` = d.config.tesoreria;
    let cuentaHacia = "tesoreria";
    if (inp.modo === "dolares") {
      // La billetera de Carmen (y su llave) queda guardada ANTES de que llegue plata.
      const dest = await destinatarioDe(tx, d, e.usuario_id, e.destinatario.telefono);
      hacia = dest.billetera_dir;
      cuentaHacia = `destinatario:${dest.id}`;
    }
    return reservar(tx, d, {
      tipo: inp.modo === "dolares" ? "reclamo" : "pago_local",
      envioId: e.id,
      centavos: aCentavos(e.monto),
      montoCadena: await montoGarantia(tx, e.id),
      origen: billetera(e.garantia_dir, e.garantia_llave_cifrada),
      desde: e.garantia_dir,
      hacia,
      cuentaDesde: `garantia:${e.id}`,
      cuentaHacia,
      cobro,
    });
  });

  const [e] = await d.db.query<FilaEnvio>("select * from envios where id = $1", [envioId]);
  const patas = await d.db.query<FilaPata>(
    "select * from patas where envio_id = $1 and ok and tipo in ('reclamo','pago_local') order by orden",
    [envioId],
  );
  return { reclamo: await vistaReclamo(d.db, d, e), cobro: e.cobro!, patas: patas.map(pataPublica) };
}

/**
 * Billetera custodial de quien recibe, una por (remitente, teléfono): cada María tiene su propia Carmen,
 * aunque el jurado use el mismo número de los escenarios. Queda bloqueada para que el barrido no la toque.
 */
async function destinatarioDe(tx: Db, d: Deps, usuarioId: string, telefono: string) {
  const buscar = () =>
    tx.query<{ id: string; billetera_dir: `0x${string}` }>(
      "select id, billetera_dir from destinatarios where usuario_id = $1 and telefono = $2 for update",
      [usuarioId, telefono],
    );
  let [dest] = await buscar();
  if (!dest) {
    const b = d.cadena.crearBilletera();
    await tx.query(
      `insert into destinatarios (id, usuario_id, telefono, billetera_dir, llave_cifrada, creado_en)
       values ($1, $2, $3, $4, $5, $6::timestamptz) on conflict (usuario_id, telefono) do nothing`,
      [randomUUID(), usuarioId, telefono, b.direccion, b.llaveCifrada, d.reloj().toISOString()],
    );
    [dest] = await buscar();
  }
  return dest;
}

// ---------- barrido (lo corre el cron) ----------

const QUIETO_MS = 10 * 60_000;

export interface ResultadoBarrido {
  /** Patas pendientes que se pudieron cerrar (confirmadas o descartadas). */
  resueltas: number;
  /** Garantías vencidas que volvieron a tesorería (y al saldo de María). */
  devueltas: number;
  /** Billeteras de Carmen con dólares guardados que volvieron a la custodia de tesorería. */
  barridas: number;
  /** Suma de lo que de verdad viajó en este barrido. */
  montoCadenaUsd: string;
  pendientes: number;
}

/**
 * Lo único que mueve plata sin que nadie toque un botón: resuelve patas pendientes, devuelve garantías
 * vencidas y devuelve a la custodia de tesorería los dólares guardados de Carmen tras un rato quietos
 * (el libro solo cambia de lugar: Carmen sigue teniendo sus dólares).
 */
export async function barrer(d: Deps, opciones: { quietoMs?: number } = {}): Promise<ResultadoBarrido> {
  const ahora = d.reloj();
  const res = { resueltas: 0, devueltas: 0, barridas: 0, total: BigInt(0), pendientes: 0 };
  const intentar = async (fase: (tx: Db) => Promise<Reserva | undefined>): Promise<boolean> => {
    try {
      const r = await d.db.transaccion(fase);
      if (!r || r.tipo === "hecha") return false;
      if (r.tipo === "ocupada") {
        res.pendientes++;
        return false;
      }
      const t = await ejecutar(d, r);
      if (!t.ok) {
        res.pendientes++;
        return false;
      }
      res.total += aMicro(r.montoCadena);
      return true;
    } catch (e) {
      console.error("[barrido]", e);
      res.pendientes++;
      return false;
    }
  };

  const p = await resolverPendientes(d);
  res.resueltas = p.resueltas;
  res.pendientes += p.pendientes;

  const vencidos = await d.db.query<{ id: string }>(
    "select id from envios where estado = 'en_garantia' and vence_en <= $1::timestamptz order by vence_en",
    [ahora.toISOString()],
  );
  for (const { id } of vencidos) {
    const ok = await intentar(async (tx) => {
      const [e] = await tx.query<FilaEnvio>("select * from envios where id = $1 for update", [id]);
      if (e.estado !== "en_garantia" || new Date(e.vence_en) > d.reloj()) return undefined;
      return reservarDevolucion(tx, d, e);
    });
    if (ok) res.devueltas++;
  }

  const quieto = new Date(ahora.getTime() - (opciones.quietoMs ?? QUIETO_MS)).toISOString();
  const cuentas = await d.db.query<{ cuenta: string }>(
    `select cuenta from asientos where cuenta like 'destinatario:%' group by cuenta having sum(debe) - sum(haber) > 0`,
  );
  for (const { cuenta } of cuentas) {
    const ok = await intentar(async (tx) => {
      const [b] = await tx.query<{ billetera_dir: `0x${string}`; llave_cifrada: string }>(
        "select billetera_dir, llave_cifrada from destinatarios where id = $1 for update",
        [cuenta.slice("destinatario:".length)],
      );
      // Recién cobrado se deja un rato a la vista, para que Carmen vea sus dólares en el explorador.
      const reciente = await contar(
        tx,
        `select count(*)::int as n from patas where ok and creado_en > $2::timestamptz
         and (lower(hacia) = lower($1) or lower(desde) = lower($1))`,
        [b.billetera_dir, quieto],
      );
      const centavos = await saldoCentavos(tx, cuenta);
      // En cadena se mueve lo que de verdad llegó (suma de lo que viajó), no el saldo del libro re-escalado.
      const enCadena = await esperadoEnCadena(tx, b.billetera_dir);
      if (reciente || centavos <= 0 || enCadena <= BigInt(0)) return undefined;
      return reservar(tx, d, {
        tipo: "barrido",
        repetible: true,
        centavos,
        montoCadena: deMicro(enCadena),
        origen: billetera(b.billetera_dir, b.llave_cifrada),
        desde: b.billetera_dir,
        hacia: d.config.tesoreria,
        cuentaDesde: cuenta,
        cuentaHacia: custodia(cuenta),
      });
    });
    if (ok) res.barridas++;
  }

  await d.db.query("delete from cupos where creado_en < $1::timestamptz", [new Date(ahora.getTime() - 2 * DIA).toISOString()]);
  return {
    resueltas: res.resueltas,
    devueltas: res.devueltas,
    barridas: res.barridas,
    montoCadenaUsd: deMicro(res.total),
    pendientes: res.pendientes,
  };
}
