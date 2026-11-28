import { createHmac, randomBytes, randomUUID, timingSafeEqual } from "node:crypto";
import type { Db } from "@/lib/db";
import type {
  Billetera,
  Cobro,
  Comparativa,
  Destinatario,
  EntradaRiesgo,
  Envio,
  EstadoEnvio,
  ReclamoPublico,
  ResultadoRiesgo,
  ResultadoTransferencia,
  Retencion,
  Revision,
} from "@/lib/tipos";
import { aCentavos, deCentavos, ErrorLlega, montoCadena, usd, type Deps } from "./deps";
import {
  asentar,
  custodia,
  ejecutarPata,
  pataExitosa,
  pataPublica,
  saldoCentavos,
  saldoDe,
  type FilaPata,
  type PataPublica,
} from "./libro";

// ---------- reglas ----------

const COMISION = 1; // centavos: US$0,01 por envío
const HORA = 3600_000;
const VIGENCIA_MS = 7 * 24 * HORA;
const RETENCION_MS = 24 * HORA;
const SESION_MS = 7 * 24 * HORA;
const MAX_INTENTOS_OTP = 5;

export const LIMITES = {
  porEnvio: 50_000,
  mensual: 200_000, // ventana móvil de 30 días
  demoPorEnvio: 30_000,
  demoEnviosDiaSesion: 10,
  // Por IP más holgado que por sesión: el jurado puede compartir la misma red.
  demoEnviosDiaIp: 60,
  demoRevisionesDiaSesion: 40,
  demoRevisionesDiaIp: 200,
  demoSesionesDiaIp: 30,
};

