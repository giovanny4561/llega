import { formatUnits, parseUnits } from "viem";

export const DECIMALES_USDC = 6;

/** "0.01" → 10000 (unidades atómicas de USDC). Acepta hasta 6 decimales; rechaza ≤ 0. */
export function aUnidades(montoUsd: string): bigint {
  const texto = montoUsd.trim();
  if (!/^\d+(\.\d{1,6})?$/.test(texto)) throw new Error(`Monto inválido: "${montoUsd}"`);
  const unidades = parseUnits(texto, DECIMALES_USDC);
  if (unidades <= BigInt(0)) throw new Error(`El monto debe ser mayor que cero: "${montoUsd}"`);
  return unidades;
}

/** 10000 → "0.01" (decimal exacto, sin ceros de sobra). */
export function deUnidades(unidades: bigint): string {
  return formatUnits(unidades, DECIMALES_USDC);
}
