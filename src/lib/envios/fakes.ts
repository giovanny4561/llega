// Dobles de prueba: cadena con saldos en memoria y fallas a pedido, riesgo/rutas/rieles fijos y reloj manual.
import { randomBytes } from "node:crypto";
import { crearDbMemoria } from "@/lib/db";
import type {
  Cadena,
  Comparativa,
  NivelRiesgo,
  Pais,
  ResultadoRiesgo,
  ResultadoTransferencia,
  Riel,
} from "@/lib/tipos";
import type { Config, Deps } from "./deps";

export const TESORERIA = "0x7e50000000000000000000000000000000000001" as const;

/** Cómo responde la próxima transferencia: "incierto_si" = se movió pero no se pudo confirmar. */
export type Respuesta = "ok" | "falla" | "incierto_si" | "incierto_no";

const aMicro = (s: string) => BigInt(Math.round(Number(s) * 1e6));

export function cadenaFalsa() {
  const saldos = new Map<string, bigint>([[TESORERIA.toLowerCase(), BigInt(1e15)]]);
  const cola: Respuesta[] = [];
  const llamadas: { desde: string; hacia: string; monto: string }[] = [];
  let n = 0;
  const cadena: Cadena & { cola: Respuesta[]; llamadas: typeof llamadas; vaciar(dir: string): void } = {
    modo: "simulado",
    red: "base-sepolia",
    cola,
    llamadas,
    vaciar: (dir) => void saldos.set(dir.toLowerCase(), BigInt(0)),
    crearBilletera: () => ({ direccion: `0x${randomBytes(20).toString("hex")}`, llaveCifrada: "falsa" }),
    direccionDe: (b) => b.direccion,
    async transferir(origen, destino, monto): Promise<ResultadoTransferencia> {
      const desde = (origen === "tesoreria" ? TESORERIA : origen.direccion).toLowerCase();
      llamadas.push({ desde, hacia: destino.toLowerCase(), monto });
      await new Promise((r) => setTimeout(r, 2)); // deja que otra petición se cruce
      const base = { modo: "simulado" as const, red: "base-sepolia" as const, ms: 2 };
      const resp = cola.shift() ?? "ok";
      if (resp === "falla") return { ...base, ok: false, error: "La red no respondió." };
      const v = aMicro(monto);
      // Mismo texto que el módulo de cadena real cuando falta saldo.
      if ((saldos.get(desde) ?? BigInt(0)) < v)
        return { ...base, ok: false, error: "No hay saldo suficiente para hacer este movimiento." };
      if (resp !== "incierto_no") {
        saldos.set(desde, (saldos.get(desde) ?? BigInt(0)) - v);
        saldos.set(destino.toLowerCase(), (saldos.get(destino.toLowerCase()) ?? BigInt(0)) + v);
      }
      if (resp !== "ok") return { ...base, ok: false, incierto: true, error: "Sin confirmación." };
      return { ...base, ok: true, txHash: `0x${(++n).toString(16).padStart(64, "0")}` };
    },
    saldoUsd: async (dir) => ((Number(saldos.get(dir.toLowerCase()) ?? BigInt(0)) / 1e6).toFixed(6)),
    enlaceTx: (h) => `https://explorador.test/tx/${h}`,
    enlaceDireccion: (d) => `https://explorador.test/address/${d}`,
  };
  return cadena;
}

export function riesgoFijo(nivel: NivelRiesgo): ResultadoRiesgo {
  const accion = nivel === "bajo" ? "enviar" : nivel === "medio" ? "retener" : "frenar";
  return { nivel, puntaje: { bajo: 5, medio: 55, alto: 90 }[nivel], accion, senales: [], explicacion: "Prueba.", iaUsada: false, ms: 1 };
}

export function comparativaFalsa(montoUsd: string, destino: Pais): Comparativa {
  const opcion = (id: "llega_local" | "llega_dolares" | "tradicional", monto: string, moneda: "VES" | "USD") => ({
    id,
    nombre: id,
    comisionUsd: "0.01",
    diferencialPct: "0",
    gasUsd: "0",
    costoTotalUsd: "0.01",
    recibe: { monto, moneda },
    tiempo: "segundos",
    fuente: "prueba",
  });
  return {
    montoUsd,
    destino,
    opciones: [
      opcion("llega_local", (Number(montoUsd) * 200).toFixed(2), "VES"),
      opcion("llega_dolares", montoUsd, "USD"),
      opcion("tradicional", (Number(montoUsd) * 186).toFixed(2), "VES"),
    ],
    recomendada: "llega_local",
    ahorroVsTradicionalUsd: "3.00",
    gas: [],
    redElegida: "Base",
    cotizadoEn: new Date(0).toISOString(),
  };
}

const PAGO_MOVIL: Riel = {
  id: "pago_movil",
  nombre: "Pago móvil",
  pais: "VE",
  moneda: "VES",
  campos: [{ id: "telefono", etiqueta: "Teléfono", ayuda: "" }],
};

export async function depsFalsos(config: Partial<Config> = {}) {
  const reloj = { ahora: new Date("2026-11-28T12:00:00Z") };
  const estado = { nivel: "bajo" as NivelRiesgo };
  const cadena = cadenaFalsa();
  const d: Deps = {
    db: await crearDbMemoria(),
    cadena,
    riesgo: async () => riesgoFijo(estado.nivel),
    rutas: async ({ montoUsd, destino }) => comparativaFalsa(montoUsd, destino),
    rieles: {
      rielesDe: (pais) => (pais === "VE" ? [PAGO_MOVIL] : []),
      validarCuenta: (_riel, datos) =>
        /^04\d{9}$/.test(datos.telefono ?? "")
          ? { ok: true, problemas: [], normalizada: { telefono: datos.telefono } }
          : { ok: false, problemas: ["El teléfono no es válido."] },
    },
    reloj: () => new Date(reloj.ahora),
    config: { demo: true, cargaUsd: "300", escala: "0.01", secreto: "secreto-de-prueba", tesoreria: TESORERIA, ...config },
  };
  const avanzar = (ms: number) => (reloj.ahora = new Date(reloj.ahora.getTime() + ms));
  return { d, cadena, estado, avanzar };
}
