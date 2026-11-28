import type { Db } from "@/lib/db";
import type {
  Cadena,
  Comparativa,
  EntradaRiesgo,
  Pais,
  ResultadoRiesgo,
  Riel,
  ValidacionCuenta,
} from "@/lib/tipos";

export interface Config {
  /** Modo demo: tope por envío más bajo, cupos por IP/sesión y el código OTP se muestra en pantalla. */
  demo: boolean;
  /** Saldo mostrado de María al crear la sesión demo. */
  cargaUsd: string;
  /** Factor que se aplica al monto mostrado antes de mandarlo a la cadena (el faucet da poco USDC de prueba). */
  escala: string;
  /** Secreto para el hash del OTP y de las sesiones. */
  secreto: string;
  tesoreria: `0x${string}`;
  /** Cuánto dura un envío en garantía antes de volver a María. */
  vigenciaMs: number;
  /** En demo: USDC máximos en garantías abiertas a la vez (la tesorería de prueba es chica). */
  topeGarantiasUsdc: string;
  /** En demo: revisiones con IA por día, para todo el sitio. */
  iaDiaria: number;
}

export interface Deps {
  db: Db;
  cadena: Cadena;
  /** `sinIa`: se acabó el cupo diario de IA; el escudo decide solo con reglas. */
  riesgo: (e: EntradaRiesgo, opciones?: { sinIa?: boolean }) => Promise<ResultadoRiesgo>;
  rutas: (p: { montoUsd: string; destino: Pais }) => Promise<Comparativa>;
  rieles: {
    rielesDe(pais: Pais): Riel[];
    validarCuenta(rielId: string, datos: Record<string, string>): ValidacionCuenta;
  };
  reloj: () => Date;
  config: Config;
}

/** Error con mensaje simple para la persona y código HTTP. */
export class ErrorLlega extends Error {
  constructor(
    mensaje: string,
    public status = 400,
    public problemas: string[] = [],
  ) {
    super(mensaje);
  }
}

// ---------- montos: centavos enteros para no arrastrar errores de punto flotante ----------

export function aCentavos(monto: string | number): number {
  const texto = typeof monto === "number" ? String(monto) : monto.trim();
  if (!/^\d+(\.\d{1,2})?$/.test(texto)) throw new ErrorLlega("El monto debe ser un número con máximo 2 decimales.");
  const [ent, dec = ""] = texto.split(".");
  return Number(ent) * 100 + Number(dec.padEnd(2, "0"));
}

export function deCentavos(c: number): string {
  return `${Math.floor(c / 100)}.${String(c % 100).padStart(2, "0")}`;
}

/** Monto que viaja por la cadena: centavos × escala, redondeado a 6 decimales (USDC). */
export function montoCadena(c: number, escala: string): string {
  const m = /^(\d+)(?:\.(\d{1,6}))?$/.exec(escala.trim());
  if (!m) throw new Error(`DEMO_ESCALA inválida: "${escala}"`);
  const escalaMicro = Number(m[1]) * 1e6 + Number((m[2] ?? "").padEnd(6, "0"));
  const micro = Math.round((c * escalaMicro) / 100);
  if (micro <= 0) throw new ErrorLlega("El monto es demasiado pequeño para enviarlo.");
  return `${Math.floor(micro / 1e6)}.${String(micro % 1e6).padStart(6, "0")}`;
}

const formato = new Intl.NumberFormat("es-CO", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/** 200000 → "US$2.000,00" */
export function usd(c: number): string {
  return `US$${formato.format(c / 100)}`;
}
