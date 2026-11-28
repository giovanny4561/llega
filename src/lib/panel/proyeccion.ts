// Cuentas del «Haz la cuenta»: funciones puras, sin red ni base, para probarlas y usarlas en el navegador.
import type { Comparativa, Moneda } from "@/lib/tipos";

export const COMISION_USD = 0.01;
/** Costo medido por revisión con IA (gpt-4.1-mini, evaluación del escudo). */
export const COSTO_IA_USD = 0.00074;
/** Respaldo si no se puede consultar el gas de Base mainnet. */
export const GAS_RESPALDO_USD = 0.00085;
/** Un envío típico mueve dos veces en cadena: a la garantía y de ahí al cobro. */
export const MOVIMIENTOS_POR_ENVIO = 2;

export interface Supuestos {
  enviosMes: number;
  montoUsd: number;
  estafaPct: number;
  frenaPct: number;
  dolaresPct: number;
  gasUsd: number;
}

export interface Proyeccion {
  ingresosUsd: number;
  costoIaUsd: number;
  costoGasUsd: number;
  margenUsd: number;
  margenPct: number | null;
  plataProtegidaUsd: number;
  dolaresGuardadosUsd: number;
}

const pct = (n: number) => Math.min(Math.max(n, 0), 100) / 100;
const pos = (n: number) => (Number.isFinite(n) && n > 0 ? n : 0);

export function proyectar(s: Supuestos): Proyeccion {
  const envios = pos(s.enviosMes);
  const monto = pos(s.montoUsd);
  const ingresosUsd = envios * COMISION_USD;
  const costoIaUsd = envios * COSTO_IA_USD;
  const costoGasUsd = envios * MOVIMIENTOS_POR_ENVIO * pos(s.gasUsd);
  const margenUsd = ingresosUsd - costoIaUsd - costoGasUsd;
  return {
    ingresosUsd,
    costoIaUsd,
    costoGasUsd,
    margenUsd,
    margenPct: ingresosUsd > 0 ? (margenUsd / ingresosUsd) * 100 : null,
    plataProtegidaUsd: envios * pct(s.estafaPct) * pct(s.frenaPct) * monto,
    dolaresGuardadosUsd: envios * monto * pct(s.dolaresPct),
  };
}

export interface AhorroFamilia {
  ahorroEnvioUsd: number;
  ahorroAnualUsd: number;
  costoLlegaUsd: number;
  costoTradicionalUsd: number;
  recibeDeMasAnual: number;
  moneda: Moneda;
}

/** Ahorro de una familia que manda el mismo monto cada mes, frente a la remesa tradicional de la comparativa. */
export function ahorroFamilia(c: Comparativa, meses = 12): AhorroFamilia | null {
  const llega = c.opciones.find((o) => o.id === "llega_local");
  const trad = c.opciones.find((o) => o.id === "tradicional");
  if (!llega || !trad) return null;
  const ahorroEnvioUsd = Number(trad.costoTotalUsd) - Number(llega.costoTotalUsd);
  return {
    ahorroEnvioUsd,
    ahorroAnualUsd: ahorroEnvioUsd * meses,
    costoLlegaUsd: Number(llega.costoTotalUsd),
    costoTradicionalUsd: Number(trad.costoTotalUsd),
    recibeDeMasAnual: (Number(llega.recibe.monto) - Number(trad.recibe.monto)) * meses,
    moneda: llega.recibe.moneda,
  };
}
