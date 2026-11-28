import { getAddress } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { crearCadena } from "@/lib/cadena";
import { obtenerDb } from "@/lib/db";
import type { Config, Deps } from "@/lib/envios/deps";
import { rielesDe, validarCuenta } from "@/lib/rieles";
import { evaluarRiesgo } from "@/lib/riesgo";
import { compararRutas } from "@/lib/rutas";
import type { Cadena } from "@/lib/tipos";

/** La misma dirección que usa el módulo de cadena para la tesorería. */
function direccionTesoreria(cadena: Cadena): `0x${string}` {
  const e = process.env;
  const deLlave = e.TESORERIA_LLAVE
    ? privateKeyToAccount((e.TESORERIA_LLAVE.startsWith("0x") ? e.TESORERIA_LLAVE : `0x${e.TESORERIA_LLAVE}`) as `0x${string}`)
        .address
    : undefined;
  if (cadena.modo === "real") return deLlave!;
  return getAddress(e.TESORERIA_DIRECCION || deLlave || "0x000000000000000000000000000000000000dEaD");
}

/** Configuración desde el entorno; exportada para probarla. */
export function configDesdeEntorno(cadena: Cadena, e: NodeJS.ProcessEnv = process.env): Config {
  let secreto = e.LLAVE_MAESTRA;
  if (!secreto) {
    // En producción, el secreto de desarrollo dejaría derivar los OTP de cualquier envío.
    if (e.NODE_ENV === "production") throw new Error("Falta LLAVE_MAESTRA en producción: sin ella no hay OTP ni sesiones seguras.");
    console.warn("[llega] Falta LLAVE_MAESTRA: el OTP y las sesiones usan un secreto de desarrollo.");
    secreto = "llega-solo-desarrollo";
  }
  const demo = e.LLEGA_DEMO !== "0";
  const minutos = Number(e.DEMO_VIGENCIA_MIN || 120);
  return {
    demo,
    cargaUsd: e.DEMO_CARGA_USD || "300",
    escala: e.DEMO_ESCALA || "0.01",
    secreto,
    tesoreria: direccionTesoreria(cadena),
    // En demo la garantía dura poco: así la plata de prueba vuelve rápido a tesorería.
    vigenciaMs: demo && minutos > 0 ? minutos * 60_000 : 7 * 24 * 3600_000,
    topeGarantiasUsdc: e.DEMO_TOPE_GARANTIAS_USDC || "12",
    iaDiaria: Number(e.DEMO_IA_DIARIA || 1500),
  };
}

const global = globalThis as unknown as { __llegaDeps?: Promise<Deps> };

/** Dependencias reales, creadas una sola vez por proceso. */
export function obtenerDeps(): Promise<Deps> {
  global.__llegaDeps ??= (async () => {
    const cadena = crearCadena();
    const db = await obtenerDb();
    // Con plata real, una base que se borra al reiniciar perdería las llaves de las billeteras.
    if (cadena.modo === "real" && db.tipo === "pglite" && process.env.NODE_ENV === "production")
      throw new Error("Falta DATABASE_URL: la cadena real necesita una base de datos persistente.");
    return {
      db,
      cadena,
      riesgo: (e, o) => evaluarRiesgo(e, o?.sinIa ? { llm: null } : {}),
      rutas: compararRutas,
      rieles: { rielesDe, validarCuenta },
      reloj: () => new Date(),
      config: configDesdeEntorno(cadena),
    } satisfies Deps;
  })().catch((e) => {
    global.__llegaDeps = undefined;
    throw e;
  });
  return global.__llegaDeps;
}