const TRANSICIONES: Record<EstadoEnvio, EstadoEnvio[]> = {
  revisado: ["frenado", "en_garantia", "devuelto"],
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

const CON_PLATA = "('en_garantia','reclamado','pagado','guardado')";

const ERROR_CADENA = "No pudimos mover la plata en la red en este momento. Intenta de nuevo en un rato.";
const ERROR_TESORERIA = "La demo se quedó sin dólares de prueba por ahora. Intenta de nuevo en un rato.";
const ERROR_INCIERTO =
  "Estamos confirmando tu movimiento en la red. Revisa de nuevo en unos minutos; no se cobrará dos veces.";

/** Resultado de un paso que mueve plata: los errores de cadena se devuelven (lanzar desharía lo ya registrado). */
interface Paso {
  id: string;
  error?: string;
  incierto?: boolean;
}

const fallo = (id: string, r: ResultadoTransferencia): Paso => ({ id, error: r.error ?? ERROR_CADENA, incierto: !!r.incierto });

function siFallo(p: Paso) {
  if (p.error === undefined) return;
  throw p.incierto ? new ErrorLlega(ERROR_INCIERTO, 503) : new ErrorLlega(p.error, 502);
}

// ---------- filas ----------

interface FilaUsuario {
  id: string;
  nombre: string;
  billetera_dir: `0x${string}`;
  llave_cifrada: string;
  historial: EntradaRiesgo["historial"];
}

interface FilaEnvio {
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
  telefono_verificado: boolean;
  cobro: Cobro | null;
  vence_en: Date;
  creado_en: Date;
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

async function mover(tx: Db, d: Deps, e: FilaEnvio, a: EstadoEnvio): Promise<void> {
  if (!puedePasar(e.estado, a)) throw new Error(`Transición no permitida: ${e.estado} → ${a}`);
  const filas = await tx.query(
    "update envios set estado = $3, ultimo_error = null, actualizado_en = $4::timestamptz where id = $1 and estado = $2 returning id",
    [e.id, e.estado, a, d.reloj().toISOString()],
  );
  if (!filas.length) throw new Error(`El envío ${e.id} cambió de estado mientras se procesaba`);
  e.estado = a;
}

async function anotarError(tx: Db, d: Deps, envioId: string, error?: string) {
  await tx.query("update envios set ultimo_error = $2, actualizado_en = $3::timestamptz where id = $1", [
    envioId,
    error ?? "error desconocido",
    d.reloj().toISOString(),
  ]);
}

function retencionVigente(e: FilaEnvio, ahora: Date): Retencion {
  if (e.retencion === "24h" && e.retencion_hasta && new Date(e.retencion_hasta) <= ahora) return "ninguna";
  return e.retencion;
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

/** Centavos que este envío todavía tiene que sacar de la billetera de María (garantía y comisión pendientes). */
async function faltaPorMover(tx: Db, envioId: string | undefined, centavos: number): Promise<number> {
  if (!envioId) return centavos + COMISION;
  const garantia = await pataExitosa(tx, "garantia", envioId);
  const comision = await pataExitosa(tx, "comision", envioId);
  return (garantia ? 0 : centavos) + (comision ? 0 : COMISION);
}

// ---------- límites ----------

async function contar(tx: Db, sql: string, params: unknown[]): Promise<number> {
  const [f] = await tx.query<{ n: number }>(sql, params);
  return Number(f.n);
}

async function verificarLimites(tx: Db, d: Deps, usuarioId: string, ip: string, centavos: number) {
  const ahora = d.reloj();
  if (centavos > LIMITES.porEnvio) throw new ErrorLlega(`Puedes enviar hasta ${usd(LIMITES.porEnvio)} por envío.`);
  if (d.config.demo && centavos > LIMITES.demoPorEnvio)
    throw new ErrorLlega(`En la demo puedes enviar hasta ${usd(LIMITES.demoPorEnvio)} por envío.`);

  const hace30 = new Date(ahora.getTime() - 30 * 24 * HORA).toISOString();
  const [f] = await tx.query<{ s: string }>(
    `select coalesce(sum(monto), 0)::text as s from envios
     where usuario_id = $1 and estado in ${CON_PLATA} and creado_en > $2::timestamptz`,
    [usuarioId, hace30],
  );
  const usado = Math.round(Number(f.s) * 100);
  if (usado + centavos > LIMITES.mensual)
    throw new ErrorLlega(
      `Con este envío pasarías el límite de ${usd(LIMITES.mensual)} en 30 días. Te quedan ${usd(Math.max(0, LIMITES.mensual - usado))}.`,
    );

  if (!d.config.demo) return;
  const hace24 = new Date(ahora.getTime() - 24 * HORA).toISOString();
  const deSesion = await contar(
    tx,
    `select count(*)::int as n from envios where usuario_id = $1 and estado in ${CON_PLATA} and creado_en > $2::timestamptz`,
    [usuarioId, hace24],
  );
  const deIp = await contar(
    tx,
    `select count(*)::int as n from envios where ip = $1 and estado in ${CON_PLATA} and creado_en > $2::timestamptz`,
    [ip, hace24],
  );
  if (deSesion >= LIMITES.demoEnviosDiaSesion || deIp >= LIMITES.demoEnviosDiaIp)
    throw new ErrorLlega("Llegaste al máximo de envíos de prueba por hoy. Vuelve mañana.", 429);
}

// ---------- sesión demo ----------

// Envíos previos sintéticos: le dan al escudo contra qué comparar («mamá, cambié de número»).
const HISTORIAL_DEMO = [
  { nombre: "Carmen Rojas", relacion: "mamá", telefono: "+584121234567", montoUsd: "40.00", dias: 32 },
  { nombre: "Carmen Rojas", relacion: "mamá", telefono: "+584121234567", montoUsd: "35.00", dias: 63 },
  { nombre: "Carmen Rojas", relacion: "mamá", telefono: "+584121234567", montoUsd: "50.00", dias: 94 },
];

export interface SesionDemo {
  token: string;
  usuario: { nombre: string; direccion: `0x${string}`; enlace: string };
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
 * Crea a María (sintética) con billetera y su saldo de prueba. El saldo vive solo en el libro, custodiado por
 * tesorería: cada envío lo carga en cadena justo a tiempo. Con una sesión válida, la reutiliza.
 */
export async function crearSesionDemo(d: Deps, ctx: { ip: string; token?: string }): Promise<SesionDemo> {
  const ahora = d.reloj();
  let token = ctx.token;
  let usuarioId = await usuarioDeSesion(d, token);

  if (!usuarioId) {
    if (d.config.demo) {
      const n = await contar(
        d.db,
        "select count(*)::int as n from sesiones where ip = $1 and creado_en > $2::timestamptz",
        [ctx.ip, new Date(ahora.getTime() - 24 * HORA).toISOString()],
      );
      if (n >= LIMITES.demoSesionesDiaIp)
        throw new ErrorLlega("Ya se crearon muchas sesiones de prueba desde tu red hoy. Vuelve mañana.", 429);
    }
    const b = d.cadena.crearBilletera();
    const uid = randomUUID();
    token = randomBytes(32).toString("base64url");
    const historial = HISTORIAL_DEMO.map(({ dias, ...h }) => ({
      ...h,
      fecha: new Date(ahora.getTime() - dias * 24 * HORA).toISOString(),
    }));
    await d.db.transaccion(async (tx) => {
      await tx.query(
        `insert into usuarios (id, nombre, billetera_dir, llave_cifrada, historial, creado_en)
         values ($1, $2, $3, $4, $5::text::jsonb, $6::timestamptz)`,
        [uid, "María Fernanda Rojas", b.direccion, b.llaveCifrada, JSON.stringify(historial), ahora.toISOString()],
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
  return {
    token: token!,
    usuario: { nombre: u.nombre, direccion: u.billetera_dir, enlace: d.cadena.enlaceDireccion(u.billetera_dir) },
    saldoUsd: deCentavos(await saldoDe(d.db, `remitente:${u.id}`)),
  };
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
  await verificarLimites(d.db, d, u.id, ctx.ip, centavos);

  if (d.config.demo) {
    const hace24 = new Date(d.reloj().getTime() - 24 * HORA).toISOString();
    const deSesion = await contar(
      d.db,
      "select count(*)::int as n from revisiones where usuario_id = $1 and creado_en > $2::timestamptz",
      [u.id, hace24],
    );
    const deIp = await contar(
      d.db,
      "select count(*)::int as n from revisiones where ip = $1 and creado_en > $2::timestamptz",
      [ctx.ip, hace24],
    );
    if (deSesion >= LIMITES.demoRevisionesDiaSesion || deIp >= LIMITES.demoRevisionesDiaIp)
      throw new ErrorLlega("Llegaste al máximo de revisiones de prueba por hoy. Vuelve mañana.", 429);
  }

  const previos = await d.db.query<{ destinatario: Destinatario; monto: string; creado_en: Date }>(
    `select destinatario, monto::text as monto, creado_en from envios
     where usuario_id = $1 and estado in ${CON_PLATA} order by creado_en desc limit 20`,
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
      d.riesgo(entrada),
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

// ---------- confirmar (mueve a garantía + comisión) ----------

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
  const res = await d.db.transaccion(async (tx): Promise<Paso> => {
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
    // Idempotente: repetir la confirmación devuelve el mismo envío sin mover plata otra vez.
    if (e && e.estado !== "revisado" && !(e.estado === "frenado" && decision === "insistir")) return { id: e.id };

    const centavos = aCentavos(rev.entrada.montoUsd);
    if (decision !== "frenar") {
      await verificarLimites(tx, d, u.id, ctx.ip, centavos);
      const necesita = await faltaPorMover(tx, e?.id, centavos);
      const saldo = await saldoDe(tx, `remitente:${u.id}`);
      if (saldo < necesita)
        throw new ErrorLlega(
          `No te alcanza el saldo: tienes ${usd(saldo)} y este envío necesita ${usd(necesita)} (incluye la comisión de ${usd(COMISION)}).`,
        );
    }

    const ahora = d.reloj();
    if (!e) {
      const id = randomUUID();
      const g = d.cadena.crearBilletera();
      const codigo = codigoReclamo();
      [e] = await tx.query<FilaEnvio>(
        `insert into envios (id, codigo, usuario_id, revision_id, ip, destinatario, monto, comision, estado, retencion,
           riesgo, comparativa, garantia_dir, garantia_llave_cifrada, otp_hash, vence_en, creado_en, actualizado_en)
         values ($1, $2, $3, $4, $5, $6::text::jsonb, $7::numeric, $8::numeric, 'revisado', 'ninguna',
           $9::text::jsonb, $10::text::jsonb, $11, $12, $13, $14::timestamptz, $15::timestamptz, $15::timestamptz)
         returning *`,
        [
          id,
          codigo,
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
          new Date(ahora.getTime() + VIGENCIA_MS).toISOString(),
          ahora.toISOString(),
        ],
      );
    }
    if (decision === "frenar") {
      await mover(tx, d, e, "frenado");
      return { id: e.id };
    }

    // Carga justo a tiempo: tesorería solo pone en la billetera de María lo que este envío va a mover.
    const enBilletera = await saldoCentavos(tx, `remitente:${u.id}`);
    const falta = (await faltaPorMover(tx, e.id, centavos)) - enBilletera;
    if (falta > 0) {
      const carga = await ejecutarPata(tx, d, {
        tipo: "carga",
        repetible: true,
        envioId: e.id,
        usuarioId: u.id,
        centavos: falta,
        origen: "tesoreria",
        desde: d.config.tesoreria,
        hacia: u.billetera_dir,
        cuentaDesde: custodia(`remitente:${u.id}`),
        cuentaHacia: `remitente:${u.id}`,
      });
      if (!carga.ok) {
        await anotarError(tx, d, e.id, carga.error);
        // Si a tesorería se le acabó el USDC de prueba, decirlo tal cual (no es culpa del saldo de María).
        return /saldo|insufficient|balance/i.test(carga.error ?? "") && !carga.incierto
          ? { id: e.id, error: ERROR_TESORERIA }
          : fallo(e.id, carga);
      }
    }

    const origen = billetera(u.billetera_dir, u.llave_cifrada);
    const garantia = await ejecutarPata(tx, d, {
      tipo: "garantia",
      envioId: e.id,
      centavos,
      origen,
      desde: u.billetera_dir,
      hacia: e.garantia_dir,
      cuentaDesde: `remitente:${u.id}`,
      cuentaHacia: `garantia:${e.id}`,
    });
    if (!garantia.ok) {
      await anotarError(tx, d, e.id, garantia.error);
      return fallo(e.id, garantia);
    }
    const comision = await ejecutarPata(tx, d, {
      tipo: "comision",
      envioId: e.id,
      centavos: COMISION,
      origen,
      desde: u.billetera_dir,
      hacia: d.config.tesoreria,
      cuentaDesde: `remitente:${u.id}`,
      cuentaHacia: "comisiones",
    });
    if (!comision.ok) {
      await anotarError(tx, d, e.id, comision.error);
      return fallo(e.id, comision);
    }

    const retencion: Retencion =
      decision === "retener" ? "confirmar_familiar" : decision === "insistir" ? "24h" : "ninguna";
    await tx.query(
      `update envios set retencion = $2, retencion_hasta = $3::timestamptz, confirmacion_texto = $4, vence_en = $5::timestamptz
       where id = $1`,
      [
        e.id,
        retencion,
        retencion === "24h" ? new Date(ahora.getTime() + RETENCION_MS).toISOString() : null,
        decision === "insistir" ? texto : null,
        new Date(ahora.getTime() + VIGENCIA_MS).toISOString(),
      ],
    );
    await mover(tx, d, e, "en_garantia");
    return { id: e.id };
  });

  siFallo(res);
  return obtenerEnvio(d, ctx, res.id);
}

// ---------- devolución y vencimiento perezoso ----------

/** Devuelve la garantía a María. Requiere la fila bloqueada. No lanza después de mover plata. */
async function devolver(tx: Db, d: Deps, e: FilaEnvio): Promise<Paso> {
  const u = await usuario(tx, e.usuario_id);
  const r = await ejecutarPata(tx, d, {
    tipo: "devolucion",
    envioId: e.id,
    centavos: aCentavos(e.monto),
    origen: billetera(e.garantia_dir, e.garantia_llave_cifrada),
    desde: e.garantia_dir,
    hacia: u.billetera_dir,
    cuentaDesde: `garantia:${e.id}`,
    cuentaHacia: `remitente:${u.id}`,
  });
  if (!r.ok) {
    await anotarError(tx, d, e.id, r.error);
    return fallo(e.id, r);
  }
  await mover(tx, d, e, "devuelto");
  return { id: e.id };
}

/** Si el envío pasó 7 días en garantía sin reclamo, la plata vuelve a María al primer intento de leerlo. */
async function vencerSiToca(d: Deps, por: { id?: string; codigo?: string }) {
  const [f] = await d.db.query<{ id: string; estado: EstadoEnvio; vence_en: Date }>(
    por.id ? "select id, estado, vence_en from envios where id = $1" : "select id, estado, vence_en from envios where codigo = $1",
    [por.id ?? por.codigo],
  );
  if (!f || f.estado !== "en_garantia" || new Date(f.vence_en) > d.reloj()) return;
  await d.db.transaccion(async (tx) => {
    const [e] = await tx.query<FilaEnvio>("select * from envios where id = $1 for update", [f.id]);
    if (e.estado === "en_garantia" && new Date(e.vence_en) <= d.reloj()) await devolver(tx, d, e);
  });
}

// ---------- lecturas para María ----------

async function presentar(tx: Db, d: Deps, e: FilaEnvio, origen: string): Promise<Envio> {
  const patas = await tx.query<FilaPata>("select * from patas where envio_id = $1 order by orden", [e.id]);
  const retencion = retencionVigente(e, d.reloj());
  return {
    id: e.id,
    codigo: e.codigo,
    estado: e.estado,
    retencion,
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
  await vencerSiToca(d, { id });
  const [e] = await d.db.query<FilaEnvio>("select * from envios where id = $1 and usuario_id = $2", [id, ctx.usuarioId]);
  if (!e) throw new ErrorLlega("No encontramos ese envío.", 404);
  return presentar(d.db, d, e, ctx.origen);
}

export async function confirmarFamiliar(d: Deps, ctx: Contexto, id: string): Promise<Envio> {
  await vencerSiToca(d, { id });
  await d.db.transaccion(async (tx) => {
    const e = await bloquearEnvio(tx, { id, usuarioId: ctx.usuarioId });
    if (e.estado !== "en_garantia") throw new ErrorLlega("Este envío ya no está en garantía.", 409);
    if (e.retencion === "24h")
      throw new ErrorLlega("Esta retención es de 24 horas por seguridad y se levanta sola.", 409);
    if (e.retencion === "confirmar_familiar")
      await tx.query("update envios set retencion = 'ninguna', actualizado_en = $2::timestamptz where id = $1", [
        id,
        d.reloj().toISOString(),
      ]);
  });
  return obtenerEnvio(d, ctx, id);
}

export async function cancelar(d: Deps, ctx: Contexto, id: string): Promise<Envio> {
  await vencerSiToca(d, { id });
  const res = await d.db.transaccion(async (tx): Promise<Paso> => {
    const e = await bloquearEnvio(tx, { id, usuarioId: ctx.usuarioId });
    if (e.estado === "devuelto") return { id };
    if (e.estado === "reclamado" || e.estado === "pagado" || e.estado === "guardado")
      throw new ErrorLlega(`${e.destinatario.nombre} ya reclamó esta plata; ya no se puede cancelar.`, 409);
    const enGarantia =
      e.estado === "en_garantia" || (e.estado === "revisado" && (await pataExitosa(tx, "garantia", id)));
    if (!enGarantia) throw new ErrorLlega("Este envío no tiene plata en garantía; no hay nada que devolver.", 409);
    return devolver(tx, d, e);
  });
  siFallo(res);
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
  await vencerSiToca(d, { codigo });
  const [e] = await d.db.query<FilaEnvio>("select * from envios where codigo = $1", [codigo]);
  if (!e || e.estado === "revisado" || e.estado === "frenado")
    throw new ErrorLlega("Este link no existe o ya no está activo.", 404);
  return vistaReclamo(d.db, d, e);
}

export async function verificarOtp(d: Deps, codigo: string, otp: string): Promise<ReclamoVista> {
  if (!/^\d{6}$/.test(otp)) throw new ErrorLlega("El código tiene 6 dígitos.");
  await vencerSiToca(d, { codigo });
  const res = await d.db.transaccion(async (tx) => {
    const e = await bloquearEnvio(tx, { codigo });
    if (e.telefono_verificado) return { quedan: -1 };
    if (e.otp_intentos >= MAX_INTENTOS_OTP)
      throw new ErrorLlega("Hiciste demasiados intentos con el código. Pídele a quien te envió que te contacte.", 429);
    const esperado = Buffer.from(e.otp_hash, "hex");
    const dado = Buffer.from(hashOtp(d, e.id, otp), "hex");
    if (!timingSafeEqual(esperado, dado)) {
      // El intento fallido se guarda (no se lanza aquí: lanzar desharía el conteo).
      await tx.query("update envios set otp_intentos = otp_intentos + 1 where id = $1", [e.id]);
      return { quedan: MAX_INTENTOS_OTP - e.otp_intentos - 1 };
    }
    await tx.query("update envios set telefono_verificado = true, actualizado_en = $2::timestamptz where id = $1", [
      e.id,
      d.reloj().toISOString(),
    ]);
    return { quedan: -1 };
  });
  if (res.quedan > 0)
    throw new ErrorLlega(`El código no coincide. Te quedan ${res.quedan} ${res.quedan === 1 ? "intento" : "intentos"}.`);
  if (res.quedan === 0) throw new ErrorLlega("El código no coincide y ya no quedan intentos.", 429);
  return reclamoPublico(d, codigo);
}

export interface EntradaCobro {
  modo: "local" | "dolares";
  riel?: string;
  cuenta?: Record<string, string>;
}

export async function cobrar(
  d: Deps,
  codigo: string,
  inp: EntradaCobro,
): Promise<{ reclamo: ReclamoVista; cobro: Cobro; patas: PataPublica[] }> {
  await vencerSiToca(d, { codigo });
  const res = await d.db.transaccion(async (tx): Promise<Paso> => {
    const e = await bloquearEnvio(tx, { codigo });
    const remitente = nombreCorto((await usuario(tx, e.usuario_id)).nombre);

    // Idempotente: un segundo toque con el mismo modo devuelve el mismo cobro, sin mover plata.
    if (e.estado === "pagado" || e.estado === "guardado") {
      if (e.cobro?.modo === inp.modo) return { id: e.id };
      throw new ErrorLlega("Esta plata ya fue cobrada.", 409);
    }
    if (e.estado === "devuelto") throw new ErrorLlega(`Esta plata ya volvió a ${remitente}.`, 409);
    if (!e.telefono_verificado) throw new ErrorLlega("Primero verifica tu teléfono con el código.", 403);
    if (e.estado === "en_garantia") {
      const ahora = d.reloj();
      if (new Date(e.vence_en) <= ahora) throw new ErrorLlega("Este envío venció y la plata vuelve a quien te la mandó.", 409);
      if (retencionVigente(e, ahora) !== "ninguna")
        throw new ErrorLlega("Esta plata todavía está retenida por seguridad.", 409);
    }

    let cobro: Cobro;
    if (inp.modo === "local") {
      const riel = d.rieles.rielesDe(e.destinatario.pais).find((r) => r.id === inp.riel);
      if (!riel) throw new ErrorLlega("Ese medio de cobro no está disponible en tu país.");
      const v = d.rieles.validarCuenta(riel.id, inp.cuenta ?? {});
      if (!v.ok) throw new ErrorLlega(v.problemas.join(" ") || "Revisa los datos de tu cuenta.");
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

    const destinatarioId = e.destinatario_id ?? (await destinatarioDe(tx, d, e.destinatario.telefono));
    const [dest] = await tx.query<{ billetera_dir: `0x${string}`; llave_cifrada: string }>(
      // Bloqueo: el barrido no puede vaciar la billetera de Carmen en medio de un cobro.
      "select billetera_dir, llave_cifrada from destinatarios where id = $1 for update",
      [destinatarioId],
    );
    const centavos = aCentavos(e.monto);
    const guardarCobro = () =>
      tx.query(
        "update envios set cobro = $2::text::jsonb, destinatario_id = $3, actualizado_en = $4::timestamptz where id = $1",
        [e.id, JSON.stringify(cobro), destinatarioId, d.reloj().toISOString()],
      );

    if (e.estado === "en_garantia") {
      const r = await ejecutarPata(tx, d, {
        tipo: "reclamo",
        envioId: e.id,
        centavos,
        origen: billetera(e.garantia_dir, e.garantia_llave_cifrada),
        desde: e.garantia_dir,
        hacia: dest.billetera_dir,
        cuentaDesde: `garantia:${e.id}`,
        cuentaHacia: `destinatario:${destinatarioId}`,
      });
      if (!r.ok) {
        await anotarError(tx, d, e.id, r.error);
        return fallo(e.id, r);
      }
      await guardarCobro();
      await mover(tx, d, e, "reclamado");
    }
    if (inp.modo === "dolares") {
      await guardarCobro();
      await mover(tx, d, e, "guardado");
      return { id: e.id };
    }
    // Rampa de salida simulada: Carmen le entrega los USDC a tesorería y recibe la moneda local.
    const p = await ejecutarPata(tx, d, {
      tipo: "pago_local",
      envioId: e.id,
      centavos,
      origen: billetera(dest.billetera_dir, dest.llave_cifrada),
      desde: dest.billetera_dir,
      hacia: d.config.tesoreria,
      cuentaDesde: `destinatario:${destinatarioId}`,
      cuentaHacia: "tesoreria",
    });
    if (!p.ok) {
      await anotarError(tx, d, e.id, p.error);
      return fallo(e.id, p);
    }
    await guardarCobro();
    await mover(tx, d, e, "pagado");
    return { id: e.id };
  });

  siFallo(res);
  const [e] = await d.db.query<FilaEnvio>("select * from envios where id = $1", [res.id]);
  const patas = await d.db.query<FilaPata>(
    "select * from patas where envio_id = $1 and tipo in ('reclamo','pago_local') order by orden",
    [res.id],
  );
  return { reclamo: await vistaReclamo(d.db, d, e), cobro: e.cobro!, patas: patas.map(pataPublica) };
}

/** Billetera custodial de quien recibe, una por teléfono: ahí quedan sus dólares si decide guardarlos. */
async function destinatarioDe(tx: Db, d: Deps, telefono: string): Promise<string> {
  const [hay] = await tx.query<{ id: string }>("select id from destinatarios where telefono = $1", [telefono]);
  if (hay) return hay.id;
  const b = d.cadena.crearBilletera();
  await tx.query(
    `insert into destinatarios (id, telefono, billetera_dir, llave_cifrada, creado_en)
     values ($1, $2, $3, $4, $5::timestamptz) on conflict (telefono) do nothing`,
    [randomUUID(), telefono, b.direccion, b.llaveCifrada, d.reloj().toISOString()],
  );
  const [f] = await tx.query<{ id: string }>("select id from destinatarios where telefono = $1", [telefono]);
  return f.id;
}

// ---------- barrido ----------

const QUIETO_MS = 10 * 60_000;

export interface ResultadoBarrido {
  barridas: number;
  montoCadenaUsd: string;
  pendientes: number;
}

/**
 * Devuelve a tesorería el USDC de prueba que quedó en billeteras custodiales (María tras una devolución,
 * Carmen tras guardar en dólares y un rato quieta). El libro solo cambia de lugar, no de dueño:
 * la cuenta pasa a `custodia:` y cada quien sigue teniendo lo suyo.
 * Las garantías terminan en cero por construcción; las vencidas se devuelven primero.
 */
export async function barrer(d: Deps, opciones: { quietoMs?: number } = {}): Promise<ResultadoBarrido> {
  const ahora = d.reloj();
  const quieto = new Date(ahora.getTime() - (opciones.quietoMs ?? QUIETO_MS)).toISOString();
  const res = { barridas: 0, total: 0, pendientes: 0 };

  const vencidos = await d.db.query<{ id: string }>(
    "select id from envios where estado = 'en_garantia' and vence_en <= $1::timestamptz",
    [ahora.toISOString()],
  );
  for (const { id } of vencidos) await vencerSiToca(d, { id });

  const cuentas = await d.db.query<{ cuenta: string }>(
    `select cuenta from asientos where cuenta like 'remitente:%' or cuenta like 'destinatario:%'
     group by cuenta having sum(debe) - sum(haber) > 0`,
  );
  for (const { cuenta } of cuentas) {
    const [tipo, id] = cuenta.split(":");
    try {
      const r = await d.db.transaccion(async (tx) => {
        let b: { billetera_dir: `0x${string}`; llave_cifrada: string } | undefined;
        if (tipo === "remitente") {
          [b] = await tx.query("select billetera_dir, llave_cifrada from usuarios where id = $1 for update", [id]);
        } else {
          [b] = await tx.query("select billetera_dir, llave_cifrada from destinatarios where id = $1 for update", [id]);
          // Un cobro a medias (reclamado, falta el pago local) necesita esa plata en la billetera de Carmen.
          const ocupada = await contar(
            tx,
            `select count(*)::int as n from envios where destinatario_id = $1 and estado = 'reclamado'`,
            [id],
          );
          const reciente = await contar(
            tx,
            `select count(*)::int as n from patas where ok and creado_en > $2::timestamptz
             and (lower(hacia) = lower($1) or lower(desde) = lower($1))`,
            [b?.billetera_dir, quieto],
          );
          if (ocupada || reciente) return undefined;
        }
        const centavos = await saldoCentavos(tx, cuenta);
        if (!b || centavos <= 0) return undefined;
        const r = await ejecutarPata(tx, d, {
          tipo: "barrido",
          repetible: true,
          usuarioId: tipo === "remitente" ? id : undefined,
          centavos,
          origen: billetera(b.billetera_dir, b.llave_cifrada),
          desde: b.billetera_dir,
          hacia: d.config.tesoreria,
          cuentaDesde: cuenta,
          cuentaHacia: custodia(cuenta),
        });
        return { r, centavos };
      });
      if (!r) continue;
      if (r.r.ok) {
        res.barridas++;
        res.total += Number(montoCadena(r.centavos, d.config.escala));
      } else res.pendientes++;
    } catch (e) {
      console.error(`barrido: no se pudo barrer ${cuenta}`, e);
      res.pendientes++;
    }
  }
  return { barridas: res.barridas, montoCadenaUsd: res.total.toFixed(6), pendientes: res.pendientes };
}
